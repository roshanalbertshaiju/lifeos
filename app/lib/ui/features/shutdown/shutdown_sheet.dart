import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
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
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _ShutdownSheetContent(controller: controller, todayData: todayData),
  );
}

class _SealedReceipt {
  const _SealedReceipt({
    required this.score,
    required this.tierLabel,
    required this.top3Done,
    required this.top3Total,
    required this.habitsDone,
    required this.habitsTotal,
    required this.focusMins,
    required this.waterMl,
    required this.streak,
    required this.tomorrowArmed,
    required this.winText,
  });

  final int score;
  final String tierLabel;
  final int top3Done;
  final int top3Total;
  final int habitsDone;
  final int habitsTotal;
  final int focusMins;
  final int waterMl;
  final int streak;
  final int tomorrowArmed;
  final String winText;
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
  late int _phoneMins;
  late int _waterMl;
  late final TextEditingController _winCtrl;
  late final List<String> _selectedTop3Ids;
  final List<String> _newTop3Titles = [];
  final TextEditingController _newTop3Ctrl = TextEditingController();
  final Set<String> _loggedHabitIds = {};
  bool _markGoingToSleep = false;
  DateTime _bedtimeLocal = DateTime.now();
  String _bedPreset = 'now';
  bool _saving = false;
  _SealedReceipt? _receipt;

  List<TaskItem> get _unfinished => [
        ...widget.todayData.top3,
        ...widget.todayData.todayTasks,
      ].where((t) => !t.isDone).toList();

  @override
  void initState() {
    super.initState();
    _triage = {for (final t in _unfinished) t.id: 'tomorrow'};
    _phoneMins = widget.todayData.dailyLog.phoneMinsManual ?? 0;
    _waterMl = widget.todayData.dailyLog.waterMl ?? 0;
    _winCtrl = TextEditingController(text: widget.todayData.dailyLog.reflectionWin);
    _selectedTop3Ids = widget.todayData.tomorrowTop3.map((t) => t.id).toList();
    final now = DateTime.now();
    _bedtimeLocal = DateTime(now.year, now.month, now.day, now.hour, now.minute);
  }

  @override
  void dispose() {
    _winCtrl.dispose();
    _newTop3Ctrl.dispose();
    super.dispose();
  }

  int get _totalPicked => _selectedTop3Ids.length + _newTop3Titles.length;

  Future<void> _logHabit(HabitWithLog h) async {
    HapticFeedback.lightImpact();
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
      final bedtimeToSave = _markGoingToSleep
          ? (_bedPreset == 'now' ? DateTime.now() : _bedtimeLocal)
          : null;
      final winText = _winCtrl.text.trim();
      await widget.controller.repo.commitShutdown({
        'date': widget.todayData.date,
        'tomorrowDate': widget.todayData.tomorrowDate,
        'triage': _unfinished
            .map((t) => {'taskId': t.id, 'action': _triage[t.id] ?? 'tomorrow'})
            .toList(),
        'dailyLogPatch': {
          'phoneMinsManual': _phoneMins,
          'waterMl': _waterMl,
          if (winText.isNotEmpty) 'reflectionWin': winText,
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
      await widget.controller.signals.markShutdownSealed(widget.todayData.date);

      HapticFeedback.heavyImpact();
      widget.controller.bumpRevision();

      final scheduledHabits = widget.todayData.habits.where((h) => h.isScheduledToday).toList();
      final habitsDone = scheduledHabits
          .where((h) => (h.log?.completed ?? false) || _loggedHabitIds.contains(h.id))
          .length;
      final top3Done = widget.todayData.top3.where((t) => t.isDone).length;
      final sleepMins = DailyOsDate.sleepMinutes(
        widget.todayData.dailyLog.sleepStart,
        widget.todayData.dailyLog.sleepEnd,
      );
      final targetMl = widget.todayData.settings.waterTargetMl > 0
          ? widget.todayData.settings.waterTargetMl
          : 2500;
      final score = DailyOsDate.computeDailyScore(
        top3Done: top3Done,
        top3Total: widget.todayData.top3.length,
        habitsDone: habitsDone,
        habitsTotal: scheduledHabits.length,
        sleepLogged: sleepMins != null && sleepMins > 0,
        waterMl: _waterMl,
        waterTargetMl: targetMl,
        shutdownDone: true,
      );
      final tier = DailyOsDate.computeDayTier(
        score: score,
        top3Done: top3Done,
        habitsDone: habitsDone,
        habitsTotal: scheduledHabits.length,
        shutdownDone: true,
        focusMins: widget.todayData.todayFocusMins,
      );
      final wasActive = widget.todayData.dailyTier != 'empty';
      final baseStreak = widget.todayData.momentum?.activeStreak ?? 0;
      final nextStreak = wasActive ? (baseStreak > 0 ? baseStreak : 1) : baseStreak + 1;

      if (mounted) {
        setState(() {
          _receipt = _SealedReceipt(
            score: score,
            tierLabel: tier == 'full_sweep'
                ? 'Full Sweep'
                : tier == 'strong'
                    ? 'Strong Day'
                    : 'Day Sealed',
            top3Done: top3Done,
            top3Total: widget.todayData.top3.length,
            habitsDone: habitsDone,
            habitsTotal: scheduledHabits.length,
            focusMins: widget.todayData.todayFocusMins,
            waterMl: _waterMl,
            streak: nextStreak,
            tomorrowArmed: _totalPicked,
            winText: winText,
          );
        });
      }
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
    final mq = MediaQuery.of(context);
    final bottomSpace = math.max(mq.viewInsets.bottom, mq.viewPadding.bottom) + 16;

    if (_receipt != null) {
      return _buildSealedReceipt(context, _receipt!, p, bottomSpace);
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
                        SectionMonoLabel('Step $_step of 3 · 60-Second Shutdown', color: p.inkMuted),
                        const SizedBox(height: 4),
                        Text(
                          _step == 1
                              ? 'Task Triage (Smart Rollover)'
                              : _step == 2
                                  ? 'Quick Log & Win'
                                  : "Arm Tomorrow's Top 3",
                          style: OsTheme.display(context, size: 17),
                        ),
                      ],
                    ),
                  ),
                  Row(
                    children: [
                      CarvedWell(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                        onTap: () {
                          Navigator.of(context).pop();
                          widget.controller.requestVoiceRitual('evening_shutdown');
                        },
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.graphic_eq_rounded, size: 13.5, color: p.inkSecondary),
                            const SizedBox(width: 4),
                            Text('Voice', style: OsTheme.mono(context, size: 10.5, color: p.inkSecondary)),
                          ],
                        ),
                      ),
                      const SizedBox(width: 6),
                      if (_step == 1 && _unfinished.length > 1) ...[
                        CarvedWell(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                          onTap: () {
                            HapticFeedback.selectionClick();
                            setState(() {
                              for (final t in _unfinished) {
                                _triage[t.id] = 'tomorrow';
                              }
                            });
                          },
                          child: Text('All → Tmrw', style: OsTheme.mono(context, size: 10.5, color: p.inkSecondary)),
                        ),
                        const SizedBox(width: 6),
                      ],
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

              // 3-segment progress bar
              Row(
                children: [
                  for (var s = 1; s <= 3; s++) ...[
                    Expanded(child: MonochromeProgressBar(value: _step >= s ? 1.0 : 0.0, height: 4)),
                    if (s < 3) const SizedBox(width: 6),
                  ],
                ],
              ),
              const SizedBox(height: 18),

              if (_step == 1) _buildStep1(context, p),
              if (_step == 2) _buildStep2(context, p),
              if (_step == 3) _buildStep3(context, p),

              const SizedBox(height: 18),
              Divider(color: p.borderSubtle, height: 1),
              const SizedBox(height: 14),

              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Opacity(
                    opacity: _step == 1 ? 0.35 : 1,
                    child: CarvedWell(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                      onTap: _step > 1
                          ? () {
                              HapticFeedback.selectionClick();
                              setState(() => _step--);
                            }
                          : null,
                      child: Text('← Back', style: TextStyle(fontSize: 12.5, color: p.inkMuted)),
                    ),
                  ),
                  if (_step < 3)
                    PrimarySilverButton(
                      label: 'Next Card →',
                      onPressed: () {
                        HapticFeedback.selectionClick();
                        setState(() => _step++);
                      },
                    )
                  else
                    PrimarySilverButton(
                      label: 'Seal Day ✓',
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

  Widget _buildSealedReceipt(BuildContext context, _SealedReceipt r, OsPalette p, double bottomSpace) {
    return Padding(
      padding: EdgeInsets.only(bottom: bottomSpace, left: 16, right: 16, top: 24),
      child: ObsidianCard(
        variant: ObsidianSurfaceVariant.raised,
        padding: const EdgeInsets.all(24),
        radius: 22,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Center(
              child: SectionMonoLabel('${widget.todayData.date} · ${r.tierLabel}', color: p.inkDim),
            ),
            const SizedBox(height: 4),
            Center(child: Text('Day Sealed', style: OsTheme.display(context, size: 22))),
            const SizedBox(height: 20),

            // Score Ring
            Center(
              child: SizedBox(
                width: 112,
                height: 112,
                child: Stack(
                  alignment: Alignment.center,
                  children: [
                    CustomPaint(
                      size: const Size.square(112),
                      painter: _ReceiptRingPainter(
                        progress: (r.score / 100.0).clamp(0.0, 1.0),
                        trackColor: p.border,
                        arcColor: p.signal,
                      ),
                    ),
                    Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text('${r.score}%', style: OsTheme.mono(context, size: 24, weight: FontWeight.w600)),
                        const SizedBox(height: 2),
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.local_fire_department_rounded, size: 13, color: p.inkSecondary),
                            const SizedBox(width: 2),
                            Text('${r.streak}d', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                          ],
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 20),

            Row(
              children: [
                Expanded(child: _receiptStat(context, 'Top 3', '${r.top3Done}/${r.top3Total}', p)),
                const SizedBox(width: 8),
                Expanded(child: _receiptStat(context, 'Habits', '${r.habitsDone}/${r.habitsTotal}', p)),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(child: _receiptStat(context, 'Deep Work', DailyOsDate.formatHm(r.focusMins), p)),
                const SizedBox(width: 8),
                Expanded(
                  child: _receiptStat(
                    context,
                    'Hydration',
                    DailyOsDate.formatWater(r.waterMl),
                    p,
                    valueColor: HydrationRingGauge.waterBlue,
                  ),
                ),
              ],
            ),

            if (r.winText.isNotEmpty) ...[
              const SizedBox(height: 12),
              CarvedWell(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                child: Row(
                  children: [
                    SectionMonoLabel('Win', color: p.inkDim),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        r.winText,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 12.5, color: p.inkSecondary),
                      ),
                    ),
                  ],
                ),
              ),
            ],

            const SizedBox(height: 14),
            Text(
              r.tomorrowArmed > 0
                  ? '${r.tomorrowArmed} ${r.tomorrowArmed == 1 ? 'priority' : 'priorities'} armed for tomorrow. Rest well.'
                  : 'Today locked into your Life Ledger. Rest well.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12.5, color: p.inkMuted),
            ),
            const SizedBox(height: 16),
            PrimarySilverButton(
              label: 'Done',
              onPressed: () => Navigator.of(context).pop(),
            ),
          ],
        ),
      ),
    );
  }

  Widget _receiptStat(
    BuildContext context,
    String label,
    String value,
    OsPalette p, {
    Color? valueColor,
  }) {
    return CarvedWell(
      padding: const EdgeInsets.all(11),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SectionMonoLabel(label, color: p.inkDim),
          const SizedBox(height: 4),
          Text(
            value,
            style: OsTheme.mono(context, size: 15, weight: FontWeight.w600, color: valueColor ?? p.ink),
          ),
        ],
      ),
    );
  }

  Widget _buildStep1(BuildContext context, OsPalette p) {
    if (_unfinished.isEmpty) {
      return CarvedWell(
        padding: const EdgeInsets.all(20),
        child: Text(
          'Clean sweep — zero unfinished tasks today.',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 13, color: p.inkMuted),
        ),
      );
    }

    return ConstrainedBox(
      constraints: const BoxConstraints(maxHeight: 320),
      child: ListView.separated(
        shrinkWrap: true,
        itemCount: _unfinished.length,
        separatorBuilder: (_, _) => const SizedBox(height: 10),
        itemBuilder: (context, idx) {
          final t = _unfinished[idx];
          final selected = _triage[t.id] ?? 'tomorrow';
          return ShadowRowCard(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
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
                        child: Text(
                          t.rolloverCount >= 2 ? '×${t.rolloverCount} · keep or cut?' : '×${t.rolloverCount}',
                          style: OsTheme.mono(
                            context,
                            size: 10.5,
                            color: t.rolloverCount >= 2 ? p.ink : p.inkSecondary,
                          ),
                        ),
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
                          onTap: () {
                            HapticFeedback.selectionClick();
                            setState(() => _triage[t.id] = opt.$1);
                          },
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
                                fontSize: 11.5,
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
          );
        },
      ),
    );
  }

  Widget _buildStep2(BuildContext context, OsPalette p) {
    final remaining = widget.todayData.habits
        .where((h) => h.isScheduledToday && !(h.log?.completed ?? false) && !_loggedHabitIds.contains(h.id))
        .toList();
    final blue = p.isDark ? HydrationRingGauge.waterBlue : HydrationRingGauge.waterBlueLightMode;
    final targetMl = widget.todayData.settings.waterTargetMl > 0
        ? widget.todayData.settings.waterTargetMl
        : 2500;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // Zero-math Phone + Water quick-tap tiles
        Row(
          children: [
            Expanded(
              child: CarvedWell(
                padding: const EdgeInsets.all(11),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const SectionMonoLabel('Phone Time'),
                        if (_phoneMins > 0)
                          GestureDetector(
                            onTap: () {
                              HapticFeedback.selectionClick();
                              setState(() => _phoneMins = 0);
                            },
                            child: Icon(Icons.refresh_rounded, size: 13, color: p.inkDim),
                          ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      DailyOsDate.formatCompactHm(_phoneMins),
                      style: OsTheme.mono(context, size: 18, weight: FontWeight.w600),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        for (final opt in const [(15, '+15m'), (30, '+30m'), (60, '+1h')]) ...[
                          Expanded(
                            child: GestureDetector(
                              onTap: () {
                                HapticFeedback.selectionClick();
                                setState(() => _phoneMins = (_phoneMins + opt.$1).clamp(0, 1440));
                              },
                              child: Container(
                                padding: const EdgeInsets.symmetric(vertical: 5),
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: p.insetBg,
                                  borderRadius: BorderRadius.circular(6),
                                  border: Border.all(color: p.border),
                                ),
                                child: Text(opt.$2, style: OsTheme.mono(context, size: 9.5, color: p.inkSecondary)),
                              ),
                            ),
                          ),
                          if (opt.$1 != 60) const SizedBox(width: 4),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(width: 10),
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
                          DailyOsDate.formatWater(targetMl),
                          style: OsTheme.mono(context, size: 9.5, color: p.inkDim),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      DailyOsDate.formatWater(_waterMl),
                      style: OsTheme.mono(context, size: 18, weight: FontWeight.w600),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        for (final ml in const [250, 500]) ...[
                          Expanded(
                            child: GestureDetector(
                              onTap: () {
                                HapticFeedback.selectionClick();
                                setState(() => _waterMl = (_waterMl + ml).clamp(0, 20000));
                              },
                              child: Container(
                                padding: const EdgeInsets.symmetric(vertical: 5),
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: p.insetBg,
                                  borderRadius: BorderRadius.circular(6),
                                  border: Border.all(color: blue.withValues(alpha: 0.3)),
                                ),
                                child: Text('+$ml', style: OsTheme.mono(context, size: 9.5, color: blue)),
                              ),
                            ),
                          ),
                          if (ml != 500) const SizedBox(width: 4),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),

        // Optional 1-line Today's Win
        CarvedWell(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          child: Row(
            children: [
              SectionMonoLabel('Win', color: p.inkMuted),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _winCtrl,
                  style: TextStyle(fontSize: 13, color: p.ink),
                  decoration: InputDecoration(
                    border: InputBorder.none,
                    isDense: true,
                    hintText: 'One thing that went right today (optional)...',
                    hintStyle: TextStyle(fontSize: 13, color: p.inkDim),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),

        SectionMonoLabel('Remaining Habits (${remaining.length})'),
        const SizedBox(height: 8),
        if (remaining.isEmpty)
          CarvedWell(
            padding: const EdgeInsets.all(14),
            child: Text('All scheduled habits logged for today.', style: TextStyle(fontSize: 12.5, color: p.inkMuted)),
          )
        else
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: remaining
                .map(
                  (h) => GestureDetector(
                    onTap: () => _logHabit(h),
                    child: ShadowRowCard(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(h.name, style: TextStyle(fontSize: 12.5, color: p.ink)),
                          const SizedBox(width: 8),
                          Text('+ Log', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                        ],
                      ),
                    ),
                  ),
                )
                .toList(),
          ),
      ],
    );
  }

  Widget _buildStep3(BuildContext context, OsPalette p) {
    final seen = <String>{};
    final candidates = <TaskItem>[];
    for (final t in [
      ..._unfinished.where((t) => _triage[t.id] == 'tomorrow'),
      ...widget.todayData.tomorrowTop3,
      ...widget.todayData.backlogCandidates,
    ]) {
      if (seen.add(t.id)) candidates.add(t);
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              'Pick up to 3 for ${widget.todayData.tomorrowDate}',
              style: TextStyle(fontSize: 12.5, color: p.inkMuted),
            ),
            Text('$_totalPicked/3', style: OsTheme.mono(context, size: 12, weight: FontWeight.w600)),
          ],
        ),
        const SizedBox(height: 10),
        CarvedWell(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: Row(
            children: [
              Icon(Icons.add_rounded, size: 16, color: p.inkDim),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _newTop3Ctrl,
                  enabled: _totalPicked < 3,
                  style: TextStyle(fontSize: 13, color: p.ink),
                  decoration: InputDecoration(
                    border: InputBorder.none,
                    isDense: true,
                    hintText: _totalPicked >= 3 ? 'Top 3 full' : 'Type new Top 3 priority & press enter...',
                    hintStyle: TextStyle(fontSize: 13, color: p.inkDim),
                  ),
                  onSubmitted: (val) {
                    final clean = val.trim();
                    if (clean.isEmpty || _totalPicked >= 3) return;
                    HapticFeedback.selectionClick();
                    setState(() {
                      _newTop3Titles.add(clean);
                      _newTop3Ctrl.clear();
                    });
                  },
                ),
              ),
            ],
          ),
        ),
        if (_newTop3Titles.isNotEmpty) ...[
          const SizedBox(height: 8),
          for (var i = 0; i < _newTop3Titles.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: ShadowRowCard(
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
          constraints: const BoxConstraints(maxHeight: 200),
          child: ListView.separated(
            shrinkWrap: true,
            itemCount: candidates.length,
            separatorBuilder: (_, _) => const SizedBox(height: 6),
            itemBuilder: (context, idx) {
              final t = candidates[idx];
              final picked = _selectedTop3Ids.contains(t.id);
              return GestureDetector(
                onTap: () {
                  HapticFeedback.selectionClick();
                  setState(() {
                    if (picked) {
                      _selectedTop3Ids.remove(t.id);
                    } else if (_totalPicked < 3) {
                      _selectedTop3Ids.add(t.id);
                    }
                  });
                },
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(
                    color: picked ? p.insetActive : p.wellBg,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: picked ? p.borderStrong : p.border),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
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
                ),
              );
            },
          ),
        ),
        const SizedBox(height: 12),

        // Optional Going to Sleep Toggle
        GestureDetector(
          onTap: () {
            HapticFeedback.selectionClick();
            setState(() => _markGoingToSleep = !_markGoingToSleep);
          },
          child: Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: _markGoingToSleep ? p.insetActive : p.wellBg,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: _markGoingToSleep ? p.borderStrong : p.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Icon(
                      Icons.bedtime_rounded,
                      size: 17,
                      color: _markGoingToSleep ? p.signal : p.inkMuted,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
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
                          const SizedBox(height: 2),
                          Text(
                            _markGoingToSleep
                                ? 'Bedtime ${DailyOsDate.formatLocalClock(_bedtimeLocal)} · Morning pickup check-in armed'
                                : 'Arms overnight pickup detection & morning wake check-in',
                            style: TextStyle(fontSize: 11, color: p.inkMuted),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    MonochromeCheckbox(checked: _markGoingToSleep, circular: true, size: 18),
                  ],
                ),
                if (_markGoingToSleep) ...[
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final opt in const [
                        ('now', 'Now', 0),
                        ('+15', '+15m', 15),
                        ('+30', '+30m', 30),
                      ])
                        GestureDetector(
                          onTap: () {
                            final t = DateTime.now().add(Duration(minutes: opt.$3));
                            setState(() {
                              _bedtimeLocal = DateTime(t.year, t.month, t.day, t.hour, t.minute);
                              _bedPreset = opt.$1;
                            });
                          },
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                            decoration: BoxDecoration(
                              color: _bedPreset == opt.$1 ? p.insetActive : p.wellBg,
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(
                                color: _bedPreset == opt.$1 ? p.borderStrong : p.border,
                              ),
                            ),
                            child: Text(
                              opt.$2,
                              style: OsTheme.mono(
                                context,
                                size: 11,
                                color: _bedPreset == opt.$1 ? p.ink : p.inkMuted,
                              ),
                            ),
                          ),
                        ),
                      GestureDetector(
                        onTap: () async {
                          final picked = await showTimePicker(
                            context: context,
                            initialTime: TimeOfDay.fromDateTime(_bedtimeLocal),
                          );
                          if (picked != null && mounted) {
                            setState(() {
                              _bedtimeLocal = DailyOsDate.resolveBedtimeLocal(
                                DateTime.now(),
                                picked.hour,
                                picked.minute,
                              );
                              _bedPreset = 'custom';
                            });
                          }
                        },
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                          decoration: BoxDecoration(
                            color: _bedPreset == 'custom' ? p.insetActive : p.wellBg,
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(
                              color: _bedPreset == 'custom' ? p.borderStrong : p.border,
                            ),
                          ),
                          child: Text(
                            _bedPreset == 'custom'
                                ? DailyOsDate.formatLocalClock(_bedtimeLocal)
                                : 'Pick time',
                            style: OsTheme.mono(
                              context,
                              size: 11,
                              color: _bedPreset == 'custom' ? p.ink : p.inkMuted,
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
        ),
      ],
    );
  }
}

class _ReceiptRingPainter extends CustomPainter {
  const _ReceiptRingPainter({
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
    final radius = (size.width - 10) / 2;
    canvas.drawCircle(
      center,
      radius,
      Paint()
        ..color = trackColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = 5,
    );
    if (progress > 0) {
      canvas.drawArc(
        Rect.fromCircle(center: center, radius: radius),
        -math.pi / 2,
        2 * math.pi * progress,
        false,
        Paint()
          ..color = arcColor
          ..style = PaintingStyle.stroke
          ..strokeWidth = 5
          ..strokeCap = StrokeCap.round,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _ReceiptRingPainter old) =>
      old.progress != progress || old.arcColor != arcColor;
}
