import 'package:flutter/material.dart';
import '../../../data/models/daily_os_models.dart';
import '../../../data/repositories/daily_os_repository.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

Future<void> showShutdownSheet(
  BuildContext context, {
  required AppController controller,
  required TodayPayload todayData,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _ShutdownSheetContent(controller: controller, todayData: todayData),
  );
}

class _ShutdownSheetContent extends StatefulWidget {
  const _ShutdownSheetContent({required this.controller, required this.todayData});

  final AppController controller;
  final TodayPayload todayData;

  @override
  State<_ShutdownSheetContent> createState() => _ShutdownSheetContentState();
}

class _ShutdownSheetContentState extends State<_ShutdownSheetContent> {
  int _step = 1;
  late final Map<String, String> _triage;
  late final TextEditingController _phoneCtrl;
  int _waterMl = 0;
  late final List<String> _selectedTop3Ids;
  final List<String> _newTop3Titles = [];
  final TextEditingController _newTop3Ctrl = TextEditingController();
  final Set<String> _loggedHabitIds = {};
  bool _markGoingToSleep = false;
  DateTime _bedtimeLocal = DateTime.now();
  String _bedPreset = 'now';
  bool _saving = false;

  List<TaskItem> get _unfinished => [
        ...widget.todayData.top3,
        ...widget.todayData.todayTasks,
      ].where((t) => !t.isDone).toList();

  @override
  void initState() {
    super.initState();
    _triage = {for (final t in _unfinished) t.id: 'tomorrow'};
    _phoneCtrl = TextEditingController(
      text: widget.todayData.dailyLog.phoneMinsManual?.toString() ?? '',
    );
    _waterMl = widget.todayData.dailyLog.waterMl ?? 0;
    _selectedTop3Ids = widget.todayData.tomorrowTop3.map((t) => t.id).toList();
    final now = DateTime.now();
    _bedtimeLocal = DateTime(now.year, now.month, now.day, now.hour, now.minute);
  }

  @override
  void dispose() {
    _phoneCtrl.dispose();
    _newTop3Ctrl.dispose();
    super.dispose();
  }

  int get _totalPicked => _selectedTop3Ids.length + _newTop3Titles.length;

  Future<void> _logHabit(HabitWithLog h) async {
    setState(() => _loggedHabitIds.add(h.id));
    await widget.controller.repo.logHabit(h.id, {
      'date': widget.todayData.date,
      'completed': true,
      'value': h.targetValue,
    });
    widget.controller.bumpRevision();
  }

  Future<void> _finish() async {
    setState(() => _saving = true);
    try {
      final parsedPhone = int.tryParse(_phoneCtrl.text.trim());
      final bedtimeToSave = _markGoingToSleep
          ? (_bedPreset == 'now' ? DateTime.now() : _bedtimeLocal)
          : null;
      await widget.controller.repo.commitShutdown({
        'date': widget.todayData.date,
        'tomorrowDate': widget.todayData.tomorrowDate,
        'triage': _unfinished
            .map((t) => {'taskId': t.id, 'action': _triage[t.id] ?? 'tomorrow'})
            .toList(),
        'dailyLogPatch': {
          'phoneMinsManual': ?parsedPhone,
          'waterMl': _waterMl,
        },
        'tomorrowTop3Ids': _selectedTop3Ids,
        'tomorrowNewTop3Titles': _newTop3Titles,
        if (bedtimeToSave != null) ...{
          'sleepStart': DailyOsDate.toWallClockUtcIso(bedtimeToSave),
          'sleepTargetDate': DailyOsDate.sleepTargetDate(bedtimeToSave),
        },
      });
      if (bedtimeToSave != null) {
        await widget.controller.sleep.armAfterShutdown(bedtimeToSave);
      }
      widget.controller.bumpRevision();
      if (mounted) Navigator.of(context).pop();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Shutdown failed: $e')));
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;

    return Padding(
      padding: EdgeInsets.only(bottom: bottomInset, left: 12, right: 12, top: 40),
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
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SectionMonoLabel('Step $_step of 3 · 60-Second Shutdown', color: p.inkMuted),
                      const SizedBox(height: 4),
                      Text(
                        _step == 1
                            ? 'Task Triage (Smart Rollover)'
                            : _step == 2
                                ? 'Daily Log Check'
                                : "Set Tomorrow's Top 3",
                        style: OsTheme.display(context, size: 17),
                      ),
                    ],
                  ),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    onTap: () => Navigator.of(context).pop(),
                    child: Text('Close', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  for (var s = 1; s <= 3; s++) ...[
                    Expanded(child: MonochromeProgressBar(value: _step >= s ? 1 : 0, height: 4)),
                    if (s < 3) const SizedBox(width: 6),
                  ],
                ],
              ),
              const SizedBox(height: 16),
              if (_step == 1) _buildStep1(p),
              if (_step == 2) _buildStep2(p),
              if (_step == 3) _buildStep3(p),
              const SizedBox(height: 18),
              Divider(color: p.borderSubtle, height: 1),
              const SizedBox(height: 14),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Opacity(
                    opacity: _step == 1 ? 0.35 : 1,
                    child: CarvedWell(
                      onTap: _step > 1 ? () => setState(() => _step--) : null,
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
                      child: Text('← Back', style: TextStyle(fontSize: 12.5, color: p.inkMuted)),
                    ),
                  ),
                  if (_step < 3)
                    PrimarySilverButton(
                      label: 'Next Card →',
                      onPressed: () => setState(() => _step++),
                    )
                  else
                    PrimarySilverButton(
                      label: 'Complete Shutdown ✓',
                      loading: _saving,
                      onPressed: _finish,
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildStep1(OsPalette p) {
    final tasks = _unfinished;
    if (tasks.isEmpty) {
      return CarvedWell(
        padding: const EdgeInsets.all(18),
        child: Center(
          child: Text(
            'Clean sweep — zero unfinished tasks today.',
            style: TextStyle(fontSize: 13, color: p.inkMuted),
          ),
        ),
      );
    }

    return Column(
      children: tasks.map((t) {
        final selected = _triage[t.id] ?? 'tomorrow';
        return Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: ShadowRowCard(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        t.title,
                        style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500, color: p.ink),
                      ),
                    ),
                    if (t.rolloverCount > 0)
                      CarvedWell(
                        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                        borderColor: p.borderStrong,
                        child: Text('×${t.rolloverCount}', style: OsTheme.mono(context, size: 11)),
                      ),
                  ],
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    for (final opt in const [
                      ('tomorrow', '→ Tomorrow'),
                      ('backlog', 'Backlog'),
                      ('drop', 'Drop'),
                    ]) ...[
                      Expanded(
                        child: GestureDetector(
                          onTap: () => setState(() => _triage[t.id] = opt.$1),
                          child: Container(
                            padding: const EdgeInsets.symmetric(vertical: 7),
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: selected == opt.$1 ? p.insetActive : p.wellBg,
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(
                                color: selected == opt.$1 ? p.borderStrong : p.border,
                              ),
                            ),
                            child: Text(
                              opt.$2,
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: selected == opt.$1 ? FontWeight.w600 : FontWeight.w400,
                                color: selected == opt.$1 ? p.ink : p.inkMuted,
                              ),
                            ),
                          ),
                        ),
                      ),
                      if (opt.$1 != 'drop') const SizedBox(width: 6),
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

  Widget _buildStep2(OsPalette p) {
    final remainingHabits = widget.todayData.habits
        .where((h) => h.isScheduledToday && !(h.log?.completed ?? false) && !_loggedHabitIds.contains(h.id))
        .toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: CarvedWell(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const SectionMonoLabel('Phone (min)'),
                    const SizedBox(height: 6),
                    TextField(
                      controller: _phoneCtrl,
                      keyboardType: TextInputType.number,
                      style: OsTheme.mono(context, size: 18, weight: FontWeight.w600),
                      decoration: InputDecoration(
                        isDense: true,
                        border: InputBorder.none,
                        hintText: '45',
                        hintStyle: OsTheme.mono(context, size: 18, color: p.inkDim),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: CarvedWell(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const SectionMonoLabel('Water'),
                        Text(
                          '${DailyOsDate.formatWater(_waterMl)} / ${DailyOsDate.formatWater(widget.todayData.settings.waterTargetMl)}',
                          style: OsTheme.mono(context, size: 10.5, weight: FontWeight.w600),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        for (final opt in const [('-250', -250), ('+250', 250), ('+500', 500)]) ...[
                          Expanded(
                            child: GestureDetector(
                              onTap: () => setState(() {
                                _waterMl = (_waterMl + opt.$2).clamp(0, 20000);
                              }),
                              child: Container(
                                height: 28,
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: opt.$2 > 0 ? p.insetActive : p.canvas,
                                  borderRadius: BorderRadius.circular(6),
                                  border: Border.all(
                                    color: opt.$2 == 500 ? p.borderStrong : p.border,
                                  ),
                                ),
                                child: Text(
                                  opt.$1,
                                  style: OsTheme.mono(
                                    context,
                                    size: 10.5,
                                    color: opt.$2 > 0 ? p.ink : p.inkDim,
                                  ),
                                ),
                              ),
                            ),
                          ),
                          if (opt.$1 != '+500') const SizedBox(width: 4),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        SectionMonoLabel('Remaining Habits (${remainingHabits.length})'),
        const SizedBox(height: 8),
        if (remainingHabits.isEmpty)
          CarvedWell(
            padding: const EdgeInsets.all(14),
            child: Text(
              'All scheduled habits logged for today.',
              style: TextStyle(fontSize: 12.5, color: p.inkMuted),
            ),
          )
        else
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: remainingHabits.map((h) {
              return ShadowRowCard(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                onTap: () => _logHabit(h),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(h.name, style: TextStyle(fontSize: 13, color: p.ink)),
                    const SizedBox(width: 8),
                    Text('+ Log', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                  ],
                ),
              );
            }).toList(),
          ),
      ],
    );
  }

  Widget _buildStep3(OsPalette p) {
    final seen = <String>{};
    final candidates = <TaskItem>[
      ..._unfinished.where((t) => _triage[t.id] == 'tomorrow'),
      ...widget.todayData.tomorrowTop3,
      ...widget.todayData.backlogCandidates,
    ].where((t) => seen.add(t.id)).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Expanded(
              child: Text(
                'Pick up to 3 priorities for ${DailyOsDate.readable(widget.todayData.tomorrowDate)}',
                style: TextStyle(fontSize: 12.5, color: p.inkMuted),
              ),
            ),
            Text('$_totalPicked/3', style: OsTheme.mono(context, size: 12, weight: FontWeight.w600)),
          ],
        ),
        const SizedBox(height: 10),
        CarvedWell(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: TextField(
            controller: _newTop3Ctrl,
            enabled: _totalPicked < 3,
            style: TextStyle(fontSize: 13, color: p.ink),
            decoration: InputDecoration(
              border: InputBorder.none,
              hintText: _totalPicked >= 3
                  ? 'Top 3 full — unselect one to add more'
                  : 'Type a new priority & press Done...',
              hintStyle: TextStyle(fontSize: 13, color: p.inkDim),
            ),
            onSubmitted: (v) {
              final clean = v.trim();
              if (clean.isEmpty || _totalPicked >= 3) return;
              setState(() {
                _newTop3Titles.add(clean);
                _newTop3Ctrl.clear();
              });
            },
          ),
        ),
        if (_newTop3Titles.isNotEmpty) ...[
          const SizedBox(height: 8),
          for (var i = 0; i < _newTop3Titles.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: ShadowRowCard(
                highlighted: true,
                onTap: () => setState(() => _newTop3Titles.removeAt(i)),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(child: Text(_newTop3Titles[i], style: TextStyle(fontSize: 13, color: p.ink))),
                    Text('new ×', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                  ],
                ),
              ),
            ),
        ],
        const SizedBox(height: 8),
        ConstrainedBox(
          constraints: const BoxConstraints(maxHeight: 170),
          child: ListView.separated(
            shrinkWrap: true,
            itemCount: candidates.length,
            separatorBuilder: (_, _) => const SizedBox(height: 6),
            itemBuilder: (_, idx) {
              final t = candidates[idx];
              final picked = _selectedTop3Ids.contains(t.id);
              return ShadowRowCard(
                highlighted: picked,
                settled: !picked,
                onTap: () {
                  setState(() {
                    if (picked) {
                      _selectedTop3Ids.remove(t.id);
                    } else if (_totalPicked < 3) {
                      _selectedTop3Ids.add(t.id);
                    }
                  });
                },
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        t.title,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 13, color: picked ? p.ink : p.inkSecondary),
                      ),
                    ),
                    if (picked) Icon(Icons.check_rounded, size: 16, color: p.ink),
                  ],
                ),
              );
            },
          ),
        ),
        const SizedBox(height: 12),
        ShadowRowCard(
          highlighted: _markGoingToSleep,
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => setState(() => _markGoingToSleep = !_markGoingToSleep),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        Icon(
                          Icons.bedtime_rounded,
                          size: 16,
                          color: _markGoingToSleep ? p.signal : p.inkMuted,
                        ),
                        const SizedBox(width: 8),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Mark going to sleep',
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w500,
                                color: _markGoingToSleep ? p.ink : p.inkSecondary,
                              ),
                            ),
                            Text(
                              _markGoingToSleep
                                  ? 'Bedtime ${DailyOsDate.formatLocalClock(_bedPreset == 'now' ? DateTime.now() : _bedtimeLocal)} · Wake prompt tomorrow'
                                  : 'Check in tomorrow when you pick up your phone',
                              style: TextStyle(fontSize: 11, color: p.inkMuted),
                            ),
                          ],
                        ),
                      ],
                    ),
                    MonochromeCheckbox(checked: _markGoingToSleep, circular: true),
                  ],
                ),
              ),
              if (_markGoingToSleep) ...[
                const SizedBox(height: 10),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    _bedChip(p, 'Now', _bedPreset == 'now', () {
                      final now = DateTime.now();
                      setState(() {
                        _bedtimeLocal = DateTime(now.year, now.month, now.day, now.hour, now.minute);
                        _bedPreset = 'now';
                      });
                    }),
                    _bedChip(p, '+15m', _bedPreset == '+15', () {
                      final now = DateTime.now().add(const Duration(minutes: 15));
                      setState(() {
                        _bedtimeLocal = DateTime(now.year, now.month, now.day, now.hour, now.minute);
                        _bedPreset = '+15';
                      });
                    }),
                    _bedChip(p, '+30m', _bedPreset == '+30', () {
                      final now = DateTime.now().add(const Duration(minutes: 30));
                      setState(() {
                        _bedtimeLocal = DateTime(now.year, now.month, now.day, now.hour, now.minute);
                        _bedPreset = '+30';
                      });
                    }),
                    _bedChip(p, 'Pick time', _bedPreset == 'custom', () async {
                      final picked = await showTimePicker(
                        context: context,
                        helpText: 'SELECT BEDTIME',
                        initialTime: TimeOfDay(
                          hour: _bedtimeLocal.hour,
                          minute: _bedtimeLocal.minute,
                        ),
                      );
                      if (picked == null || !mounted) return;
                      setState(() {
                        _bedtimeLocal = DailyOsDate.resolveBedtimeLocal(
                          DateTime.now(),
                          picked.hour,
                          picked.minute,
                        );
                        _bedPreset = 'custom';
                      });
                    }),
                  ],
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }

  Widget _bedChip(OsPalette p, String label, bool active, VoidCallback onTap) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
        decoration: BoxDecoration(
          color: active ? p.insetActive : p.wellBg,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: active ? p.borderStrong : p.border),
        ),
        child: Text(
          label,
          style: OsTheme.mono(
            context,
            size: 11,
            color: active ? p.ink : p.inkMuted,
          ),
        ),
      ),
    );
  }
}
