import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../../../data/repositories/daily_os_repository.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../coach/coach_screen.dart';
import '../insights/day_dossier_sheet.dart';
import '../insights/insights_screen.dart';
import '../library/library_vault_screen.dart';
import '../settings/settings_screen.dart';
import '../shutdown/shutdown_sheet.dart';
import '../sleep/sleep_sheets.dart';
import '../tasks/tasks_projects_screen.dart';
import '../today/focus_zen_screen.dart';
import '../today/today_screen.dart';
import '../weekly/weekly_reset_sheet.dart';
import '../workouts/workout_screen.dart';

class DailyOsShell extends StatefulWidget {
  const DailyOsShell({super.key, required this.controller});

  final AppController controller;

  @override
  State<DailyOsShell> createState() => _DailyOsShellState();
}

class _DailyOsShellState extends State<DailyOsShell> with WidgetsBindingObserver {
  int _tabIndex = 0;
  // Lazily instantiate tabs on first visit so cold start mounts only TodayScreen
  final Set<int> _visitedTabs = {0};
  bool _wakeSheetOpen = false;
  bool _shutdownSheetOpen = false;
  int _lastHandledWakeTick = 0;
  int _lastHandledShutdownTick = 0;
  int _lastHandledFocusDriftTick = 0;
  int _lastHandledBedtimeTick = 0;
  int _lastHandledWorkoutTick = 0;
  int _lastHandledWeeklyTick = 0;
  int _lastHandledVoiceRitualTick = 0;
  int _lastHandledCoachPromptTick = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _lastHandledWakeTick = widget.controller.sleep.wakePromptRequestTick;
    _lastHandledShutdownTick = widget.controller.shutdownPromptTick;
    _lastHandledFocusDriftTick = widget.controller.focusDriftPromptTick;
    _lastHandledBedtimeTick = widget.controller.bedtimePromptTick;
    _lastHandledWorkoutTick = widget.controller.workoutPromptTick;
    _lastHandledWeeklyTick = widget.controller.weeklyPromptTick;
    _lastHandledVoiceRitualTick = widget.controller.voiceRitualTick;
    _lastHandledCoachPromptTick = widget.controller.coachPromptTick;
    widget.controller.sleep.addListener(_onSleepChange);
    widget.controller.addListener(_onControllerSignals);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(_checkWakePromptOnEntry());
      if (widget.controller.shutdownPromptTick > 0) {
        unawaited(_presentShutdownFromReminder());
      } else if (widget.controller.focusDriftPromptTick > 0) {
        unawaited(_presentFocusZenFromDrift());
      } else if (widget.controller.bedtimePromptTick > 0) {
        unawaited(_presentBedtimeFromCue());
      } else if (widget.controller.workoutPromptTick > 0) {
        _selectTab(2);
      } else if (widget.controller.weeklyPromptTick > 0) {
        unawaited(showWeeklyResetSheet(context, controller: widget.controller));
      } else if (widget.controller.voiceRitualTick > 0) {
        _selectTab(5);
      }
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.controller.sleep.removeListener(_onSleepChange);
    widget.controller.removeListener(_onControllerSignals);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited(widget.controller.onAppResumed());
      unawaited(_checkWakePromptOnEntry());
    }
  }

  void _onControllerSignals() {
    final tick = widget.controller.shutdownPromptTick;
    if (tick != _lastHandledShutdownTick) {
      _lastHandledShutdownTick = tick;
      unawaited(_presentShutdownFromReminder());
    }
    final driftTick = widget.controller.focusDriftPromptTick;
    if (driftTick != _lastHandledFocusDriftTick) {
      _lastHandledFocusDriftTick = driftTick;
      unawaited(_presentFocusZenFromDrift());
    }
    final bedtimeTick = widget.controller.bedtimePromptTick;
    if (bedtimeTick != _lastHandledBedtimeTick) {
      _lastHandledBedtimeTick = bedtimeTick;
      unawaited(_presentBedtimeFromCue());
    }
    final workoutTick = widget.controller.workoutPromptTick;
    if (workoutTick != _lastHandledWorkoutTick) {
      _lastHandledWorkoutTick = workoutTick;
      _selectTab(2);
    }
    final weeklyTick = widget.controller.weeklyPromptTick;
    if (weeklyTick != _lastHandledWeeklyTick) {
      _lastHandledWeeklyTick = weeklyTick;
      unawaited(showWeeklyResetSheet(context, controller: widget.controller));
    }
    final ritualTick = widget.controller.voiceRitualTick;
    if (ritualTick != _lastHandledVoiceRitualTick) {
      _lastHandledVoiceRitualTick = ritualTick;
      _selectTab(5);
    }
    final promptTick = widget.controller.coachPromptTick;
    if (promptTick != _lastHandledCoachPromptTick) {
      _lastHandledCoachPromptTick = promptTick;
      _selectTab(5);
    }
  }

  Future<void> _presentFocusZenFromDrift() async {
    if (!mounted) return;
    _selectTab(0);
    final task = widget.controller.consumePendingFocusTask();
    if (!widget.controller.focusActive) {
      widget.controller.startFocus(
        taskId: task.taskId,
        label: (task.taskTitle != null && task.taskTitle!.isNotEmpty)
            ? task.taskTitle!
            : 'Deep Work Reset',
        pomodoroMins: 25,
      );
    }
    await showFocusZenScreen(context, controller: widget.controller);
  }

  Future<void> _presentBedtimeFromCue() async {
    if (!mounted) return;
    _selectTab(0);
    if (!widget.controller.sleep.isSleeping) {
      await showGoingToSleepSheet(context, controller: widget.controller);
    }
  }

  Future<void> _presentShutdownFromReminder() async {
    if (!mounted || _shutdownSheetOpen) return;
    _shutdownSheetOpen = true;
    try {
      final date = widget.controller.currentDate;
      final todayData = widget.controller.repo.getMemoryToday(date) ??
          await widget.controller.repo.getToday(date);
      if (!mounted) return;
      _selectTab(0);
      await showShutdownSheet(context, controller: widget.controller, todayData: todayData);
    } catch (_) {
      // Ignore if offline before initial load
    } finally {
      _shutdownSheetOpen = false;
    }
  }

  void _openDayDossier(String date, {bool openGraceEdit = false}) {
    _selectTab(4);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      unawaited(
        showDayDossierSheet(
          context,
          controller: widget.controller,
          date: date,
          initialGraceEdit: openGraceEdit,
        ),
      );
    });
  }

  void _onSleepChange() {
    final tick = widget.controller.sleep.wakePromptRequestTick;
    if (tick != _lastHandledWakeTick) {
      _lastHandledWakeTick = tick;
      unawaited(_presentWakeCheckinIfNeeded());
    }
  }

  Future<void> _checkWakePromptOnEntry() async {
    final shouldPrompt = await widget.controller.sleep.refreshNativeWakeState(
      requestPromptIfReady: false,
    );
    if (!mounted) return;
    if (shouldPrompt) {
      await _presentWakeCheckinIfNeeded();
    }
  }

  Future<void> _presentWakeCheckinIfNeeded() async {
    if (!mounted || _wakeSheetOpen) return;
    final active = widget.controller.sleep.active;
    if (active == null) return;
    _wakeSheetOpen = true;
    try {
      await showWakeCheckinSheet(
        context,
        controller: widget.controller,
        session: active,
      );
    } finally {
      _wakeSheetOpen = false;
    }
  }

  void _selectTab(int idx) {
    if (_tabIndex == idx) return;
    setState(() {
      _tabIndex = idx;
      _visitedTabs.add(idx);
    });
  }

  static const _tabs = [
    (label: 'Today', icon: Icons.grid_view_rounded),
    (label: 'Tasks', icon: Icons.check_box_outlined),
    (label: 'Gym', icon: Icons.fitness_center_rounded),
    (label: 'Vault', icon: Icons.menu_book_rounded),
    (label: 'Stats', icon: Icons.bar_chart_rounded),
    (label: 'Coach', icon: Icons.auto_awesome_rounded),
  ];

  void _openSettings() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SettingsScreen(controller: widget.controller),
      ),
    );
  }

  Future<void> _openQuickCapture() async {
    final ctrl = TextEditingController();
    var mode = 'task'; // task | top3 | note | focus

    try {
      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        useSafeArea: true,
        backgroundColor: Colors.transparent,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, setModal) {
            final p = OsPalette.of(ctx);
            final mq = MediaQuery.of(ctx);
            final bottomSpace = math.max(mq.viewInsets.bottom, mq.viewPadding.bottom) + 16;
            return Padding(
              padding: EdgeInsets.only(
                bottom: bottomSpace,
                left: 12,
                right: 12,
              ),
              child: ObsidianCard(
                variant: ObsidianSurfaceVariant.raised,
                radius: 20,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const SectionMonoLabel('Quick Capture'),
                        Row(
                          children: [
                            for (final m in const [
                              ('task', 'Task'),
                              ('top3', 'Top 3'),
                              ('note', 'Vault'),
                              ('focus', 'Focus'),
                            ])
                              Padding(
                                padding: const EdgeInsets.only(left: 4),
                                child: GestureDetector(
                                  onTap: () => setModal(() => mode = m.$1),
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                    decoration: BoxDecoration(
                                      color: mode == m.$1 ? p.insetActive : p.wellBg,
                                      borderRadius: BorderRadius.circular(7),
                                      border: Border.all(
                                        color: mode == m.$1 ? p.borderStrong : p.border,
                                      ),
                                    ),
                                    child: Text(
                                      m.$2,
                                      style: OsTheme.mono(
                                        ctx,
                                        size: 11,
                                        color: mode == m.$1 ? p.ink : p.inkMuted,
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    CarvedWell(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                      child: TextField(
                        controller: ctrl,
                        autofocus: true,
                        style: TextStyle(fontSize: 14, color: p.ink),
                        decoration: InputDecoration(
                          border: InputBorder.none,
                          hintText: mode == 'note'
                              ? 'Idea or note title...'
                              : mode == 'focus'
                                  ? 'Deep work label...'
                                  : 'Capture task (#work @tomorrow !top3)...',
                          hintStyle: TextStyle(fontSize: 14, color: p.inkDim),
                        ),
                        onSubmitted: (_) => _submitQuickCapture(ctx, mode, ctrl.text),
                      ),
                    ),
                    const SizedBox(height: 12),
                    PrimarySilverButton(
                      label: mode == 'focus'
                          ? 'Start Focus Timer'
                          : mode == 'note'
                              ? 'Save to Idea Vault'
                              : mode == 'top3'
                                  ? 'Pin to Daily Top 3'
                                  : 'Add Task',
                      onPressed: () => _submitQuickCapture(ctx, mode, ctrl.text),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
      );
    } finally {
      ctrl.dispose();
    }
  }

  Future<void> _submitQuickCapture(BuildContext sheetCtx, String mode, String raw) async {
    final clean = raw.trim();
    if (clean.isEmpty) return;
    if (mode == 'focus') {
      widget.controller.startFocus(label: clean);
      if (sheetCtx.mounted) Navigator.pop(sheetCtx);
      setState(() => _tabIndex = 0);
      return;
    }
    if (mode == 'note') {
      await widget.controller.repo.createVaultNote({
        'title': clean,
        'contentMd': '',
        'tags': ['quick-capture'],
        'pinned': false,
      });
    } else {
      final parsed = parseQuickTask(clean, widget.controller.currentDate);
      await widget.controller.repo.createTask({
        'title': parsed.title,
        'listName': parsed.listName,
        'scheduledDate': parsed.scheduledDate ?? widget.controller.currentDate,
        'isTop3': mode == 'top3' || parsed.isTop3,
      });
    }
    widget.controller.bumpRevision();
    if (sheetCtx.mounted) Navigator.pop(sheetCtx);
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final isWide = MediaQuery.of(context).size.width >= 860;

    final pages = [
      TodayScreen(
        controller: widget.controller,
        onOpenSettings: _openSettings,
        onReviewYesterday: (yesterdayDate) => _openDayDossier(yesterdayDate, openGraceEdit: true),
      ),
      _visitedTabs.contains(1)
          ? TasksProjectsScreen(controller: widget.controller)
          : const SizedBox.shrink(),
      _visitedTabs.contains(2)
          ? WorkoutScreen(controller: widget.controller)
          : const SizedBox.shrink(),
      _visitedTabs.contains(3)
          ? LibraryVaultScreen(
              controller: widget.controller,
              onJumpToDate: (date) => _openDayDossier(date),
            )
          : const SizedBox.shrink(),
      _visitedTabs.contains(4)
          ? InsightsScreen(controller: widget.controller)
          : const SizedBox.shrink(),
      _visitedTabs.contains(5)
          ? CoachScreen(controller: widget.controller)
          : const SizedBox.shrink(),
    ];

    final body = Stack(
      children: [
        IndexedStack(index: _tabIndex, children: pages),
        // Floating Global Focus Pill listens ONLY to focusTimer (never rebuilds shell)
        // Lifted cleanly above the + FAB on mobile so they never collide
        ListenableBuilder(
          listenable: widget.controller.focusTimer,
          builder: (context, _) {
            final c = widget.controller;
            if (_tabIndex == 0 || !c.focusActive) return const SizedBox.shrink();
            final hasFab = !isWide && _tabIndex != 5;
            final bottomPad = isWide
                ? MediaQuery.viewPaddingOf(context).bottom + 18
                : (hasFab ? 72.0 : 14.0);
            return Positioned(
              left: isWide ? null : 12,
              right: isWide ? 18 : 12,
              bottom: bottomPad,
              child: ObsidianCard(
                variant: ObsidianSurfaceVariant.raised,
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                radius: 14,
                child: Row(
                  mainAxisSize: isWide ? MainAxisSize.min : MainAxisSize.max,
                  children: [
                    Container(
                      width: 7,
                      height: 7,
                      decoration: BoxDecoration(shape: BoxShape.circle, color: p.signal),
                    ),
                    const SizedBox(width: 8),
                    if (isWide)
                      ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 130),
                        child: Text(
                          c.focusLabel,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w500, color: p.ink),
                        ),
                      )
                    else
                      Expanded(
                        child: Text(
                          c.focusLabel,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w500, color: p.ink),
                        ),
                      ),
                    const SizedBox(width: 8),
                    Text(
                      formatTimerClock(c.focusDisplaySec),
                      style: OsTheme.mono(context, size: 13, weight: FontWeight.w600),
                    ),
                    const SizedBox(width: 8),
                    PrimarySilverButton(
                      label: c.focusRunning ? 'Pause' : 'Resume',
                      compact: true,
                      onPressed: c.toggleFocusPause,
                    ),
                    const SizedBox(width: 6),
                    CarvedWell(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                      onTap: () => unawaited(c.logFocusSession()),
                      child: Text('Log', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                    ),
                    const SizedBox(width: 6),
                    CarvedWell(
                      padding: const EdgeInsets.all(5),
                      onTap: () => unawaited(showFocusZenScreen(context, controller: c)),
                      child: Icon(Icons.open_in_full_rounded, size: 13, color: p.inkSecondary),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
      ],
    );

    if (isWide) {
      return Scaffold(
        body: SafeArea(
          child: Row(
            children: [
            Container(
              width: 224,
              decoration: BoxDecoration(
                color: p.sidebar,
                border: Border(right: BorderSide(color: p.border)),
                boxShadow: [
                  BoxShadow(
                    color: p.shadowColor.withValues(alpha: p.isDark ? 0.82 : 0.08),
                    blurRadius: 28,
                    offset: const Offset(6, 0),
                  ),
                ],
              ),
              padding: const EdgeInsets.fromLTRB(14, 18, 14, 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Row(
                        children: [
                          Container(
                            width: 24,
                            height: 24,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: p.tileRaisedTop,
                              borderRadius: BorderRadius.circular(6),
                              border: Border.all(color: p.borderStrong),
                            ),
                            child: Container(
                              width: 5,
                              height: 11,
                              decoration: BoxDecoration(
                                color: p.signal,
                                borderRadius: BorderRadius.circular(2),
                              ),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Text('Daily OS', style: OsTheme.display(context, size: 15)),
                        ],
                      ),
                      CarvedWell(
                        padding: const EdgeInsets.all(6),
                        onTap: _openQuickCapture,
                        child: Icon(Icons.add_rounded, size: 15, color: p.inkMuted),
                      ),
                    ],
                  ),
                  const SizedBox(height: 24),
                  for (var i = 0; i < _tabs.length; i++)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 4),
                      child: _sidebarNavItem(context, i, _tabs[i].label, _tabs[i].icon, p),
                    ),
                  const Spacer(),
                  Divider(color: p.borderSubtle, height: 1),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: CarvedWell(
                          onTap: widget.controller.toggleTheme,
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(
                                p.isDark ? Icons.light_mode_outlined : Icons.dark_mode_outlined,
                                size: 14,
                                color: p.inkMuted,
                              ),
                              const SizedBox(width: 6),
                              Text(p.isDark ? 'Light' : 'Dark', style: TextStyle(fontSize: 12, color: p.inkMuted)),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      CarvedWell(
                        padding: const EdgeInsets.all(8),
                        onTap: _openSettings,
                        child: Icon(Icons.settings_outlined, size: 15, color: p.inkMuted),
                      ),
                    ],
                  ),
                ],
              ),
            ),
              Expanded(child: body),
            ],
          ),
        ),
      );
    }

    return Scaffold(
      body: SafeArea(bottom: false, child: body),
      floatingActionButton: _tabIndex == 5
          ? null
          : FloatingActionButton.small(
              onPressed: _openQuickCapture,
              backgroundColor: p.chromeTop,
              foregroundColor: p.chromeInk,
              elevation: 6,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              child: const Icon(Icons.add_rounded, size: 22),
            ),
      bottomNavigationBar: Container(
        decoration: BoxDecoration(
          color: p.sidebar,
          border: Border(top: BorderSide(color: p.border)),
          boxShadow: [
            BoxShadow(
              color: p.shadowColor.withValues(alpha: p.isDark ? 0.85 : 0.10),
              blurRadius: 24,
              offset: const Offset(0, -8),
            ),
          ],
        ),
        child: SafeArea(
          top: false,
          minimum: const EdgeInsets.only(bottom: 6),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(8, 7, 8, 8),
            child: Row(
              children: [
                for (var i = 0; i < _tabs.length; i++)
                  Expanded(
                    child: GestureDetector(
                      onTap: () => _selectTab(i),
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 140),
                        padding: const EdgeInsets.symmetric(vertical: 7),
                        decoration: BoxDecoration(
                          color: _tabIndex == i ? p.insetActive : Colors.transparent,
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              _tabs[i].icon,
                              size: 19,
                              color: _tabIndex == i ? p.ink : p.inkMuted,
                            ),
                            const SizedBox(height: 3),
                            Text(
                              _tabs[i].label,
                              style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: _tabIndex == i ? FontWeight.w600 : FontWeight.w400,
                                color: _tabIndex == i ? p.ink : p.inkMuted,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _sidebarNavItem(
    BuildContext context,
    int index,
    String label,
    IconData icon,
    OsPalette p,
  ) {
    final active = _tabIndex == index;
    return GestureDetector(
      onTap: () => _selectTab(index),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 150),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: active ? p.insetActive : Colors.transparent,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: active ? p.border : Colors.transparent),
        ),
        child: Row(
          children: [
            AnimatedContainer(
              duration: const Duration(milliseconds: 150),
              width: 2.5,
              height: active ? 16 : 0,
              margin: const EdgeInsets.only(right: 10),
              decoration: BoxDecoration(
                color: p.signal,
                borderRadius: BorderRadius.circular(99),
              ),
            ),
            Icon(icon, size: 17, color: active ? p.ink : p.inkMuted),
            const SizedBox(width: 10),
            Text(
              label,
              style: TextStyle(
                fontSize: 13.5,
                fontWeight: active ? FontWeight.w500 : FontWeight.w400,
                color: active ? p.ink : p.inkMuted,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
