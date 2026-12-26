import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../data/models/daily_os_models.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

Future<void> showWeeklyResetSheet(
  BuildContext context, {
  required AppController controller,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _WeeklyResetSheet(controller: controller),
  );
}

class _WeeklyResetSheet extends StatefulWidget {
  const _WeeklyResetSheet({required this.controller});
  final AppController controller;

  @override
  State<_WeeklyResetSheet> createState() => _WeeklyResetSheetState();
}

class _WeeklyResetSheetState extends State<_WeeklyResetSheet> {
  WeeklyResetPayload? _data;
  bool _loading = true;
  String? _error;
  int _step = 1;
  bool _saving = false;
  bool _sealed = false;

  final _winCtrl = TextEditingController();
  final _blockerCtrl = TextEditingController();
  final _targetCtrl = TextEditingController();
  final Map<String, String> _prune = {};
  final List<String> _newTargets = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _winCtrl.dispose();
    _blockerCtrl.dispose();
    _targetCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final res = await widget.controller.repo.getWeeklyReset(date: widget.controller.currentDate);
      if (!mounted) return;
      _winCtrl.text = res.topWin;
      _blockerCtrl.text = res.topBlocker;
      for (final t in res.stuckTasks) {
        _prune[t.id] = 'backlog';
      }
      setState(() {
        _data = res;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  Future<void> _seal() async {
    final d = _data;
    if (d == null || _saving) return;
    setState(() => _saving = true);
    try {
      final draft = _targetCtrl.text.trim();
      final finalTargets = [
        ..._newTargets,
        if (draft.isNotEmpty) draft,
      ];
      await widget.controller.repo.commitWeeklyReset({
        'weekKey': d.weekKey,
        'nextWeekKey': d.nextWeekKey,
        'topWin': _winCtrl.text.trim(),
        'topBlocker': _blockerCtrl.text.trim(),
        'aiSummary': d.aiSummary,
        'pruneTasks': [
          for (final t in d.stuckTasks)
            {'taskId': t.id, 'action': _prune[t.id] ?? 'keep'},
        ],
        'nextWeekTargets': finalTargets,
      });
      await widget.controller.signals.markWeeklyReviewDone(d.weekKey);
      widget.controller.bumpRevision();
      HapticFeedback.mediumImpact();
      if (mounted) {
        setState(() => _sealed = true);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Weekly Reset failed: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final mq = MediaQuery.of(context);
    final bottomSpace = math.max(mq.viewInsets.bottom, mq.viewPadding.bottom) + 16;

    if (_sealed) {
      return Padding(
        padding: EdgeInsets.only(bottom: bottomSpace, left: 12, right: 12, top: 24),
        child: ObsidianCard(
          variant: ObsidianSurfaceVariant.raised,
          padding: const EdgeInsets.all(22),
          radius: 20,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.check_circle_outline_rounded, size: 38, color: p.signal),
              const SizedBox(height: 10),
              SectionMonoLabel('${_data?.weekKey ?? ''} SEALED', color: p.inkDim),
              const SizedBox(height: 4),
              Text(
                'Ready for ${_data?.nextWeekKey ?? 'Next Week'}',
                style: OsTheme.display(context, size: 19),
              ),
              const SizedBox(height: 6),
              Text(
                'Reflections saved, stuck tasks pruned, and next week’s targets armed.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 12.5, color: p.inkMuted),
              ),
              const SizedBox(height: 18),
              SizedBox(
                width: double.infinity,
                child: PrimarySilverButton(
                  label: 'Back to Today',
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ),
            ],
          ),
        ),
      );
    }

    return Padding(
      padding: EdgeInsets.only(bottom: bottomSpace, left: 12, right: 12, top: 24),
      child: ObsidianCard(
        variant: ObsidianSurfaceVariant.raised,
        padding: const EdgeInsets.all(20),
        radius: 20,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        SectionMonoLabel(
                          'Step $_step of 3 · Weekly Reset (${_data?.weekKey ?? '…'})',
                          color: p.inkMuted,
                        ),
                        const SizedBox(height: 4),
                        Text(
                          _step == 1
                              ? 'Week in Review'
                              : _step == 2
                                  ? 'Prune Dead Weight'
                                  : 'Arm ${_data?.nextWeekKey ?? 'Next Week'} Targets',
                          style: OsTheme.display(context, size: 17),
                        ),
                      ],
                    ),
                  ),
                  Row(
                    children: [
                      CarvedWell(
                        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
                        onTap: () {
                          Navigator.of(context).pop();
                          widget.controller.requestVoiceRitual('weekly_reset');
                        },
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.graphic_eq_rounded, size: 14, color: p.inkSecondary),
                            const SizedBox(width: 4),
                            Text('Voice', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                          ],
                        ),
                      ),
                      const SizedBox(width: 6),
                      CarvedWell(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                        onTap: () => Navigator.of(context).pop(),
                        child: Text('Close', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                      ),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  for (var s = 1; s <= 3; s++) ...[
                    Expanded(child: MonochromeProgressBar(value: _step >= s ? 1.0 : 0.0, height: 4)),
                    if (s < 3) const SizedBox(width: 6),
                  ],
                ],
              ),
              const SizedBox(height: 16),

              if (_loading)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 28),
                  child: Center(child: CircularProgressIndicator(strokeWidth: 1.8)),
                )
              else if (_error != null || _data == null)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  child: Text(_error ?? 'Unable to load weekly reset', style: TextStyle(color: p.inkMuted)),
                )
              else ...[
                if (_step == 1) _buildStep1(context, _data!, p),
                if (_step == 2) _buildStep2(context, _data!, p),
                if (_step == 3) _buildStep3(context, _data!, p),
                const SizedBox(height: 16),
                Divider(color: p.borderSubtle, height: 1),
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Opacity(
                      opacity: _step == 1 ? 0.35 : 1,
                      child: CarvedWell(
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        onTap: _step > 1 ? () => setState(() => _step--) : null,
                        child: Text('Back', style: TextStyle(fontSize: 12.5, color: p.inkSecondary)),
                      ),
                    ),
                    if (_step < 3)
                      PrimarySilverButton(
                        label: 'Continue',
                        compact: true,
                        onPressed: () => setState(() => _step++),
                      )
                    else
                      PrimarySilverButton(
                        label: 'Seal Week',
                        compact: true,
                        loading: _saving,
                        onPressed: _seal,
                      ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildStep1(BuildContext context, WeeklyResetPayload d, OsPalette p) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (d.aiSummary.isNotEmpty) ...[
          CarvedWell(
            padding: const EdgeInsets.all(12),
            borderColor: p.borderStrong,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const SectionMonoLabel('Coach Synthesis'),
                const SizedBox(height: 5),
                Text(d.aiSummary, style: TextStyle(fontSize: 13, height: 1.4, color: p.ink)),
              ],
            ),
          ),
          const SizedBox(height: 12),
        ],
        Row(
          children: [
            _statPill(context, 'Habits', '${d.habitCompletionPct}%', p),
            const SizedBox(width: 6),
            _statPill(context, 'Focus', '${d.deepWorkHours}h', p),
            const SizedBox(width: 6),
            _statPill(context, 'Done', '${d.tasksCompleted}', p),
            const SizedBox(width: 6),
            _statPill(context, 'Gym', '${d.workoutsCompleted}', p),
          ],
        ),
        if (d.habitDropoffs.isNotEmpty) ...[
          const SizedBox(height: 10),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: d.habitDropoffs
                .map(
                  (h) => CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    child: Text(
                      '${h.name} · ${h.pct}%',
                      style: OsTheme.mono(context, size: 10.5, color: p.inkSecondary),
                    ),
                  ),
                )
                .toList(),
          ),
        ],
        const SizedBox(height: 12),
        CarvedWell(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          child: TextField(
            controller: _winCtrl,
            style: TextStyle(fontSize: 13, color: p.ink),
            decoration: InputDecoration(
              border: InputBorder.none,
              isDense: true,
              hintText: 'Biggest win this week...',
              hintStyle: TextStyle(fontSize: 13, color: p.inkDim),
            ),
          ),
        ),
        const SizedBox(height: 8),
        CarvedWell(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          child: TextField(
            controller: _blockerCtrl,
            style: TextStyle(fontSize: 13, color: p.ink),
            decoration: InputDecoration(
              border: InputBorder.none,
              isDense: true,
              hintText: 'Main recurring blocker to fix...',
              hintStyle: TextStyle(fontSize: 13, color: p.inkDim),
            ),
          ),
        ),
      ],
    );
  }

  Widget _statPill(BuildContext context, String label, String val, OsPalette p) {
    return Expanded(
      child: CarvedWell(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label.toUpperCase(), style: OsTheme.mono(context, size: 9, color: p.inkDim)),
            const SizedBox(height: 2),
            Text(val, style: OsTheme.mono(context, size: 14, color: p.ink, weight: FontWeight.w600)),
          ],
        ),
      ),
    );
  }

  Widget _buildStep2(BuildContext context, WeeklyResetPayload d, OsPalette p) {
    if (d.stuckTasks.isEmpty) {
      return CarvedWell(
        padding: const EdgeInsets.all(16),
        child: Text(
          'Zero chronically rolled-over tasks (3×+). Your list is clean.',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 12.5, color: p.inkMuted),
        ),
      );
    }
    return Column(
      children: d.stuckTasks.map((t) {
        final selected = _prune[t.id] ?? 'backlog';
        return Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: CarvedWell(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        t.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500, color: p.ink),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text('×${t.rolloverCount}', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    for (final opt in const [('backlog', 'Backlog'), ('drop', 'Drop'), ('keep', 'Keep')]) ...[
                      Expanded(
                        child: CarvedWell(
                          padding: const EdgeInsets.symmetric(vertical: 7),
                          borderColor: selected == opt.$1 ? p.borderStrong : null,
                          onTap: () => setState(() => _prune[t.id] = opt.$1),
                          child: Text(
                            opt.$2,
                            textAlign: TextAlign.center,
                            style: OsTheme.mono(
                              context,
                              size: 11,
                              color: selected == opt.$1 ? p.ink : p.inkMuted,
                            ),
                          ),
                        ),
                      ),
                      if (opt.$1 != 'keep') const SizedBox(width: 6),
                    ],
                  ],
                ),
              ],
            ),
          ),
        );
      }).toList(),
    );
  }

  Widget _buildStep3(BuildContext context, WeeklyResetPayload d, OsPalette p) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (d.nextWeekTargets.isNotEmpty) ...[
          SectionMonoLabel('Already Set for ${d.nextWeekKey}', color: p.inkDim),
          const SizedBox(height: 6),
          for (final tg in d.nextWeekTargets)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: CarvedWell(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                child: Text(tg.title, style: TextStyle(fontSize: 13, color: p.inkSecondary)),
              ),
            ),
          const SizedBox(height: 8),
        ],
        for (var i = 0; i < _newTargets.length; i++)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: CarvedWell(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              borderColor: p.borderStrong,
              child: Row(
                children: [
                  Expanded(child: Text(_newTargets[i], style: TextStyle(fontSize: 13, color: p.ink))),
                  GestureDetector(
                    onTap: () => setState(() => _newTargets.removeAt(i)),
                    child: Icon(Icons.close_rounded, size: 16, color: p.inkDim),
                  ),
                ],
              ),
            ),
          ),
        CarvedWell(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _targetCtrl,
                  style: TextStyle(fontSize: 13, color: p.ink),
                  decoration: InputDecoration(
                    border: InputBorder.none,
                    isDense: true,
                    hintText: 'Add target for ${d.nextWeekKey}...',
                    hintStyle: TextStyle(fontSize: 13, color: p.inkDim),
                  ),
                  onSubmitted: (v) {
                    final clean = v.trim();
                    if (clean.isEmpty || _newTargets.length >= 6) return;
                    setState(() {
                      _newTargets.add(clean);
                      _targetCtrl.clear();
                    });
                  },
                ),
              ),
              GestureDetector(
                onTap: () {
                  final clean = _targetCtrl.text.trim();
                  if (clean.isEmpty || _newTargets.length >= 6) return;
                  setState(() {
                    _newTargets.add(clean);
                    _targetCtrl.clear();
                  });
                },
                child: Icon(Icons.add_rounded, size: 18, color: p.inkSecondary),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
