import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../data/models/daily_os_models.dart';
import '../../../data/repositories/daily_os_repository.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

Future<void> showDayDossierSheet(
  BuildContext context, {
  required AppController controller,
  required String date,
  bool initialGraceEdit = false,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _DayDossierSheet(
      controller: controller,
      initialDate: date,
      initialGraceEdit: initialGraceEdit,
    ),
  );
}

class _DayDossierSheet extends StatefulWidget {
  const _DayDossierSheet({
    required this.controller,
    required this.initialDate,
    required this.initialGraceEdit,
  });

  final AppController controller;
  final String initialDate;
  final bool initialGraceEdit;

  @override
  State<_DayDossierSheet> createState() => _DayDossierSheetState();
}

class _DayDossierSheetState extends State<_DayDossierSheet> {
  late String _date;
  DayDossierPayload? _data;
  bool _loading = true;
  bool _graceEditing = false;
  bool _saving = false;
  String? _error;
  int _loadSeq = 0;
  final _winCtrl = TextEditingController();
  final _blockCtrl = TextEditingController();
  final _nextCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _date = widget.initialDate;
    _graceEditing = widget.initialGraceEdit;
    unawaited(_load());
  }

  @override
  void dispose() {
    _winCtrl.dispose();
    _blockCtrl.dispose();
    _nextCtrl.dispose();
    super.dispose();
  }

  Future<void> _load({bool silent = false}) async {
    final seq = ++_loadSeq;
    final requestedDate = _date;
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final res = await widget.controller.repo.getDayDossier(requestedDate);
      if (!mounted || seq != _loadSeq) return;
      setState(() {
        _data = res;
        _loading = false;
        _error = null;
        if (!res.canGraceEdit) _graceEditing = false;
        _winCtrl.text = res.dailyLog.reflectionWin;
        _blockCtrl.text = res.dailyLog.reflectionBlocker;
        _nextCtrl.text = res.dailyLog.reflectionNext;
      });
    } catch (e) {
      if (!mounted || seq != _loadSeq) return;
      setState(() {
        _loading = false;
        if (!silent) {
          _error = e.toString().replaceFirst('Exception: ', '');
        }
      });
    }
  }

  void _stepDay(int delta) {
    final next = DailyOsDate.addDays(_date, delta);
    if (_data != null && next.compareTo(_data!.logicalToday) > 0) return;
    HapticFeedback.selectionClick();
    setState(() {
      _date = next;
      _graceEditing = false;
    });
    unawaited(_load());
  }

  Future<void> _patchLog(Map<String, dynamic> patch) async {
    if (_saving) return;
    setState(() => _saving = true);
    try {
      await widget.controller.repo.upsertDailyLog(_date, patch);
      widget.controller.bumpRevision();
      await _load(silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.maybeOf(context)?.showSnackBar(
          SnackBar(content: Text('Could not save change: ${e.toString().replaceFirst('Exception: ', '')}')),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _toggleHabit(HabitWithLog h) async {
    if (!_graceEditing) return;
    HapticFeedback.lightImpact();
    final bool nextCompleted;
    final double nextVal;
    if (h.type == 'binary') {
      nextCompleted = !(h.log?.completed ?? false);
      nextVal = nextCompleted ? h.targetValue : 0;
    } else {
      final step = h.targetValue >= 30 ? 15.0 : 1.0;
      final cur = h.log?.value ?? 0;
      nextVal = cur >= h.targetValue ? 0.0 : (cur + step).clamp(0.0, h.targetValue * 2);
      nextCompleted = nextVal >= h.targetValue;
    }
    try {
      await widget.controller.repo.logHabit(h.id, {
        'date': _date,
        'completed': nextCompleted,
        'value': nextVal,
      });
      widget.controller.bumpRevision();
      await _load(silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.maybeOf(context)?.showSnackBar(
          SnackBar(content: Text('Could not update habit: ${e.toString().replaceFirst('Exception: ', '')}')),
        );
      }
    }
  }

  String _tierLabel(String tier) {
    if (tier == 'full_sweep') return 'Full Sweep';
    if (tier == 'strong') return 'Strong Day';
    if (tier == 'showed_up') return 'Showed Up';
    return 'Quiet Day';
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final mq = MediaQuery.of(context);
    final bottomSpace = math.max(mq.viewInsets.bottom, mq.viewPadding.bottom) + 16;
    final maxH = math.min(
      mq.size.height * 0.88,
      math.max(180.0, mq.size.height - bottomSpace - 32),
    );
    final data = _data;
    final isEditing = (data?.canGraceEdit ?? false) && _graceEditing;
    final canNext = data != null && _date.compareTo(data.logicalToday) < 0;
    final blue = p.isDark ? HydrationRingGauge.waterBlue : HydrationRingGauge.waterBlueLightMode;

    return Padding(
      padding: EdgeInsets.only(bottom: bottomSpace, left: 10, right: 10, top: 20),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: maxH),
        child: ObsidianCard(
          variant: ObsidianSurfaceVariant.raised,
          padding: EdgeInsets.zero,
          radius: 22,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              // Top Bar (spacious on narrow phones: nav + date + close on Row 1, status + Grace Edit on Row 2)
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 14, 14, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        CarvedWell(
                          padding: const EdgeInsets.all(6),
                          onTap: () => _stepDay(-1),
                          child: Icon(Icons.chevron_left_rounded, size: 17, color: p.inkMuted),
                        ),
                        const SizedBox(width: 6),
                        Opacity(
                          opacity: canNext ? 1.0 : 0.3,
                          child: CarvedWell(
                            padding: const EdgeInsets.all(6),
                            onTap: canNext ? () => _stepDay(1) : null,
                            child: Icon(Icons.chevron_right_rounded, size: 17, color: p.inkMuted),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            DailyOsDate.readable(_date),
                            overflow: TextOverflow.ellipsis,
                            style: OsTheme.display(context, size: 16.5),
                          ),
                        ),
                        const SizedBox(width: 8),
                        CarvedWell(
                          padding: const EdgeInsets.all(6),
                          onTap: () => Navigator.of(context).pop(),
                          child: Icon(Icons.close_rounded, size: 16, color: p.inkMuted),
                        ),
                      ],
                    ),
                    if (data != null) ...[
                      const SizedBox(height: 8),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          CarvedWell(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            borderColor: data.canGraceEdit ? p.borderStrong : null,
                            child: Text(
                              data.isToday
                                  ? 'Today · Live'
                                  : data.canGraceEdit
                                      ? 'Yesterday · Grace Window'
                                      : 'Sealed · Read-Only',
                              style: OsTheme.mono(
                                context,
                                size: 10,
                                color: data.canGraceEdit ? p.ink : p.inkDim,
                              ),
                            ),
                          ),
                          if (data.canGraceEdit)
                            GestureDetector(
                              onTap: () {
                                HapticFeedback.selectionClick();
                                setState(() => _graceEditing = !_graceEditing);
                              },
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
                                decoration: BoxDecoration(
                                  color: isEditing ? p.chromeTop : p.wellBg,
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(color: p.borderStrong),
                                ),
                                child: Text(
                                  isEditing ? 'Done Editing' : 'Grace Edit',
                                  style: OsTheme.mono(
                                    context,
                                    size: 10.5,
                                    weight: FontWeight.w600,
                                    color: isEditing ? p.chromeInk : p.ink,
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
              Divider(color: p.border, height: 1),

              // Scrollable Dossier Content
              Flexible(
                child: _loading
                    ? const Padding(
                        padding: EdgeInsets.all(40),
                        child: Center(child: CircularProgressIndicator(strokeWidth: 1.8)),
                      )
                    : _error != null && data == null
                        ? Padding(
                            padding: const EdgeInsets.all(24),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  _error!,
                                  textAlign: TextAlign.center,
                                  style: OsTheme.mono(context, size: 11, color: p.inkSecondary),
                                ),
                                const SizedBox(height: 12),
                                PrimarySilverButton(
                                  label: 'Retry',
                                  compact: true,
                                  onPressed: () => unawaited(_load()),
                                ),
                              ],
                            ),
                          )
                        : data == null
                            ? const SizedBox.shrink()
                            : SingleChildScrollView(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            // Daily Score Ring Summary
                            CarvedWell(
                              padding: const EdgeInsets.all(14),
                              child: Row(
                                children: [
                                  SizedBox(
                                    width: 56,
                                    height: 56,
                                    child: Stack(
                                      alignment: Alignment.center,
                                      children: [
                                        CustomPaint(
                                          size: const Size.square(56),
                                          painter: _DossierRingPainter(
                                            progress: (data.score / 100.0).clamp(0.0, 1.0),
                                            trackColor: p.border,
                                            arcColor: data.tier == 'full_sweep'
                                                ? p.ink
                                                : p.signal,
                                          ),
                                        ),
                                        Text(
                                          '${data.score}%',
                                          style: OsTheme.mono(context, size: 12, weight: FontWeight.w600),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 14),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        const SectionMonoLabel('Daily Signal'),
                                        const SizedBox(height: 2),
                                        Text(_tierLabel(data.tier), style: OsTheme.display(context, size: 16)),
                                        const SizedBox(height: 2),
                                        Text(
                                          'Top 3: ${data.top3.where((t) => t.isDone).length}/${data.top3.length} · Habits: ${data.habits.where((h) => h.isScheduledToday && (h.log?.completed ?? false)).length}/${data.habits.where((h) => h.isScheduledToday).length}',
                                          style: OsTheme.mono(context, size: 10.5, color: p.inkMuted),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(height: 12),

                            // Vitals 2x2 Grid
                            Row(
                              children: [
                                // Sleep
                                Expanded(
                                  child: CarvedWell(
                                    padding: const EdgeInsets.all(11),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                          children: [
                                            const SectionMonoLabel('Sleep'),
                                            GestureDetector(
                                              onTap: isEditing
                                                  ? () {
                                                      HapticFeedback.selectionClick();
                                                      final cur = data.dailyLog.sleepQuality ?? 0;
                                                      unawaited(_patchLog({'sleepQuality': cur >= 5 ? 1 : cur + 1}));
                                                    }
                                                  : null,
                                              child: Text(
                                                '★ ${data.dailyLog.sleepQuality ?? '–'}/5',
                                                style: OsTheme.mono(
                                                  context,
                                                  size: 10,
                                                  color: isEditing ? p.ink : p.inkMuted,
                                                ),
                                              ),
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 5),
                                        Text(
                                          DailyOsDate.formatHm(data.sleepMins),
                                          style: OsTheme.mono(context, size: 16, weight: FontWeight.w600),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          '${DailyOsDate.formatClockUtc(data.dailyLog.sleepStart)} → ${DailyOsDate.formatClockUtc(data.dailyLog.sleepEnd)}',
                                          style: OsTheme.mono(context, size: 10, color: p.inkDim),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),

                                // Water
                                Expanded(
                                  child: CarvedWell(
                                    padding: const EdgeInsets.all(11),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                          children: [
                                            SectionMonoLabel('Water', color: blue),
                                            Text(
                                              '${(((data.dailyLog.waterMl ?? 0) / (data.waterTargetMl > 0 ? data.waterTargetMl : 2500)) * 100).round().clamp(0, 100)}%',
                                              style: OsTheme.mono(context, size: 10, color: blue),
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 5),
                                        Text(
                                          DailyOsDate.formatWater(data.dailyLog.waterMl ?? 0),
                                          style: OsTheme.mono(context, size: 16, weight: FontWeight.w600),
                                        ),
                                        if (isEditing) ...[
                                          const SizedBox(height: 6),
                                          Row(
                                            children: [
                                              for (final ml in const [250, 500]) ...[
                                                Expanded(
                                                  child: GestureDetector(
                                                    onTap: () {
                                                      HapticFeedback.selectionClick();
                                                      final next = ((data.dailyLog.waterMl ?? 0) + ml).clamp(0, 20000);
                                                      unawaited(_patchLog({'waterMl': next}));
                                                    },
                                                    child: Container(
                                                      padding: const EdgeInsets.symmetric(vertical: 3),
                                                      alignment: Alignment.center,
                                                      decoration: BoxDecoration(
                                                        color: p.insetBg,
                                                        borderRadius: BorderRadius.circular(5),
                                                        border: Border.all(color: blue.withValues(alpha: 0.3)),
                                                      ),
                                                      child: Text('+$ml', style: OsTheme.mono(context, size: 9.5, color: blue)),
                                                    ),
                                                  ),
                                                ),
                                                if (ml == 250) const SizedBox(width: 4),
                                              ],
                                            ],
                                          ),
                                        ] else
                                          Text(
                                            'of ${DailyOsDate.formatWater(data.waterTargetMl)}',
                                            style: OsTheme.mono(context, size: 10, color: p.inkDim),
                                          ),
                                      ],
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),

                            Row(
                              children: [
                                // Focus / Phone
                                Expanded(
                                  child: CarvedWell(
                                    padding: const EdgeInsets.all(11),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        const SectionMonoLabel('Focus / Phone'),
                                        const SizedBox(height: 5),
                                        Text(
                                          '${DailyOsDate.formatCompactHm(data.focusMins)} / ${data.dailyLog.phoneMinsManual != null ? DailyOsDate.formatCompactHm(data.dailyLog.phoneMinsManual) : '—'}',
                                          style: OsTheme.mono(context, size: 14.5, weight: FontWeight.w600),
                                        ),
                                        if (isEditing) ...[
                                          const SizedBox(height: 6),
                                          Row(
                                            children: [
                                              for (final opt in const [(15, '+15'), (60, '+1h')]) ...[
                                                Expanded(
                                                  child: GestureDetector(
                                                    onTap: () {
                                                      HapticFeedback.selectionClick();
                                                      final next = ((data.dailyLog.phoneMinsManual ?? 0) + opt.$1).clamp(0, 1440);
                                                      unawaited(_patchLog({'phoneMinsManual': next}));
                                                    },
                                                    child: Container(
                                                      padding: const EdgeInsets.symmetric(vertical: 3),
                                                      alignment: Alignment.center,
                                                      decoration: BoxDecoration(
                                                        color: p.insetBg,
                                                        borderRadius: BorderRadius.circular(5),
                                                        border: Border.all(color: p.border),
                                                      ),
                                                      child: Text(opt.$2, style: OsTheme.mono(context, size: 9.5, color: p.inkSecondary)),
                                                    ),
                                                  ),
                                                ),
                                                const SizedBox(width: 4),
                                              ],
                                              if ((data.dailyLog.phoneMinsManual ?? 0) > 0)
                                                GestureDetector(
                                                  onTap: () {
                                                    HapticFeedback.selectionClick();
                                                    unawaited(_patchLog({'phoneMinsManual': 0}));
                                                  },
                                                  child: Container(
                                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                                                    decoration: BoxDecoration(
                                                      color: p.insetBg,
                                                      borderRadius: BorderRadius.circular(5),
                                                      border: Border.all(color: p.border),
                                                    ),
                                                    child: Text('0', style: OsTheme.mono(context, size: 9.5, color: p.inkDim)),
                                                  ),
                                                ),
                                            ],
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),

                                // Weight
                                Expanded(
                                  child: CarvedWell(
                                    padding: const EdgeInsets.all(11),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        const SectionMonoLabel('Weight'),
                                        const SizedBox(height: 5),
                                        Text(
                                          data.dailyLog.bodyweightKg != null
                                              ? '${data.dailyLog.bodyweightKg} ${data.weightUnit}'
                                              : '—',
                                          style: OsTheme.mono(context, size: 16, weight: FontWeight.w600),
                                        ),
                                        if (isEditing) ...[
                                          const SizedBox(height: 6),
                                          Row(
                                            children: [
                                              for (final delta in const [-0.1, 0.0, 0.1]) ...[
                                                Expanded(
                                                  child: GestureDetector(
                                                    onTap: () {
                                                      HapticFeedback.selectionClick();
                                                      final anchor =
                                                          data.dailyLog.bodyweightKg ?? data.latestBodyweightKg ?? 70.0;
                                                      final next = ((anchor + delta) * 10).round() / 10;
                                                      unawaited(_patchLog({'bodyweightKg': next}));
                                                    },
                                                    child: Container(
                                                      padding: const EdgeInsets.symmetric(vertical: 3),
                                                      alignment: Alignment.center,
                                                      decoration: BoxDecoration(
                                                        color: p.insetBg,
                                                        borderRadius: BorderRadius.circular(5),
                                                        border: Border.all(color: p.border),
                                                      ),
                                                      child: Text(
                                                        delta == 0 ? '✓' : (delta > 0 ? '+.1' : '-.1'),
                                                        style: OsTheme.mono(context, size: 9.5, color: p.inkSecondary),
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                                if (delta != 0.1) const SizedBox(width: 3),
                                              ],
                                            ],
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 16),

                            // Top 3 Execution Receipt
                            SectionMonoLabel('Daily Top 3 (${data.top3.where((t) => t.isDone).length}/${data.top3.length})'),
                            const SizedBox(height: 8),
                            if (data.top3.isEmpty)
                              CarvedWell(
                                padding: const EdgeInsets.all(12),
                                child: Text('No Top 3 priorities scheduled.', style: TextStyle(fontSize: 12, color: p.inkDim)),
                              )
                            else
                              for (var i = 0; i < data.top3.length; i++)
                                Padding(
                                  padding: const EdgeInsets.only(bottom: 6),
                                  child: ShadowRowCard(
                                    settled: data.top3[i].isDone,
                                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                                    child: Row(
                                      children: [
                                        Text('0${i + 1}', style: OsTheme.mono(context, size: 10.5, color: p.inkDim)),
                                        const SizedBox(width: 8),
                                        MonochromeCheckbox(checked: data.top3[i].isDone, size: 15),
                                        const SizedBox(width: 9),
                                        Expanded(
                                          child: Text(
                                            data.top3[i].title,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(
                                              fontSize: 13,
                                              color: data.top3[i].isDone ? p.inkMuted : p.ink,
                                              decoration: data.top3[i].isDone ? TextDecoration.lineThrough : null,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),

                            const SizedBox(height: 14),

                            // Habit Chips
                            SectionMonoLabel('Habit Stacks${isEditing ? ' · Tap to toggle' : ''}'),
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              children: data.habits
                                  .where((h) => h.isScheduledToday || (h.log?.completed ?? false))
                                  .map((h) {
                                final done = h.log?.completed ?? false;
                                return GestureDetector(
                                  onTap: isEditing ? () => unawaited(_toggleHabit(h)) : null,
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                                    decoration: BoxDecoration(
                                      color: done ? p.insetActive : p.wellBg,
                                      borderRadius: BorderRadius.circular(8),
                                      border: Border.all(color: done ? p.borderStrong : p.border),
                                    ),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        MonochromeCheckbox(checked: done, size: 13),
                                        const SizedBox(width: 6),
                                        Text(
                                          h.name,
                                          style: TextStyle(
                                            fontSize: 12,
                                            color: done ? p.ink : p.inkMuted,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                );
                              }).toList(),
                            ),

                            // Workouts & PRs
                            if (data.workouts.isNotEmpty) ...[
                              const SizedBox(height: 16),
                              const SectionMonoLabel('Training & PRs'),
                              const SizedBox(height: 8),
                              for (final w in data.workouts)
                                Padding(
                                  padding: const EdgeInsets.only(bottom: 8),
                                  child: ShadowRowCard(
                                    padding: const EdgeInsets.all(12),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                          children: [
                                            Text(
                                              w.templateName,
                                              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500, color: p.ink),
                                            ),
                                            Text(
                                              '${w.totalSets} sets · ${w.totalVolumeKg} kg',
                                              style: OsTheme.mono(context, size: 10.5, color: p.inkMuted),
                                            ),
                                          ],
                                        ),
                                        if (w.prs.isNotEmpty) ...[
                                          const SizedBox(height: 8),
                                          Wrap(
                                            spacing: 6,
                                            runSpacing: 4,
                                            children: w.prs
                                                .map(
                                                  (pr) => CarvedWell(
                                                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                                    borderColor: p.borderStrong,
                                                    child: Text(
                                                      'PR · ${pr.exerciseName}${pr.weightKg != null && pr.reps != null ? ' ${pr.weightKg}kg×${pr.reps}' : ''}',
                                                      style: OsTheme.mono(context, size: 10, color: p.ink),
                                                    ),
                                                  ),
                                                )
                                                .toList(),
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                                ),
                            ],

                            // Memory Capsule
                            const SizedBox(height: 14),
                            Divider(color: p.borderSubtle, height: 1),
                            const SizedBox(height: 12),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                const SectionMonoLabel('Memory Capsule'),
                                if (isEditing)
                                  PrimarySilverButton(
                                    label: 'Save',
                                    compact: true,
                                    loading: _saving,
                                    onPressed: () => unawaited(
                                      _patchLog({
                                        'reflectionWin': _winCtrl.text.trim(),
                                        'reflectionBlocker': _blockCtrl.text.trim(),
                                        'reflectionNext': _nextCtrl.text.trim(),
                                      }),
                                    ),
                                  ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            if (isEditing) ...[
                              _graceField(context, 'Win', _winCtrl, 'Key win yesterday...', p),
                              const SizedBox(height: 6),
                              _graceField(context, 'Block', _blockCtrl, 'What slowed you down...', p),
                              const SizedBox(height: 6),
                              _graceField(context, 'Next', _nextCtrl, 'First move for today...', p),
                              if (!data.dailyLog.shutdownDone) ...[
                                const SizedBox(height: 10),
                                PrimarySilverButton(
                                  label: 'Seal Yesterday',
                                  onPressed: () {
                                    HapticFeedback.heavyImpact();
                                    unawaited(_patchLog({'shutdownDone': true}));
                                  },
                                ),
                              ],
                            ] else ...[
                              if (data.dailyLog.reflectionWin.isNotEmpty)
                                _memoryTile(context, 'Win', data.dailyLog.reflectionWin, p),
                              if (data.dailyLog.reflectionBlocker.isNotEmpty)
                                _memoryTile(context, 'Blocker', data.dailyLog.reflectionBlocker, p),
                              if (data.dailyLog.reflectionNext.isNotEmpty)
                                _memoryTile(context, 'Next Move', data.dailyLog.reflectionNext, p),
                              if (data.dailyLog.reflectionWin.isEmpty &&
                                  data.dailyLog.reflectionBlocker.isEmpty &&
                                  data.dailyLog.reflectionNext.isEmpty)
                                Text('No reflection logged.', style: TextStyle(fontSize: 12, color: p.inkDim)),
                            ],

                            if (data.dailyLog.scratchpadMd.trim().isNotEmpty) ...[
                              const SizedBox(height: 10),
                              CarvedWell(
                                padding: const EdgeInsets.all(12),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const SectionMonoLabel('Scratchpad'),
                                    const SizedBox(height: 6),
                                    Text(
                                      data.dailyLog.scratchpadMd,
                                      style: OsTheme.mono(context, size: 11.5, color: p.inkSecondary),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _graceField(
    BuildContext context,
    String label,
    TextEditingController ctrl,
    String hint,
    OsPalette p,
  ) {
    return CarvedWell(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      child: Row(
        children: [
          SizedBox(width: 44, child: Text(label, style: OsTheme.mono(context, size: 10.5, color: p.inkMuted))),
          Expanded(
            child: TextField(
              controller: ctrl,
              style: TextStyle(fontSize: 12.5, color: p.ink),
              decoration: InputDecoration(
                border: InputBorder.none,
                isDense: true,
                hintText: hint,
                hintStyle: TextStyle(fontSize: 12.5, color: p.inkDim),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _memoryTile(BuildContext context, String label, String value, OsPalette p) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: CarvedWell(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(width: 68, child: SectionMonoLabel(label, color: p.inkDim)),
            Expanded(child: Text(value, style: TextStyle(fontSize: 12.5, color: p.inkSecondary))),
          ],
        ),
      ),
    );
  }
}

class _DossierRingPainter extends CustomPainter {
  const _DossierRingPainter({
    required this.progress,
    required this.trackColor,
    required this.arcColor,
  });

  final double progress;
  final Color trackColor;
  final Color arcColor;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final r = (size.width - 6) / 2;
    canvas.drawCircle(
      center,
      r,
      Paint()
        ..color = trackColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3.5,
    );
    if (progress > 0) {
      canvas.drawArc(
        Rect.fromCircle(center: center, radius: r),
        -math.pi / 2,
        2 * math.pi * progress,
        false,
        Paint()
          ..color = arcColor
          ..style = PaintingStyle.stroke
          ..strokeWidth = 3.5
          ..strokeCap = StrokeCap.round,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _DossierRingPainter old) =>
      old.progress != progress || old.arcColor != arcColor;
}
