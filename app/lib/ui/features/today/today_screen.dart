import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../../data/models/daily_os_models.dart';
import '../../../data/repositories/daily_os_repository.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../shutdown/shutdown_sheet.dart';
import '../sleep/sleep_sheets.dart';
import '../weekly/weekly_reset_sheet.dart';
import 'focus_zen_screen.dart';

class TodayScreen extends StatefulWidget {
  const TodayScreen({
    super.key,
    required this.controller,
    required this.onOpenSettings,
    this.onReviewYesterday,
  });

  final AppController controller;
  final VoidCallback onOpenSettings;
  final ValueChanged<String>? onReviewYesterday;

  @override
  State<TodayScreen> createState() => _TodayScreenState();
}

class _TodayScreenState extends State<TodayScreen> {
  TodayPayload? _data;
  bool _loading = true;
  String? _error;

  static const _kBriefDismissedDateKey = 'daily_os_brief_dismissed_date';
  static const _kDismissedSignalsPrefix = 'daily_os_signals_dismissed_';

  final _weightCtrl = TextEditingController();
  final _quickTop3Ctrl = TextEditingController();
  final _quickTaskCtrl = TextEditingController();
  final _scratchpadCtrl = TextEditingController();
  final _winCtrl = TextEditingController();
  final _blockCtrl = TextEditingController();
  final _nextCtrl = TextEditingController();

  final Set<String> _collapsedGroups = {};
  bool _showRestHabits = false;
  bool _managingHabits = false;
  String? _dismissedBriefDate;
  Set<String> _dismissedSignalIds = {};
  int _activeSignalIdx = 0;
  MorningBriefData? _lazyBrief;
  bool _briefLoading = false;
  String _briefFetchedForDate = '';
  bool _reflectionOpen = false;
  String _saveState = 'Saved';
  Timer? _debounce;
  Map<String, dynamic> _pendingTextPatch = {};
  String _pendingTextDate = '';
  String _loadedDate = '';
  int _loadedRev = -1;

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_onControllerChange);
    unawaited(_loadBriefDismissed());
    unawaited(_load());
  }

  Future<void> _loadBriefDismissed() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final saved = prefs.getString(_kBriefDismissedDateKey);
      final targetDate = widget.controller.currentDate;
      final dismissedList = prefs.getStringList('$_kDismissedSignalsPrefix$targetDate') ?? const [];
      if (mounted) {
        setState(() {
          if (saved != null) _dismissedBriefDate = saved;
          _dismissedSignalIds = dismissedList.toSet();
        });
      }
    } catch (_) {
      // Non-fatal
    }
  }

  Future<void> _dismissSignal(String date, String signalId) async {
    final next = {..._dismissedSignalIds, signalId};
    setState(() {
      _dismissedSignalIds = next;
      _activeSignalIdx = 0;
    });
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setStringList('$_kDismissedSignalsPrefix$date', next.toList());
    } catch (_) {
      // Non-fatal
    }
  }

  Future<void> _fetchMorningBrief(String date, {bool refresh = false}) async {
    if (_briefLoading) return;
    if (!refresh && _briefFetchedForDate == date) return;
    _briefFetchedForDate = date;
    if (mounted) setState(() => _briefLoading = true);
    try {
      final brief = await widget.controller.repo.getMorningBrief(date: date, refresh: refresh);
      if (!mounted || widget.controller.currentDate != date) return;
      setState(() {
        _lazyBrief = brief;
        _briefLoading = false;
        if (_data != null && _data!.date == date) {
          _data = _data!.copyWith(morningBrief: brief);
        }
      });
    } catch (_) {
      if (mounted) setState(() => _briefLoading = false);
    }
  }

  Future<void> _showStuckTaskTriageSheet(TaskItem t) async {
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: Colors.transparent,
      builder: (ctx) {
        final p = OsPalette.of(ctx);
        return Padding(
          padding: EdgeInsets.fromLTRB(12, 0, 12, MediaQuery.paddingOf(ctx).bottom + 16),
          child: ObsidianCard(
            variant: ObsidianSurfaceVariant.raised,
            radius: 20,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SectionMonoLabel('Stuck Task · Rolled ${t.rolloverCount}×', color: p.inkDim),
                const SizedBox(height: 6),
                Text(t.title, style: OsTheme.display(ctx, size: 16)),
                const SizedBox(height: 4),
                Text(
                  'Shrink it into one 15-min starter, move to Backlog, or drop it.',
                  style: TextStyle(fontSize: 12.5, color: p.inkMuted),
                ),
                const SizedBox(height: 14),
                PrimarySilverButton(
                  label: 'Shrink with Coach',
                  icon: Icons.auto_awesome_rounded,
                  onPressed: () {
                    Navigator.pop(ctx);
                    widget.controller.requestCoachPrompt(
                      'My task "${t.title}" has rolled over ${t.rolloverCount} times. Help me shrink it into one concrete 15-minute starter step, or decide if I should defer or drop it.',
                    );
                  },
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: CarvedWell(
                        padding: const EdgeInsets.symmetric(vertical: 11),
                        onTap: () {
                          Navigator.pop(ctx);
                          unawaited(_optimisticTaskUpdate(t, {'scheduledDate': null, 'isTop3': false}));
                        },
                        child: Text(
                          'Move to Backlog',
                          textAlign: TextAlign.center,
                          style: OsTheme.mono(ctx, size: 11.5, color: p.inkSecondary),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: CarvedWell(
                        padding: const EdgeInsets.symmetric(vertical: 11),
                        onTap: () {
                          Navigator.pop(ctx);
                          unawaited(_optimisticTaskUpdate(t, {'status': 'dropped', 'isTop3': false}));
                        },
                        child: Text(
                          'Drop Task',
                          textAlign: TextAlign.center,
                          style: OsTheme.mono(ctx, size: 11.5, color: p.inkMuted),
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onControllerChange);
    _debounce?.cancel();
    if (_pendingTextPatch.isNotEmpty && _pendingTextDate.isNotEmpty) {
      final flushDate = _pendingTextDate;
      final flushPatch = Map<String, dynamic>.from(_pendingTextPatch);
      _pendingTextPatch = {};
      unawaited(widget.controller.repo.upsertDailyLog(flushDate, flushPatch).catchError((_) {}));
    }
    _weightCtrl.dispose();
    _quickTop3Ctrl.dispose();
    _quickTaskCtrl.dispose();
    _scratchpadCtrl.dispose();
    _winCtrl.dispose();
    _blockCtrl.dispose();
    _nextCtrl.dispose();
    super.dispose();
  }

  void _onControllerChange() {
    if (widget.controller.currentDate != _loadedDate || widget.controller.revision != _loadedRev) {
      unawaited(_load(silent: _data != null));
    }
  }

  Future<void> _load({bool silent = false}) async {
    final targetDate = widget.controller.currentDate;
    final targetRev = widget.controller.revision;

    // Instantly paint cached Today payload (memory or disk) before hitting network
    final cached = await widget.controller.repo.getCachedToday(targetDate);
    if (!mounted) return;
    if (cached != null && (_data == null || _loadedDate != targetDate)) {
      final dateChanged = _loadedDate != targetDate;
      _loadedDate = targetDate;
      setState(() {
        _data = cached;
        _loading = false;
        _error = null;
      });
      if (dateChanged) _syncControllers(cached);
    } else if (!silent && _data == null) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }

    try {
      final res = await widget.controller.repo.getToday(targetDate);
      if (!mounted) return;
      final dateChanged = _loadedDate != targetDate;
      _loadedDate = targetDate;
      _loadedRev = targetRev;
      setState(() {
        _data = res;
        _loading = false;
        _error = null;
      });
      widget.controller.sleep.syncFromServerToday(res);
      widget.controller.syncTodayNudgeContext(res);
      if (res.dailyLog.shutdownDone) {
        unawaited(widget.controller.signals.markShutdownSealed(res.date));
      }
      if (res.top3.any((t) => t.isDone) || res.todayFocusMins >= 25) {
        unawaited(widget.controller.signals.markTodayProgressActive(res.date));
      }
      if (res.morningBrief != null) {
        _lazyBrief = res.morningBrief;
        _briefFetchedForDate = res.date;
      } else {
        unawaited(_fetchMorningBrief(res.date));
      }
      if (dateChanged || (!silent && cached == null)) {
        _syncControllers(res);
      }
      if (dateChanged) {
        _activeSignalIdx = 0;
        unawaited(_loadBriefDismissed());
      }
      unawaited(_maybeSyncNativeScreenTime(res));
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        if (_data == null) _error = e.toString();
      });
    }
  }

  Future<void> _maybeSyncNativeScreenTime(TodayPayload d) async {
    final synced = await widget.controller.syncNativeScreenTime(
      date: d.date,
      currentLoggedMins: d.dailyLog.phoneMinsManual,
      dayResetHour: d.settings.dayResetHour,
    );
    if (!mounted || synced == null || synced == d.dailyLog.phoneMinsManual) return;
    final cur = _data;
    if (cur == null || cur.date != d.date) return;
    final updated = cur.copyWith(dailyLog: cur.dailyLog.copyWith(phoneMinsManual: synced));
    setState(() => _data = updated);
    widget.controller.repo.putMemoryToday(updated);
  }

  void _syncControllers(TodayPayload d) {
    _weightCtrl.text = d.dailyLog.bodyweightKg?.toString() ?? '';
    _scratchpadCtrl.text = d.dailyLog.scratchpadMd;
    _winCtrl.text = d.dailyLog.reflectionWin;
    _blockCtrl.text = d.dailyLog.reflectionBlocker;
    _nextCtrl.text = d.dailyLog.reflectionNext;
    final hasReflection = d.dailyLog.reflectionWin.trim().isNotEmpty ||
        d.dailyLog.reflectionBlocker.trim().isNotEmpty ||
        d.dailyLog.reflectionNext.trim().isNotEmpty;
    final period = DailyOsDate.dayPeriod(DateTime.now(), dayResetHour: d.settings.dayResetHour);
    _reflectionOpen = period == 'evening' || hasReflection;
  }

  Future<void> _patchDailyLog(Map<String, dynamic> patch) async {
    final prev = _data;
    if (prev != null) {
      final cur = prev.dailyLog;
      final nextLog = cur.copyWith(
        sleepStart: patch.containsKey('sleepStart') ? patch['sleepStart'] as String? : null,
        clearSleepStart: patch.containsKey('sleepStart') && patch['sleepStart'] == null,
        sleepEnd: patch.containsKey('sleepEnd') ? patch['sleepEnd'] as String? : null,
        clearSleepEnd: patch.containsKey('sleepEnd') && patch['sleepEnd'] == null,
        sleepQuality: patch.containsKey('sleepQuality') ? patch['sleepQuality'] as int? : null,
        clearSleepQuality: patch.containsKey('sleepQuality') && patch['sleepQuality'] == null,
        phoneMinsManual: patch.containsKey('phoneMinsManual') ? patch['phoneMinsManual'] as int? : null,
        clearPhoneMins: patch.containsKey('phoneMinsManual') && patch['phoneMinsManual'] == null,
        energyScore: patch.containsKey('energyScore') ? patch['energyScore'] as int? : null,
        clearEnergyScore: patch.containsKey('energyScore') && patch['energyScore'] == null,
        waterMl: patch.containsKey('waterMl') ? patch['waterMl'] as int? : null,
        clearWaterMl: patch.containsKey('waterMl') && patch['waterMl'] == null,
        bodyweightKg: patch.containsKey('bodyweightKg')
            ? (patch['bodyweightKg'] as num?)?.toDouble()
            : null,
        clearBodyweight: patch.containsKey('bodyweightKg') && patch['bodyweightKg'] == null,
      );
      final updated = prev.copyWith(
        dailyLog: nextLog,
        latestBodyweightKg: nextLog.bodyweightKg ?? prev.latestBodyweightKg,
      );
      setState(() => _data = updated);
      widget.controller.repo.putMemoryToday(updated);
    }

    try {
      await widget.controller.repo.upsertDailyLog(widget.controller.currentDate, patch);
    } catch (_) {
      if (mounted && prev != null) {
        setState(() => _data = prev);
        widget.controller.repo.putMemoryToday(prev);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text("Couldn't save — check connection"),
            duration: Duration(seconds: 2),
          ),
        );
      }
    }
  }

  void _scheduleTextSave(Map<String, dynamic> patch) {
    final targetDate = widget.controller.currentDate;
    if (_pendingTextDate.isNotEmpty && _pendingTextDate != targetDate && _pendingTextPatch.isNotEmpty) {
      final prevDate = _pendingTextDate;
      final prevPatch = Map<String, dynamic>.from(_pendingTextPatch);
      _pendingTextPatch = {};
      unawaited(widget.controller.repo.upsertDailyLog(prevDate, prevPatch).catchError((_) {}));
    }
    _pendingTextDate = targetDate;
    _pendingTextPatch.addAll(patch);
    setState(() => _saveState = 'Saving...');
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 500), () async {
      final saveDate = _pendingTextDate;
      final merged = Map<String, dynamic>.from(_pendingTextPatch);
      _pendingTextPatch = {};
      if (merged.isEmpty || saveDate.isEmpty) return;
      try {
        await widget.controller.repo.upsertDailyLog(saveDate, merged);
        if (mounted) setState(() => _saveState = 'Saved');
      } catch (_) {
        if (mounted) setState(() => _saveState = 'Save failed');
      }
    });
  }

  Future<void> _nudgeSleep(int deltaMins) async {
    final log = _data?.dailyLog;
    if (log == null) return;
    final date = widget.controller.currentDate;
    if (log.sleepStart == null || log.sleepEnd == null) {
      final prev = DailyOsDate.addDays(date, -1);
      final start = DateTime.parse('${prev}T23:30:00Z');
      final end = start.add(Duration(minutes: (450 + deltaMins).clamp(60, 900)));
      await _patchDailyLog({
        'sleepStart': start.toIso8601String(),
        'sleepEnd': end.toIso8601String(),
        'sleepQuality': log.sleepQuality ?? 4,
      });
      return;
    }
    final start = DateTime.parse(log.sleepStart!);
    final end = DateTime.parse(log.sleepEnd!).add(Duration(minutes: deltaMins));
    if (end.difference(start).inMinutes < 30) return;
    await _patchDailyLog({'sleepEnd': end.toIso8601String()});
  }

  Future<void> _openManualSleepEditor() async {
    final log = _data?.dailyLog;
    if (log == null) return;
    await showManualSleepEditorSheet(
      context,
      date: widget.controller.currentDate,
      dailyLog: log,
      onSave: _patchDailyLog,
    );
  }

  Future<void> _tapHabit(HabitWithLog h) async {
    final date = widget.controller.currentDate;
    final wasDone = h.log?.completed ?? false;
    final bool nextCompleted;
    final double nextValue;
    if (h.type == 'binary') {
      nextCompleted = !wasDone;
      nextValue = nextCompleted ? h.targetValue : 0;
    } else {
      final step = h.targetValue >= 30 ? 15.0 : 1.0;
      final cur = h.log?.value ?? 0;
      nextValue = cur >= h.targetValue ? 0.0 : (cur + step).clamp(0.0, h.targetValue * 2);
      nextCompleted = nextValue >= h.targetValue;
    }
    if (nextCompleted && !wasDone) {
      HapticFeedback.lightImpact();
    } else {
      HapticFeedback.selectionClick();
    }

    final prev = _data;
    if (prev != null) {
      final updatedHabits = prev.habits.map((item) {
        if (item.id != h.id) return item;
        final nextStreak = nextCompleted && !wasDone
            ? item.streak + 1
            : (!nextCompleted && wasDone ? (item.streak - 1).clamp(0, 9999) : item.streak);
        return item.copyWith(
          streak: nextStreak,
          log: HabitLogEntry(
            id: item.log?.id ?? 'optimistic-${h.id}',
            value: nextValue,
            completed: nextCompleted,
            targetSnapshot: item.targetValue,
          ),
        );
      }).toList();
      final updated = prev.copyWith(habits: updatedHabits);
      setState(() => _data = updated);
      widget.controller.repo.putMemoryToday(updated);
    }

    try {
      await widget.controller.repo.logHabit(h.id, {
        'date': date,
        'completed': nextCompleted,
        'value': nextValue,
      });
    } catch (_) {
      if (mounted && prev != null) {
        setState(() => _data = prev);
        widget.controller.repo.putMemoryToday(prev);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text("Couldn't log habit — check connection"),
            duration: Duration(seconds: 2),
          ),
        );
      }
    }
  }

  Future<void> _optimisticTaskUpdate(TaskItem task, Map<String, dynamic> patch) async {
    if (patch['status'] == 'done' && task.isTop3) {
      HapticFeedback.mediumImpact();
      unawaited(widget.controller.signals.markTodayProgressActive(widget.controller.currentDate));
    } else if (patch['status'] == 'done') {
      HapticFeedback.lightImpact();
    } else {
      HapticFeedback.selectionClick();
    }
    final prev = _data;
    if (prev != null) {
      TaskItem apply(TaskItem t) {
        if (t.id != task.id) return t;
        return t.copyWith(
          status: patch['status'] as String?,
          isTop3: patch['isTop3'] as bool?,
        );
      }

      var nextTop3 = prev.top3.map(apply).toList();
      var nextToday = prev.todayTasks.map(apply).toList();

      if (patch['isTop3'] == true && prev.top3.length < 3) {
        final idx = nextToday.indexWhere((t) => t.id == task.id);
        if (idx != -1) {
          final moved = nextToday.removeAt(idx).copyWith(isTop3: true);
          nextTop3.add(moved);
        }
      } else if (patch['isTop3'] == false) {
        final idx = nextTop3.indexWhere((t) => t.id == task.id);
        if (idx != -1) {
          final moved = nextTop3.removeAt(idx).copyWith(isTop3: false);
          nextToday.insert(0, moved);
        }
      }

      final updated = prev.copyWith(top3: nextTop3, todayTasks: nextToday);
      setState(() => _data = updated);
      widget.controller.repo.putMemoryToday(updated);
    }

    try {
      await widget.controller.repo.updateTask(task.id, patch);
    } catch (e) {
      if (mounted && prev != null) {
        setState(() => _data = prev);
        widget.controller.repo.putMemoryToday(prev);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
      }
    }
  }

  Future<void> _deleteHabit(HabitWithLog h) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Remove Habit', style: OsTheme.display(ctx, size: 16)),
        content: Text(
          'Remove "${h.name}" from Habit Stacks? Past completion history and heatmaps stay intact.',
          style: TextStyle(fontSize: 13, color: OsPalette.of(ctx).inkSecondary),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          PrimarySilverButton(
            label: 'Remove',
            compact: true,
            onPressed: () => Navigator.pop(ctx, true),
          ),
        ],
      ),
    );
    if (confirmed != true) return;

    final prev = _data;
    if (prev != null) {
      final updated = prev.copyWith(
        habits: prev.habits.where((item) => item.id != h.id).toList(),
      );
      setState(() => _data = updated);
      widget.controller.repo.putMemoryToday(updated);
    }

    try {
      await widget.controller.repo.deleteHabit(h.id);
      widget.controller.bumpRevision();
    } catch (e) {
      if (mounted && prev != null) {
        setState(() => _data = prev);
        widget.controller.repo.putMemoryToday(prev);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to remove habit: $e')),
        );
      }
    }
  }

  Future<void> _showAddHabitDialog() async {
    final existingGroups = <String>[
      for (final h in (_data?.habits ?? const <HabitWithLog>[]))
        if (h.groupName.trim().isNotEmpty) h.groupName.trim(),
      'Supplements',
      'Morning',
      'Core',
      'Daily',
    ];
    final quickGroups = <String>[];
    for (final g in existingGroups) {
      if (!quickGroups.any((x) => x.toLowerCase() == g.toLowerCase())) {
        quickGroups.add(g);
      }
    }

    final nameCtrl = TextEditingController();
    final groupCtrl = TextEditingController(text: 'Supplements');
    final targetCtrl = TextEditingController(text: '1');
    final unitCtrl = TextEditingController();
    var type = 'binary';

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModal) {
          final p = OsPalette.of(ctx);
          return AlertDialog(
            title: Text('New Habit / Supplement', style: OsTheme.display(ctx, size: 16)),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  CarvedWell(
                    child: TextField(
                      controller: nameCtrl,
                      autofocus: true,
                      decoration: const InputDecoration(
                        border: InputBorder.none,
                        isDense: true,
                        hintText: 'Name (e.g., Omega-3 2g, Cold shower)',
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final g in quickGroups)
                        CarvedWell(
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                          radius: 8,
                          borderColor: groupCtrl.text.trim().toLowerCase() == g.toLowerCase()
                              ? p.borderStrong
                              : null,
                          onTap: () => setModal(() => groupCtrl.text = g),
                          child: Text(
                            g,
                            style: OsTheme.mono(
                              ctx,
                              size: 11,
                              color: groupCtrl.text.trim().toLowerCase() == g.toLowerCase()
                                  ? p.ink
                                  : p.inkMuted,
                            ),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  CarvedWell(
                    child: TextField(
                      controller: groupCtrl,
                      onChanged: (_) => setModal(() {}),
                      decoration: const InputDecoration(
                        border: InputBorder.none,
                        isDense: true,
                        hintText: 'Or type custom group',
                      ),
                    ),
                  ),
                  const SizedBox(height: 8),
                  DropdownButtonFormField<String>(
                    initialValue: type,
                    decoration: const InputDecoration(border: InputBorder.none, isDense: true),
                    items: const [
                      DropdownMenuItem(value: 'binary', child: Text('1-Tap Check')),
                      DropdownMenuItem(value: 'numeric', child: Text('Numeric Counter')),
                    ],
                    onChanged: (v) => setModal(() => type = v ?? 'binary'),
                  ),
                  if (type == 'numeric') ...[
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: CarvedWell(
                            child: TextField(
                              controller: targetCtrl,
                              keyboardType: TextInputType.number,
                              decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: 'Target'),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: CarvedWell(
                            child: TextField(
                              controller: unitCtrl,
                              decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: 'Unit (m, L, caps)'),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
              PrimarySilverButton(label: 'Save', compact: true, onPressed: () => Navigator.pop(ctx, true)),
            ],
          );
        },
      ),
    );

    final name = nameCtrl.text.trim();
    final group = groupCtrl.text.trim();
    final targetVal = (double.tryParse(targetCtrl.text.trim()) ?? 1).clamp(1, 9999);
    final unit = unitCtrl.text.trim();
    nameCtrl.dispose();
    groupCtrl.dispose();
    targetCtrl.dispose();
    unitCtrl.dispose();

    if (ok == true && name.isNotEmpty) {
      await widget.controller.repo.createHabit({
        'name': name,
        'groupName': group.isEmpty ? 'Daily' : group,
        'type': type,
        'targetValue': targetVal,
        'unit': unit,
        'scheduleDays': [1, 2, 3, 4, 5, 6, 7],
        'autoSource': 'manual',
      });
      await _load(silent: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final date = widget.controller.currentDate;

    if (_loading && _data == null) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 1.8));
    }

    if (_error != null && _data == null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: ObsidianCard(
            variant: ObsidianSurfaceVariant.raised,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text('Unable to reach Daily OS API', style: OsTheme.display(context, size: 16)),
                const SizedBox(height: 8),
                Text(
                  '${widget.controller.repo.client.baseUrl}\n$_error',
                  textAlign: TextAlign.center,
                  style: OsTheme.mono(context, size: 11, color: p.inkMuted),
                ),
                const SizedBox(height: 16),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    CarvedWell(
                      onTap: widget.onOpenSettings,
                      child: Text('Server URL', style: TextStyle(fontSize: 12.5, color: p.inkSecondary)),
                    ),
                    const SizedBox(width: 10),
                    PrimarySilverButton(label: 'Retry', compact: true, onPressed: _load),
                  ],
                ),
              ],
            ),
          ),
        ),
      );
    }

    final data = _data;
    if (data == null) {
      return Center(
        child: PrimarySilverButton(label: 'Retry', compact: true, onPressed: _load),
      );
    }
    final isToday = true;
    final dayPeriod = DailyOsDate.dayPeriod(DateTime.now(), dayResetHour: data.settings.dayResetHour);
    final remMins = DailyOsDate.remainingDayMinutes(DateTime.now(), dayResetHour: data.settings.dayResetHour);
    final remHrs = (remMins / 60).ceil().clamp(1, 24);

    final top3Done = data.top3.where((t) => t.isDone).length;
    final scheduledHabits = data.habits.where((h) => h.isScheduledToday).toList();
    final habitsDone = scheduledHabits.where((h) => h.log?.completed ?? false).length;
    final sleepMins = DailyOsDate.sleepMinutes(data.dailyLog.sleepStart, data.dailyLog.sleepEnd);
    final dailyScoreInt = DailyOsDate.computeDailyScore(
      top3Done: top3Done,
      top3Total: data.top3.length,
      habitsDone: habitsDone,
      habitsTotal: scheduledHabits.length,
      sleepLogged: sleepMins != null && sleepMins > 0,
      waterMl: data.dailyLog.waterMl ?? 0,
      waterTargetMl: data.settings.waterTargetMl,
      shutdownDone: data.dailyLog.shutdownDone,
    );
    final dailyTier = DailyOsDate.computeDayTier(
      score: dailyScoreInt,
      top3Done: top3Done,
      habitsDone: habitsDone,
      habitsTotal: scheduledHabits.length,
      shutdownDone: data.dailyLog.shutdownDone,
      focusMins: data.todayFocusMins,
    );
    final dailyPct = dailyScoreInt / 100.0;
    final highlightShutdown = !data.dailyLog.shutdownDone &&
        (dayPeriod == 'evening' || (data.top3.isNotEmpty && top3Done == data.top3.length));
    final streak = data.momentum?.activeStreak ?? 0;
    final momentum14d = data.momentum?.momentum14dPct ?? 0;

    return RefreshIndicator(
      color: p.signal,
      backgroundColor: p.tileRaisedBottom,
      onRefresh: () => _load(silent: true),
      child: CustomScrollView(
        slivers: [
          // Sticky Top Header (Locked strictly to Today — zero date steppers)
          SliverAppBar(
            pinned: true,
            toolbarHeight: 62,
            backgroundColor: p.canvas.withValues(alpha: 0.92),
            titleSpacing: 16,
            title: Row(
              children: [
                Flexible(
                  child: Text(
                    DailyOsDate.readable(date),
                    overflow: TextOverflow.ellipsis,
                    style: OsTheme.display(context, size: 17.5),
                  ),
                ),
                if (streak > 0 || momentum14d > 0) ...[
                  const SizedBox(width: 8),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.local_fire_department_rounded,
                          size: 12,
                          color: streak > 0 ? p.signal : p.inkDim,
                        ),
                        const SizedBox(width: 3),
                        Text(
                          '${streak}d · $momentum14d%',
                          style: OsTheme.mono(context, size: 10.5, color: p.inkSecondary),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
            actions: [
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: Center(
                  child: data.dailyLog.shutdownDone
                      ? CarvedWell(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                          onTap: () => showShutdownSheet(context, controller: widget.controller, todayData: data),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(Icons.check_rounded, size: 14, color: p.ink),
                              const SizedBox(width: 4),
                              Text('Sealed', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                            ],
                          ),
                        )
                      : highlightShutdown
                          ? PrimarySilverButton(
                              label: 'Shutdown',
                              compact: true,
                              onPressed: () =>
                                  showShutdownSheet(context, controller: widget.controller, todayData: data),
                            )
                          : CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                              onTap: () =>
                                  showShutdownSheet(context, controller: widget.controller, todayData: data),
                              child: Text(
                                'Shutdown',
                                style: OsTheme.mono(context, size: 11, color: p.inkSecondary),
                              ),
                            ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.only(right: 14),
                child: Center(
                  child: CarvedWell(
                    padding: const EdgeInsets.all(7),
                    onTap: widget.onOpenSettings,
                    child: Icon(Icons.tune_rounded, size: 16, color: p.inkMuted),
                  ),
                ),
              ),
            ],
            bottom: PreferredSize(
              preferredSize: const Size.fromHeight(3),
              child: MonochromeProgressBar(value: dailyPct, height: 2.5),
            ),
          ),

          SliverPadding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 110),
            sliver: SliverList.list(
              children: [
                // Morning Brief / Recovery / Yesterday Grace Strip
                _buildMorningBrief(context, data, dayPeriod, dailyTier, p),

                // Upcoming Deadlines Strip + Daily Signal % Pill
                Row(
                  children: [
                    CarvedWell(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          SizedBox(
                            width: 52,
                            child: MonochromeProgressBar(value: dailyPct, height: 4),
                          ),
                          const SizedBox(width: 8),
                          Text(
                            dayPeriod == 'evening' && !data.dailyLog.shutdownDone
                                ? '${(dailyPct * 100).round()}% · ${remHrs}h left'
                                : '${(dailyPct * 100).round()}%',
                            style: OsTheme.mono(context, size: 11, color: p.inkSecondary),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: data.deadlines.take(3).map((d) {
                            final urgent = d.daysLeft <= 4;
                            final tag = d.daysLeft < 0
                                ? '${d.daysLeft.abs()}d late'
                                : d.daysLeft == 0
                                    ? 'due today'
                                    : '${d.daysLeft}d';
                            return Padding(
                              padding: const EdgeInsets.only(right: 6),
                              child: CarvedWell(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                                borderColor: urgent ? p.borderStrong : null,
                                child: Text(
                                  '${d.title.length > 18 ? '${d.title.substring(0, 18)}…' : d.title} · $tag',
                                  style: OsTheme.mono(
                                    context,
                                    size: 11,
                                    color: urgent ? p.ink : p.inkMuted,
                                  ),
                                ),
                              ),
                            );
                          }).toList(),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),

                // 1. Vitals Strip
                _buildVitals(context, data, p, isToday: isToday),
                const SizedBox(height: 14),

                // 2. Daily Top 3 Hero Card + Embedded Focus Timer
                _buildTop3Card(context, data, p),
                const SizedBox(height: 14),

                // 3. Habit Stacks
                _buildHabitStacks(context, data, p),
                const SizedBox(height: 14),

                // 4. Today's Tasks
                _buildTodayTasks(context, data, p),
                const SizedBox(height: 14),

                // 5. Quiet Scratchpad & Micro-Reflection
                _buildScratchpad(context, p),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildVitals(BuildContext context, TodayPayload data, OsPalette p, {required bool isToday}) {
    final log = data.dailyLog;
    final sleepMins = DailyOsDate.sleepMinutes(log.sleepStart, log.sleepEnd);
    final waterMl = log.waterMl ?? 0;
    final waterTarget = data.settings.waterTargetMl > 0 ? data.settings.waterTargetMl : 2500;
    final waterPct = (waterMl / waterTarget).clamp(0.0, 1.0);

    Future<void> openWaterModal() async {
      final ctrl = TextEditingController();
      var mode = 'add'; // add | set
      try {
        await showGeneralDialog<void>(
          context: context,
          barrierDismissible: true,
          barrierLabel: 'Close water modal',
          barrierColor: const Color(0xD6030509),
          transitionDuration: const Duration(milliseconds: 220),
          transitionBuilder: (ctx, anim, _, child) {
            final curved = CurvedAnimation(parent: anim, curve: Curves.easeOutCubic);
            return FadeTransition(
              opacity: curved,
              child: ScaleTransition(
                scale: Tween<double>(begin: 0.94, end: 1.0).animate(curved),
                child: child,
              ),
            );
          },
          pageBuilder: (dialogCtx, _, _) {
            return StatefulBuilder(
              builder: (dialogCtx, setModal) {
                final dp = OsPalette.of(dialogCtx);
                final blue = dp.isDark
                    ? HydrationRingGauge.waterBlue
                    : HydrationRingGauge.waterBlueLightMode;
                final parsed = int.tryParse(ctrl.text.trim());
                final isValid = parsed != null && (mode == 'add' ? parsed > 0 : parsed >= 0);
                final projectedMl = isValid
                    ? (mode == 'add'
                        ? (waterMl + parsed).clamp(0, 20000)
                        : parsed.clamp(0, 20000))
                    : waterMl;
                final previewPct = (projectedMl / waterTarget).clamp(0.0, 1.0);
                final remainingMl = (waterTarget - projectedMl).clamp(0, 20000);

                void submit() {
                  if (!isValid) return;
                  HapticFeedback.mediumImpact();
                  if (mode == 'add' && parsed >= 50 && parsed <= 1500) {
                    unawaited(widget.controller.setQuickWaterCupMl(parsed));
                  }
                  unawaited(_patchDailyLog({'waterMl': projectedMl}));
                  Navigator.of(dialogCtx).pop();
                }

                return Center(
                  child: Padding(
                    padding: EdgeInsets.only(
                      left: 20,
                      right: 20,
                      bottom: MediaQuery.of(dialogCtx).viewInsets.bottom,
                    ),
                    child: Material(
                      color: Colors.transparent,
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 360),
                        child: Container(
                          padding: const EdgeInsets.all(22),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(24),
                            gradient: LinearGradient(
                              begin: Alignment.topCenter,
                              end: Alignment.bottomCenter,
                              colors: dp.isDark
                                  ? const [Color(0xFF171B24), Color(0xFF0E1015)]
                                  : [dp.tileRaisedTop, dp.tileRaisedBottom],
                            ),
                            border: Border.all(
                              color: HydrationRingGauge.waterBlueLight.withValues(alpha: dp.isDark ? 0.18 : 0.35),
                            ),
                            boxShadow: [
                              BoxShadow(
                                color: Colors.black.withValues(alpha: dp.isDark ? 0.85 : 0.22),
                                blurRadius: 42,
                                spreadRadius: -8,
                                offset: const Offset(0, 18),
                              ),
                            ],
                          ),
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
                                      SectionMonoLabel(
                                        'Hydration · ${(previewPct * 100).round()}%',
                                        color: blue,
                                      ),
                                      const SizedBox(height: 3),
                                      Text('Log Water', style: OsTheme.display(dialogCtx, size: 19)),
                                    ],
                                  ),
                                  CarvedWell(
                                    padding: const EdgeInsets.all(7),
                                    radius: 999,
                                    onTap: () => Navigator.of(dialogCtx).pop(),
                                    child: Icon(Icons.close_rounded, size: 16, color: dp.inkMuted),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 20),

                              // Centerpiece Precision Vessel Dial
                              Center(
                                child: HydrationRingGauge(
                                  progress: waterPct,
                                  previewProgress: previewPct,
                                  size: 132,
                                  tickCount: 24,
                                ),
                              ),
                              const SizedBox(height: 14),

                              // Live Projected Volume Readout
                              Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                crossAxisAlignment: CrossAxisAlignment.baseline,
                                textBaseline: TextBaseline.alphabetic,
                                children: [
                                  Text(
                                    DailyOsDate.formatWater(projectedMl),
                                    style: OsTheme.mono(dialogCtx, size: 28, weight: FontWeight.w600),
                                  ),
                                  if (isValid && projectedMl != waterMl) ...[
                                    const SizedBox(width: 8),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                      decoration: BoxDecoration(
                                        color: blue.withValues(alpha: 0.14),
                                        borderRadius: BorderRadius.circular(999),
                                        border: Border.all(color: blue.withValues(alpha: 0.3)),
                                      ),
                                      child: Text(
                                        mode == 'add'
                                            ? '+$parsed ml'
                                            : 'was ${DailyOsDate.formatWater(waterMl)}',
                                        style: OsTheme.mono(
                                          dialogCtx,
                                          size: 11,
                                          color: HydrationRingGauge.waterBlueLight,
                                        ),
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                              const SizedBox(height: 4),
                              Text(
                                remainingMl > 0
                                    ? '${DailyOsDate.formatWater(remainingMl)} left to ${DailyOsDate.formatWater(waterTarget)} goal'
                                    : 'Daily ${DailyOsDate.formatWater(waterTarget)} goal reached ✓',
                                textAlign: TextAlign.center,
                                style: OsTheme.mono(dialogCtx, size: 11, color: dp.inkMuted),
                              ),
                              const SizedBox(height: 20),

                              // Segmented Mode Switch
                              CarvedWell(
                                padding: const EdgeInsets.all(3),
                                radius: 12,
                                child: Row(
                                  children: [
                                    for (final opt in const [('add', 'Add intake'), ('set', 'Set total')])
                                      Expanded(
                                        child: GestureDetector(
                                          onTap: () => setModal(() => mode = opt.$1),
                                          child: AnimatedContainer(
                                            duration: const Duration(milliseconds: 140),
                                            padding: const EdgeInsets.symmetric(vertical: 7),
                                            alignment: Alignment.center,
                                            decoration: BoxDecoration(
                                              color: mode == opt.$1
                                                  ? blue.withValues(alpha: 0.15)
                                                  : Colors.transparent,
                                              borderRadius: BorderRadius.circular(9),
                                              border: Border.all(
                                                color: mode == opt.$1
                                                    ? blue.withValues(alpha: 0.34)
                                                    : Colors.transparent,
                                              ),
                                            ),
                                            child: Text(
                                              opt.$2,
                                              style: OsTheme.mono(
                                                dialogCtx,
                                                size: 11.5,
                                                color: mode == opt.$1
                                                    ? HydrationRingGauge.waterBlueLight
                                                    : dp.inkMuted,
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 14),

                              // Sculpted Oversized Custom Input Well
                              CarvedWell(
                                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                                radius: 16,
                                borderColor: isValid ? blue.withValues(alpha: 0.45) : dp.border,
                                child: Row(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  crossAxisAlignment: CrossAxisAlignment.baseline,
                                  textBaseline: TextBaseline.alphabetic,
                                  children: [
                                    SizedBox(
                                      width: 112,
                                      child: TextField(
                                        controller: ctrl,
                                        autofocus: true,
                                        textAlign: TextAlign.center,
                                        keyboardType: TextInputType.number,
                                        style: OsTheme.mono(dialogCtx, size: 30, weight: FontWeight.w600),
                                        decoration: InputDecoration(
                                          isDense: true,
                                          border: InputBorder.none,
                                          hintText: mode == 'add' ? '300' : '$waterMl',
                                          hintStyle: OsTheme.mono(dialogCtx, size: 30, color: dp.inkDim),
                                        ),
                                        onChanged: (_) => setModal(() {}),
                                        onSubmitted: (_) => submit(),
                                      ),
                                    ),
                                    Text('ML', style: OsTheme.mono(dialogCtx, size: 12, color: dp.inkDim)),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 16),

                              // Single Focal Brushed Hydro-Blue CTA
                              Opacity(
                                opacity: isValid ? 1.0 : 0.38,
                                child: GestureDetector(
                                  onTap: isValid ? submit : null,
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(vertical: 13),
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                      borderRadius: BorderRadius.circular(13),
                                      gradient: const LinearGradient(
                                        begin: Alignment.topCenter,
                                        end: Alignment.bottomCenter,
                                        colors: [
                                          HydrationRingGauge.waterBlueLight,
                                          HydrationRingGauge.waterBlue,
                                          HydrationRingGauge.waterBlueDeep,
                                        ],
                                      ),
                                      boxShadow: isValid
                                          ? [
                                              BoxShadow(
                                                color: HydrationRingGauge.waterBlue.withValues(alpha: 0.45),
                                                blurRadius: 18,
                                                spreadRadius: -4,
                                                offset: const Offset(0, 8),
                                              ),
                                            ]
                                          : null,
                                    ),
                                    child: Text(
                                      !isValid
                                          ? 'Enter amount in ml'
                                          : mode == 'add'
                                              ? 'Log +$parsed ml'
                                              : 'Set total to ${DailyOsDate.formatWater(projectedMl)}',
                                      style: TextStyle(
                                        fontSize: 13.5,
                                        fontWeight: FontWeight.w600,
                                        color: const Color(0xFF04131E),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                );
              },
            );
          },
        );
      } finally {
        ctrl.dispose();
      }
    }

    return Column(
      children: [
        // Sleep Monolith (reacts live to SleepSessionController without rebuilding whole screen)
        ListenableBuilder(
          listenable: widget.controller.sleep,
          builder: (context, _) {
            final activeSleep = widget.controller.sleep.active;
            if (activeSleep != null && (isToday || activeSleep.targetDate == data.date)) {
              final bedLocal = DailyOsDate.parseWallClockUtcToLocal(activeSleep.sleepStartIso);
              final bedClock = DailyOsDate.formatClockUtc(activeSleep.sleepStartIso);
              final elapsedMins = bedLocal != null
                  ? DateTime.now().difference(bedLocal).inMinutes
                  : 0;
              final elapsedLabel = elapsedMins >= 1
                  ? DailyOsDate.formatHm(elapsedMins)
                  : (elapsedMins < 0
                      ? 'Starts in ${elapsedMins.abs()}m'
                      : 'Just started');

              return ObsidianCard(
                variant: ObsidianSurfaceVariant.raised,
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            Icon(Icons.bedtime_rounded, size: 14, color: p.signal),
                            const SizedBox(width: 6),
                            SectionMonoLabel('Sleeping · Since $bedClock', color: p.inkSecondary),
                          ],
                        ),
                        Row(
                          children: [
                            CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                              onTap: () => showGoingToSleepSheet(
                                context,
                                controller: widget.controller,
                                initialBedtime: bedLocal,
                                isEditing: true,
                              ),
                              child: Text('Edit', style: OsTheme.mono(context, size: 10.5, color: p.inkMuted)),
                            ),
                            const SizedBox(width: 6),
                            CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                              onTap: () => unawaited(widget.controller.sleep.cancelSleep()),
                              child: Text('Cancel', style: OsTheme.mono(context, size: 10.5, color: p.inkDim)),
                            ),
                          ],
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              elapsedLabel,
                              style: OsTheme.mono(context, size: 22, weight: FontWeight.w600),
                            ),
                            const SizedBox(height: 3),
                            Text(
                              activeSleep.detectedWakeAt != null
                                  ? 'Phone pickup · ${DailyOsDate.formatLocalClock(activeSleep.detectedWakeAt!)}'
                                  : 'Logs for ${DailyOsDate.readable(activeSleep.targetDate)}',
                              style: OsTheme.mono(context, size: 10.5, color: p.inkMuted),
                            ),
                          ],
                        ),
                        PrimarySilverButton(
                          label: "I'm Awake",
                          icon: Icons.wb_sunny_outlined,
                          compact: true,
                          onPressed: () => showWakeCheckinSheet(
                            context,
                            controller: widget.controller,
                            session: activeSleep,
                          ),
                        ),
                      ],
                    ),
                    if (sleepMins != null && activeSleep.targetDate != data.date) ...[
                      const SizedBox(height: 10),
                      Divider(color: p.borderSubtle, height: 1),
                      const SizedBox(height: 8),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            'Last night: ${DailyOsDate.formatHm(sleepMins)} (${DailyOsDate.formatClockUtc(log.sleepStart)} → ${DailyOsDate.formatClockUtc(log.sleepEnd)})',
                            style: OsTheme.mono(context, size: 10.5, color: p.inkDim),
                          ),
                          Text(
                            '★ ${log.sleepQuality ?? '–'}/5',
                            style: OsTheme.mono(context, size: 10.5, color: p.inkMuted),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              );
            }

            return ObsidianCard(
              padding: const EdgeInsets.all(14),
              child: Column(
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Row(
                        children: [
                          const SectionMonoLabel('Sleep'),
                          const SizedBox(width: 8),
                          CarvedWell(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            onTap: _openManualSleepEditor,
                            child: Text(
                              sleepMins != null
                                  ? '${DailyOsDate.formatClockUtc(log.sleepStart)} → ${DailyOsDate.formatClockUtc(log.sleepEnd)}'
                                  : 'Edit times',
                              style: OsTheme.mono(context, size: 11, color: p.inkSecondary),
                            ),
                          ),
                        ],
                      ),
                      CarvedWell(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        onTap: () {
                          final next =
                              (log.sleepQuality == null || log.sleepQuality! >= 5) ? 1 : log.sleepQuality! + 1;
                          unawaited(_patchDailyLog({'sleepQuality': next}));
                        },
                        child: Text(
                          '★ ${log.sleepQuality ?? '–'}/5',
                          style: OsTheme.mono(context, size: 11, color: p.inkSecondary),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      GestureDetector(
                        onTap: _openManualSleepEditor,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              DailyOsDate.formatHm(sleepMins),
                              style: OsTheme.mono(context, size: 24, weight: FontWeight.w600),
                            ),
                            if (data.sleepTrend != null &&
                                ((data.sleepTrend!.avg3dHours != null && data.sleepTrend!.avg3dHours! < 6.0) ||
                                    (data.sleepTrend!.bedtimeDriftMins != null &&
                                        data.sleepTrend!.bedtimeDriftMins! >= 60)))
                              Text(
                                (data.sleepTrend!.avg3dHours != null && data.sleepTrend!.avg3dHours! < 6.0)
                                    ? '3d avg ${data.sleepTrend!.avg3dHours}h'
                                    : 'drift ±${data.sleepTrend!.bedtimeDriftMins}m',
                                style: OsTheme.mono(context, size: 10, color: p.inkMuted),
                              ),
                          ],
                        ),
                      ),
                      if (isToday &&
                          DailyOsDate.isBedtimeWindow(
                            DateTime.now(),
                            dayResetHour: data.settings.dayResetHour,
                          ))
                        CarvedWell(
                          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                          borderColor: p.borderStrong,
                          onTap: () => showGoingToSleepSheet(context, controller: widget.controller),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(Icons.bedtime_rounded, size: 14, color: p.signal),
                              const SizedBox(width: 6),
                              Text(
                                'Going to Sleep',
                                style: OsTheme.mono(
                                  context,
                                  size: 11.5,
                                  weight: FontWeight.w600,
                                  color: p.ink,
                                ),
                              ),
                            ],
                          ),
                        )
                      else
                        Row(
                          children: [
                            CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              onTap: () => _nudgeSleep(-15),
                              child: Text('-15m', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                            ),
                            const SizedBox(width: 6),
                            CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              onTap: () => _nudgeSleep(15),
                              child: Text('+15m', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                            ),
                          ],
                        ),
                    ],
                  ),
                ],
              ),
            );
          },
        ),
        const SizedBox(height: 10),

        // Water & Hydration Monolith — 1-tap quick-pour button + tap card for artisanal modal
        Builder(
          builder: (context) {
            final blue = p.isDark
                ? HydrationRingGauge.waterBlue
                : HydrationRingGauge.waterBlueLightMode;
            final quickCup = widget.controller.quickWaterCupMl;
            return GestureDetector(
              onTap: () {
                HapticFeedback.selectionClick();
                unawaited(openWaterModal());
              },
              child: ObsidianCard(
                padding: const EdgeInsets.all(14),
                child: Row(
                  children: [
                    HydrationRingGauge(progress: waterPct, size: 54),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Row(
                                children: [
                                  const SectionMonoLabel('Water'),
                                  const SizedBox(width: 6),
                                  Text(
                                    '${(waterPct * 100).round()}%',
                                    style: OsTheme.mono(
                                      context,
                                      size: 11,
                                      weight: FontWeight.w600,
                                      color: blue,
                                    ),
                                  ),
                                ],
                              ),
                              CarvedWell(
                                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                                borderColor: blue.withValues(alpha: 0.35),
                                onTap: () {
                                  final nextMl = (waterMl + quickCup).clamp(0, 20000);
                                  if (waterMl < waterTarget && nextMl >= waterTarget) {
                                    HapticFeedback.mediumImpact();
                                  } else {
                                    HapticFeedback.selectionClick();
                                  }
                                  unawaited(_patchDailyLog({'waterMl': nextMl}));
                                },
                                child: Text(
                                  '+${quickCup}ml',
                                  style: OsTheme.mono(
                                    context,
                                    size: 11,
                                    weight: FontWeight.w600,
                                    color: blue,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 5),
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.baseline,
                            textBaseline: TextBaseline.alphabetic,
                            children: [
                              Text(
                                DailyOsDate.formatWater(waterMl),
                                style: OsTheme.mono(context, size: 20, weight: FontWeight.w600),
                              ),
                              const SizedBox(width: 6),
                              Text(
                                'of ${DailyOsDate.formatWater(waterTarget)}',
                                style: OsTheme.mono(context, size: 11, color: p.inkDim),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
        const SizedBox(height: 10),

        // Zero-Math Phone Screen Time & 1-Tap Anchored Weight Row
        Builder(
          builder: (context) {
            final phoneMins = log.phoneMinsManual ?? 0;
            final totalBattle = data.todayFocusMins + phoneMins;
            final focusShare = totalBattle > 0 ? (data.todayFocusMins / totalBattle).clamp(0.0, 1.0) : 0.0;
            final loggedBwToday = log.bodyweightKg != null;
            final bwAnchor = log.bodyweightKg ?? data.latestBodyweightKg;
            final bwDelta7d = (loggedBwToday && data.bodyweight7dAvg != null)
                ? ((log.bodyweightKg! - data.bodyweight7dAvg!) * 10).round() / 10
                : null;
            final c = widget.controller;

            return Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Phone Screen Time (zero mental math + Android Auto Sync badge)
                Expanded(
                  child: ObsidianCard(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            const SectionMonoLabel('Phone'),
                            if (c.signals.isAndroid && !c.hasUsageAccess)
                              GestureDetector(
                                onTap: () => unawaited(c.signals.openUsageAccessSettings()),
                                child: Text(
                                  'Auto →',
                                  style: OsTheme.mono(context, size: 9.5, color: p.inkSecondary),
                                ),
                              )
                            else if (phoneMins > 0)
                              GestureDetector(
                                onTap: () {
                                  HapticFeedback.selectionClick();
                                  unawaited(_patchDailyLog({'phoneMinsManual': 0}));
                                },
                                child: Icon(Icons.refresh_rounded, size: 13, color: p.inkDim),
                              )
                            else if (c.signals.isAndroid && c.hasUsageAccess && c.autoScreenTimeEnabled)
                              Text('auto', style: OsTheme.mono(context, size: 9.5, color: p.inkDim)),
                          ],
                        ),
                        const SizedBox(height: 6),
                        GestureDetector(
                          onTap: () {
                            HapticFeedback.selectionClick();
                            unawaited(_openPhoneInputDialog(phoneMins));
                          },
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            crossAxisAlignment: CrossAxisAlignment.center,
                            children: [
                              Text(
                                DailyOsDate.formatCompactHm(phoneMins),
                                style: OsTheme.mono(
                                  context,
                                  size: 19,
                                  weight: FontWeight.w600,
                                  color: phoneMins > 0 ? p.ink : p.inkDim,
                                ),
                              ),
                              const SizedBox(width: 5),
                              Icon(Icons.edit_rounded, size: 11, color: p.inkDim),
                            ],
                          ),
                        ),
                        const SizedBox(height: 8),
                        Row(
                          children: [
                            for (final opt in const [(15, '+15m'), (30, '+30m'), (60, '+1h')]) ...[
                              Expanded(
                                child: CarvedWell(
                                  padding: const EdgeInsets.symmetric(vertical: 5),
                                  onTap: () {
                                    HapticFeedback.selectionClick();
                                    final next = (phoneMins + opt.$1).clamp(0, 1440);
                                    unawaited(_patchDailyLog({'phoneMinsManual': next}));
                                  },
                                  child: Center(
                                    child: Text(
                                      opt.$2,
                                      style: OsTheme.mono(context, size: 9.5, color: p.inkSecondary),
                                    ),
                                  ),
                                ),
                              ),
                              if (opt.$1 != 60) const SizedBox(width: 4),
                            ],
                          ],
                        ),
                        if (totalBattle > 0) ...[
                          const SizedBox(height: 8),
                          MonochromeProgressBar(value: focusShare, height: 3),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 10),

                // Weight (1-Tap Smart Anchor to last weight + 7D delta)
                Expanded(
                  child: ObsidianCard(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            const SectionMonoLabel('Weight'),
                            if (bwDelta7d != null)
                              Text(
                                '${bwDelta7d > 0 ? '+$bwDelta7d' : (bwDelta7d == 0 ? '±0' : '$bwDelta7d')} 7d',
                                style: OsTheme.mono(context, size: 9.5, color: p.inkDim),
                              ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        if (bwAnchor == null)
                          CarvedWell(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                            child: Row(
                              children: [
                                Expanded(
                                  child: TextField(
                                    controller: _weightCtrl,
                                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                    style: OsTheme.mono(context, size: 17, weight: FontWeight.w600),
                                    decoration: InputDecoration(
                                      isDense: true,
                                      border: InputBorder.none,
                                      hintText: '—',
                                      hintStyle: OsTheme.mono(context, size: 17, color: p.inkDim),
                                    ),
                                    onSubmitted: (v) {
                                      final n = double.tryParse(v.trim());
                                      if (n != null) unawaited(_patchDailyLog({'bodyweightKg': n}));
                                    },
                                  ),
                                ),
                                Text(data.settings.weightUnit, style: OsTheme.mono(context, size: 10, color: p.inkDim)),
                              ],
                            ),
                          )
                        else if (loggedBwToday) ...[
                          GestureDetector(
                            onTap: () => _openWeightInputDialog(log.bodyweightKg!, data.settings.weightUnit),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.baseline,
                              textBaseline: TextBaseline.alphabetic,
                              children: [
                                Text(
                                  '${log.bodyweightKg}',
                                  style: OsTheme.mono(context, size: 19, weight: FontWeight.w600),
                                ),
                                const SizedBox(width: 4),
                                Text(data.settings.weightUnit, style: OsTheme.mono(context, size: 10, color: p.inkDim)),
                              ],
                            ),
                          ),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              Expanded(
                                child: CarvedWell(
                                  padding: const EdgeInsets.symmetric(vertical: 5),
                                  onTap: () {
                                    HapticFeedback.selectionClick();
                                    final next = ((log.bodyweightKg! - 0.1) * 10).round() / 10;
                                    unawaited(_patchDailyLog({'bodyweightKg': next}));
                                  },
                                  child: Center(
                                    child: Text('-0.1', style: OsTheme.mono(context, size: 10, color: p.inkMuted)),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 4),
                              Expanded(
                                child: CarvedWell(
                                  padding: const EdgeInsets.symmetric(vertical: 5),
                                  onTap: () {
                                    HapticFeedback.selectionClick();
                                    final next = ((log.bodyweightKg! + 0.1) * 10).round() / 10;
                                    unawaited(_patchDailyLog({'bodyweightKg': next}));
                                  },
                                  child: Center(
                                    child: Text('+0.1', style: OsTheme.mono(context, size: 10, color: p.inkMuted)),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ] else ...[
                          CarvedWell(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                            borderColor: p.borderStrong,
                            onTap: () {
                              HapticFeedback.lightImpact();
                              unawaited(_patchDailyLog({'bodyweightKg': bwAnchor}));
                            },
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  '$bwAnchor',
                                  style: OsTheme.mono(context, size: 16, weight: FontWeight.w600),
                                ),
                                Icon(Icons.check_rounded, size: 15, color: p.signal),
                              ],
                            ),
                          ),
                          const SizedBox(height: 6),
                          Row(
                            children: [
                              Expanded(
                                child: CarvedWell(
                                  padding: const EdgeInsets.symmetric(vertical: 4),
                                  onTap: () {
                                    HapticFeedback.lightImpact();
                                    final next = ((bwAnchor - 0.1) * 10).round() / 10;
                                    unawaited(_patchDailyLog({'bodyweightKg': next}));
                                  },
                                  child: Center(
                                    child: Text('-0.1', style: OsTheme.mono(context, size: 10, color: p.inkSecondary)),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 4),
                              Expanded(
                                child: CarvedWell(
                                  padding: const EdgeInsets.symmetric(vertical: 4),
                                  onTap: () {
                                    HapticFeedback.lightImpact();
                                    final next = ((bwAnchor + 0.1) * 10).round() / 10;
                                    unawaited(_patchDailyLog({'bodyweightKg': next}));
                                  },
                                  child: Center(
                                    child: Text('+0.1', style: OsTheme.mono(context, size: 10, color: p.inkSecondary)),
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
          },
        ),
      ],
    );
  }

  Widget _buildTop3Card(BuildContext context, TodayPayload data, OsPalette p) {
    final top3Done = data.top3.where((t) => t.isDone).length;
    final c = widget.controller;

    return ObsidianCard(
      variant: ObsidianSurfaceVariant.raised,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('Daily Top 3', style: OsTheme.display(context, size: 15.5)),
              Row(
                children: [
                  Text('${data.todayFocusMins}m focused', style: OsTheme.mono(context, size: 11, color: p.inkDim)),
                  const SizedBox(width: 8),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    child: Text('$top3Done/3', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              for (var i = 0; i < 3; i++) ...[
                Expanded(
                  child: MonochromeProgressBar(
                    value: (i < data.top3.length && data.top3[i].isDone) ? 1.0 : 0.0,
                    height: 4,
                  ),
                ),
                if (i < 2) const SizedBox(width: 6),
              ],
            ],
          ),
          const SizedBox(height: 12),

          for (var i = 0; i < data.top3.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: _buildTop3Row(context, data.top3[i], i + 1, data.settings.pomodoroMins, p),
            ),

          if (data.top3.length < 3)
            CarvedWell(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              child: Row(
                children: [
                  Icon(Icons.add_rounded, size: 16, color: p.inkDim),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: _quickTop3Ctrl,
                      style: TextStyle(fontSize: 13.5, color: p.ink),
                      decoration: InputDecoration(
                        border: InputBorder.none,
                        isDense: true,
                        hintText: 'Pin priority 0${data.top3.length + 1} for today...',
                        hintStyle: TextStyle(fontSize: 13.5, color: p.inkDim),
                      ),
                      onSubmitted: (raw) async {
                        if (raw.trim().isEmpty) return;
                        final parsed = parseQuickTask(raw, widget.controller.currentDate);
                        await widget.controller.repo.createTask({
                          'title': parsed.title,
                          'listName': parsed.listName,
                          'scheduledDate': widget.controller.currentDate,
                          'isTop3': true,
                        });
                        _quickTop3Ctrl.clear();
                        await _load(silent: true);
                      },
                    ),
                  ),
                ],
              ),
            ),

          const SizedBox(height: 12),

          // Embedded Focus Timer Instrument Bar (listens ONLY to focusTimer)
          ListenableBuilder(
            listenable: c.focusTimer,
            builder: (context, _) {
              final clock = formatTimerClock(
                c.focusActive ? c.focusDisplaySec : data.settings.pomodoroMins * 60,
              );
              return ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: Stack(
                  children: [
                    CarvedWell(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      borderColor: c.focusActive ? p.borderStrong : null,
                      child: c.focusActive
                          ? Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                Row(
                                  children: [
                                    Container(
                                      width: 8,
                                      height: 8,
                                      decoration: BoxDecoration(
                                        shape: BoxShape.circle,
                                        color: c.focusRunning ? p.signal : p.inkDim,
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        c.focusLabel,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          fontSize: 13,
                                          fontWeight: FontWeight.w500,
                                          color: p.ink,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    GestureDetector(
                                      onTap: c.toggleFocusMode,
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                                        decoration: BoxDecoration(
                                          borderRadius: BorderRadius.circular(6),
                                          border: Border.all(color: p.border),
                                        ),
                                        child: Text(
                                          c.focusMode == 'pomodoro' ? 'Pomo' : 'Watch',
                                          style: OsTheme.mono(context, size: 10, color: p.inkMuted),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Text(clock, style: OsTheme.mono(context, size: 15, weight: FontWeight.w600)),
                                  ],
                                ),
                                const SizedBox(height: 10),
                                Row(
                                  children: [
                                    PrimarySilverButton(
                                      label: c.focusRunning ? 'Pause' : 'Resume',
                                      compact: true,
                                      onPressed: () {
                                        HapticFeedback.selectionClick();
                                        c.toggleFocusPause();
                                      },
                                    ),
                                    const SizedBox(width: 6),
                                    CarvedWell(
                                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                      borderColor: p.borderStrong,
                                      onTap: c.focusLogging
                                          ? null
                                          : () {
                                              HapticFeedback.mediumImpact();
                                              unawaited(c.logFocusSession());
                                            },
                                      child: Text('Log', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                                    ),
                                    const SizedBox(width: 6),
                                    CarvedWell(
                                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
                                      onTap: () => unawaited(showFocusZenScreen(context, controller: c)),
                                      child: Row(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          Icon(Icons.open_in_full_rounded, size: 12, color: p.inkSecondary),
                                          const SizedBox(width: 4),
                                          Text('Zen', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                                        ],
                                      ),
                                    ),
                                    const Spacer(),
                                    CarvedWell(
                                      padding: const EdgeInsets.all(6),
                                      onTap: () {
                                        HapticFeedback.selectionClick();
                                        c.discardFocus();
                                      },
                                      child: Icon(Icons.stop_rounded, size: 16, color: p.inkDim),
                                    ),
                                  ],
                                ),
                              ],
                            )
                          : Row(
                              children: [
                                Container(
                                  width: 8,
                                  height: 8,
                                  decoration: BoxDecoration(
                                    shape: BoxShape.circle,
                                    color: p.inkDim,
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    'Focus Timer',
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w500,
                                      color: p.inkMuted,
                                    ),
                                  ),
                                ),
                                GestureDetector(
                                  onTap: c.toggleFocusMode,
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 4),
                                    decoration: BoxDecoration(
                                      borderRadius: BorderRadius.circular(6),
                                      border: Border.all(color: p.border),
                                    ),
                                    child: Text(
                                      c.focusMode == 'pomodoro' ? 'Pomo' : 'Watch',
                                      style: OsTheme.mono(context, size: 10.5, color: p.inkMuted),
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Text(clock, style: OsTheme.mono(context, size: 15, weight: FontWeight.w600)),
                                const SizedBox(width: 8),
                                PrimarySilverButton(
                                  label: 'Start',
                                  compact: true,
                                  onPressed: () {
                                    HapticFeedback.selectionClick();
                                    final firstTodo = data.top3.where((t) => !t.isDone).firstOrNull;
                                    c.startFocus(
                                      taskId: firstTodo?.id,
                                      projectId: firstTodo?.projectId,
                                      label: firstTodo?.title ?? 'Deep Work',
                                      pomodoroMins: data.settings.pomodoroMins,
                                    );
                                  },
                                ),
                                const SizedBox(width: 6),
                                CarvedWell(
                                  padding: const EdgeInsets.all(6),
                                  onTap: () {
                                    HapticFeedback.lightImpact();
                                    final firstTodo = data.top3.where((t) => !t.isDone).firstOrNull;
                                    c.startFocus(
                                      taskId: firstTodo?.id,
                                      projectId: firstTodo?.projectId,
                                      label: firstTodo?.title ?? 'Deep Work',
                                      pomodoroMins: data.settings.pomodoroMins,
                                    );
                                    unawaited(showFocusZenScreen(context, controller: c));
                                  },
                                  child: Icon(Icons.open_in_full_rounded, size: 14, color: p.inkMuted),
                                ),
                              ],
                            ),
                    ),
                    if (c.focusActive && c.focusMode == 'pomodoro')
                      Positioned(
                        top: 0,
                        left: 0,
                        right: 0,
                        child: MonochromeProgressBar(value: c.focusProgress, height: 2),
                      ),
                  ],
                ),
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _buildTop3Row(BuildContext context, TaskItem t, int slot, int pomoMins, OsPalette p) {
    return ShadowRowCard(
      settled: t.isDone,
      onTap: () => unawaited(_optimisticTaskUpdate(t, {'status': t.isDone ? 'todo' : 'done'})),
      child: Row(
        children: [
          SizedBox(
            width: 20,
            child: Text(
              '0$slot',
              style: OsTheme.mono(context, size: 11, color: t.isDone ? p.inkDim : p.inkMuted),
            ),
          ),
          MonochromeCheckbox(checked: t.isDone),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              t.title,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 13.5,
                fontWeight: t.isDone ? FontWeight.w400 : FontWeight.w500,
                color: t.isDone ? p.inkDim : p.ink,
                decoration: t.isDone ? TextDecoration.lineThrough : null,
              ),
            ),
          ),
          if (t.rolloverCount >= 2)
            Padding(
              padding: const EdgeInsets.only(right: 6),
              child: CarvedWell(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                borderColor: p.borderStrong,
                onTap: (t.rolloverCount >= 3 && !t.isDone) ? () => unawaited(_showStuckTaskTriageSheet(t)) : null,
                child: Text(
                  '×${t.rolloverCount}',
                  style: OsTheme.mono(
                    context,
                    size: 10,
                    color: (t.rolloverCount >= 3 && !t.isDone) ? p.ink : p.inkSecondary,
                  ),
                ),
              ),
            ),
          if (!t.isDone)
            IconButton(
              visualDensity: VisualDensity.compact,
              icon: Icon(Icons.play_arrow_rounded, size: 18, color: p.inkSecondary),
              onPressed: () => widget.controller.startFocus(
                taskId: t.id,
                projectId: t.projectId,
                label: t.title,
                pomodoroMins: pomoMins,
              ),
            ),
          IconButton(
            visualDensity: VisualDensity.compact,
            icon: Icon(Icons.star_rounded, size: 16, color: p.inkMuted),
            onPressed: () => unawaited(_optimisticTaskUpdate(t, {'isTop3': false})),
          ),
        ],
      ),
    );
  }

  Widget _buildHabitStacks(BuildContext context, TodayPayload data, OsPalette p) {
    final grouped = <String, List<HabitWithLog>>{};
    final restHabits = <HabitWithLog>[];
    for (final h in data.habits) {
      final isRest = !h.isScheduledToday && !(h.log?.completed ?? false);
      if (isRest) {
        restHabits.add(h);
        continue;
      }
      grouped.putIfAbsent(h.groupName, () => []).add(h);
    }
    // Zero-scan sort: open scheduled habits floated first, completed settled below
    for (final list in grouped.values) {
      list.sort((a, b) => (a.log?.completed ?? false ? 1 : 0).compareTo(b.log?.completed ?? false ? 1 : 0));
    }
    final scheduled = data.habits.where((h) => h.isScheduledToday).toList();
    final doneCount = scheduled.where((h) => h.log?.completed ?? false).length;
    final pct = scheduled.isNotEmpty ? doneCount / scheduled.length : 0.0;

    return ObsidianCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  Text('Habit Stacks', style: OsTheme.display(context, size: 15.5)),
                  const SizedBox(width: 8),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    child: Text('$doneCount/${scheduled.length}', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                  ),
                ],
              ),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (data.habits.isNotEmpty) ...[
                    CarvedWell(
                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                      borderColor: _managingHabits ? p.borderStrong : null,
                      onTap: () => setState(() => _managingHabits = !_managingHabits),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            _managingHabits ? Icons.check_rounded : Icons.tune_rounded,
                            size: 13,
                            color: _managingHabits ? p.ink : p.inkMuted,
                          ),
                          const SizedBox(width: 4),
                          Text(
                            _managingHabits ? 'Done' : 'Edit',
                            style: TextStyle(
                              fontSize: 12,
                              color: _managingHabits ? p.ink : p.inkMuted,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 6),
                  ],
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                    onTap: _showAddHabitDialog,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.add_rounded, size: 14, color: p.inkMuted),
                        const SizedBox(width: 4),
                        Text('Add', style: TextStyle(fontSize: 12, color: p.inkMuted)),
                      ],
                    ),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 10),
          MonochromeProgressBar(value: pct, height: 5),
          const SizedBox(height: 14),

          for (final entry in grouped.entries) ...[
            Builder(
              builder: (_) {
                final group = entry.key;
                final items = entry.value;
                final collapsed = _collapsedGroups.contains(group);
                final gSched = items.where((h) => h.isScheduledToday).toList();
                final gDone = gSched.where((h) => h.log?.completed ?? false).length;

                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    GestureDetector(
                      onTap: () => setState(() {
                        if (collapsed) {
                          _collapsedGroups.remove(group);
                        } else {
                          _collapsedGroups.add(group);
                        }
                      }),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 4),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Row(
                              children: [
                                Icon(
                                  collapsed ? Icons.chevron_right_rounded : Icons.keyboard_arrow_down_rounded,
                                  size: 16,
                                  color: p.inkDim,
                                ),
                                const SizedBox(width: 4),
                                SectionMonoLabel(group),
                              ],
                            ),
                            Text('$gDone/${gSched.length}', style: OsTheme.mono(context, size: 11, color: p.inkDim)),
                          ],
                        ),
                      ),
                    ),
                    if (!collapsed) ...[
                      const SizedBox(height: 6),
                      for (final h in items)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 7),
                          child: _buildHabitRow(context, h, p),
                        ),
                    ],
                    const SizedBox(height: 6),
                  ],
                );
              },
            ),
          ],

          if (restHabits.isNotEmpty) ...[
            Divider(color: p.borderSubtle, height: 1),
            const SizedBox(height: 8),
            GestureDetector(
              onTap: () => setState(() => _showRestHabits = !_showRestHabits),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    children: [
                      Icon(
                        _showRestHabits ? Icons.keyboard_arrow_down_rounded : Icons.chevron_right_rounded,
                        size: 15,
                        color: p.inkDim,
                      ),
                      const SizedBox(width: 4),
                      SectionMonoLabel(
                        '${restHabits.length} rest ${restHabits.length == 1 ? 'habit' : 'habits'} today',
                        color: p.inkDim,
                      ),
                    ],
                  ),
                  Text('optional', style: OsTheme.mono(context, size: 10, color: p.inkDim)),
                ],
              ),
            ),
            if (_showRestHabits) ...[
              const SizedBox(height: 8),
              for (final h in restHabits)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: _buildHabitRow(context, h, p),
                ),
            ],
          ],
        ],
      ),
    );
  }

  Widget _buildHabitRow(BuildContext context, HabitWithLog h, OsPalette p) {
    final isDone = h.log?.completed ?? false;
    final val = h.log?.value ?? 0;
    final restDay = !h.isScheduledToday && !isDone;
    final pct = h.type == 'numeric'
        ? (val / (h.targetValue <= 0 ? 1 : h.targetValue)).clamp(0.0, 1.0)
        : (isDone ? 1.0 : 0.0);

    final rightLabel = h.type == 'numeric'
        ? '${val == val.roundToDouble() ? val.toInt() : val}/${h.targetValue == h.targetValue.roundToDouble() ? h.targetValue.toInt() : h.targetValue}${h.unit}'
        : restDay
            ? 'rest'
            : h.autoSource != 'manual'
                ? h.autoSource.replaceAll('_mins', '')
                : isDone
                    ? 'done'
                    : '+';

    final card = ShadowRowCard(
      settled: isDone,
      padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 11),
      onTap: _managingHabits ? () => unawaited(_deleteHabit(h)) : () => _tapHabit(h),
      child: Column(
        children: [
          Row(
            children: [
              MonochromeCheckbox(checked: isDone, size: 16),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  h.name,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: isDone ? FontWeight.w400 : FontWeight.w500,
                    color: isDone ? p.inkMuted : p.ink,
                  ),
                ),
              ),
              if (_managingHabits)
                CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  radius: 7,
                  borderColor: p.borderStrong,
                  onTap: () => unawaited(_deleteHabit(h)),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.delete_outline_rounded, size: 13, color: p.ink),
                      const SizedBox(width: 4),
                      Text('Remove', style: OsTheme.mono(context, size: 10, color: p.ink)),
                    ],
                  ),
                )
              else ...[
                if (h.streak >= 2) ...[
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.local_fire_department_rounded, size: 10, color: p.inkSecondary),
                        const SizedBox(width: 2),
                        Text('${h.streak}d', style: OsTheme.mono(context, size: 9.5, color: p.inkSecondary)),
                      ],
                    ),
                  ),
                  const SizedBox(width: 6),
                ],
                Text(
                  rightLabel,
                  style: OsTheme.mono(
                    context,
                    size: 11,
                    color: isDone ? p.inkDim : (pct > 0 ? p.inkSecondary : p.inkMuted),
                  ),
                ),
              ],
            ],
          ),
          if (h.type == 'numeric') ...[
            const SizedBox(height: 8),
            MonochromeProgressBar(value: pct, height: 3.5, dimmed: isDone),
          ],
        ],
      ),
    );

    final Widget withFill = (!isDone && pct > 0)
        ? ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: Stack(
              children: [
                card,
                Positioned.fill(
                  child: IgnorePointer(
                    child: FractionallySizedBox(
                      alignment: Alignment.centerLeft,
                      widthFactor: pct,
                      child: ColoredBox(color: p.signalSoft),
                    ),
                  ),
                ),
              ],
            ),
          )
        : card;

    return restDay ? Opacity(opacity: 0.45, child: withFill) : withFill;
  }

  Widget _buildTodayTasks(BuildContext context, TodayPayload data, OsPalette p) {
    final doneCount = data.todayTasks.where((t) => t.isDone).length;
    return ObsidianCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text("Today's Tasks", style: OsTheme.display(context, size: 15.5)),
              Text('$doneCount/${data.todayTasks.length}', style: OsTheme.mono(context, size: 11, color: p.inkDim)),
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
                    controller: _quickTaskCtrl,
                    style: TextStyle(fontSize: 13.5, color: p.ink),
                    decoration: InputDecoration(
                      border: InputBorder.none,
                      isDense: true,
                      hintText: 'Add task (#work @tomorrow !top3)...',
                      hintStyle: TextStyle(fontSize: 13.5, color: p.inkDim),
                    ),
                    onSubmitted: (raw) async {
                      if (raw.trim().isEmpty) return;
                      final parsed = parseQuickTask(raw, widget.controller.currentDate);
                      await widget.controller.repo.createTask({
                        'title': parsed.title,
                        'listName': parsed.listName,
                        'scheduledDate': parsed.scheduledDate ?? widget.controller.currentDate,
                        'isTop3': parsed.isTop3,
                      });
                      _quickTaskCtrl.clear();
                      await _load(silent: true);
                    },
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          if (data.todayTasks.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Text(
                'No additional tasks scheduled today.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 12.5, color: p.inkDim),
              ),
            )
          else
            for (final t in data.todayTasks)
              Padding(
                padding: const EdgeInsets.only(bottom: 7),
                child: ShadowRowCard(
                  settled: t.isDone,
                  onTap: () => unawaited(_optimisticTaskUpdate(t, {'status': t.isDone ? 'todo' : 'done'})),
                  child: Row(
                    children: [
                      MonochromeCheckbox(checked: t.isDone, circular: true, size: 17),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          t.title,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 13.5,
                            color: t.isDone ? p.inkDim : p.ink,
                            decoration: t.isDone ? TextDecoration.lineThrough : null,
                          ),
                        ),
                      ),
                      if (t.rolloverCount >= 3 && !t.isDone)
                        Padding(
                          padding: const EdgeInsets.only(right: 4),
                          child: CarvedWell(
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                            borderColor: p.borderStrong,
                            onTap: () => unawaited(_showStuckTaskTriageSheet(t)),
                            child: Text('×${t.rolloverCount}', style: OsTheme.mono(context, size: 10, color: p.ink)),
                          ),
                        ),
                      if (!t.isDone) ...[
                        IconButton(
                          visualDensity: VisualDensity.compact,
                          icon: Icon(Icons.star_border_rounded, size: 16, color: p.inkMuted),
                          onPressed: () => unawaited(
                            _optimisticTaskUpdate(t, {
                              'isTop3': true,
                              'scheduledDate': widget.controller.currentDate,
                            }),
                          ),
                        ),
                        IconButton(
                          visualDensity: VisualDensity.compact,
                          icon: Icon(Icons.play_arrow_rounded, size: 18, color: p.inkSecondary),
                          onPressed: () => widget.controller.startFocus(
                            taskId: t.id,
                            projectId: t.projectId,
                            label: t.title,
                            pomodoroMins: data.settings.pomodoroMins,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
        ],
      ),
    );
  }

  Widget _buildScratchpad(BuildContext context, OsPalette p) {
    return ObsidianCard(
      variant: ObsidianSurfaceVariant.quiet,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('Daily Scratchpad', style: OsTheme.display(context, size: 15, color: p.inkSecondary)),
              Text(_saveState, style: OsTheme.mono(context, size: 11, color: p.inkDim)),
            ],
          ),
          const SizedBox(height: 10),
          CarvedWell(
            padding: const EdgeInsets.all(12),
            child: TextField(
              controller: _scratchpadCtrl,
              maxLines: 6,
              style: OsTheme.mono(context, size: 12.5, color: p.ink),
              decoration: InputDecoration(
                border: InputBorder.none,
                isDense: true,
                hintText: 'Capture thoughts, meeting fragments, or ideas...',
                hintStyle: OsTheme.mono(context, size: 12.5, color: p.inkDim),
              ),
              onChanged: (v) => _scheduleTextSave({'scratchpadMd': v}),
            ),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              CarvedWell(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                onTap: () async {
                  final line = _scratchpadCtrl.text.trim().split('\n').first.trim();
                  if (line.isEmpty) return;
                  await widget.controller.repo.createTask({
                    'title': line.replaceFirst(RegExp(r'^[-*]\s+'), ''),
                    'listName': 'Inbox',
                    'scheduledDate': widget.controller.currentDate,
                    'isTop3': false,
                  });
                  await _load(silent: true);
                  if (mounted) {
                    setState(() => _saveState = 'Promoted to Task');
                  }
                },
                child: Text('↗ Promote to Task', style: TextStyle(fontSize: 12, color: p.inkMuted)),
              ),
              const SizedBox(width: 8),
              CarvedWell(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                onTap: () async {
                  final raw = _scratchpadCtrl.text.trim();
                  if (raw.isEmpty) return;
                  final lines = raw.split('\n');
                  await widget.controller.repo.createVaultNote({
                    'title': lines.first.replaceFirst(RegExp(r'^#+\s*'), ''),
                    'contentMd': raw,
                    'tags': ['scratchpad'],
                    'pinned': false,
                  });
                  if (mounted) {
                    setState(() => _saveState = 'Saved to Vault');
                  }
                },
                child: Text('↗ Save to Vault', style: TextStyle(fontSize: 12, color: p.inkMuted)),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Divider(color: p.borderSubtle, height: 1),
          const SizedBox(height: 10),
          GestureDetector(
            onTap: () => setState(() => _reflectionOpen = !_reflectionOpen),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const SectionMonoLabel('Micro-Reflection'),
                Icon(
                  _reflectionOpen ? Icons.keyboard_arrow_down_rounded : Icons.keyboard_arrow_up_rounded,
                  size: 16,
                  color: p.inkDim,
                ),
              ],
            ),
          ),
          if (_reflectionOpen) ...[
            const SizedBox(height: 10),
            _reflectionRow(context, 'Win', _winCtrl, 'Key win today...', (v) => _scheduleTextSave({'reflectionWin': v}), p),
            const SizedBox(height: 8),
            _reflectionRow(context, 'Block', _blockCtrl, 'What slowed you down...', (v) => _scheduleTextSave({'reflectionBlocker': v}), p),
            const SizedBox(height: 8),
            _reflectionRow(context, 'Next', _nextCtrl, 'First move tomorrow...', (v) => _scheduleTextSave({'reflectionNext': v}), p),
          ],
        ],
      ),
    );
  }

  Widget _reflectionRow(
    BuildContext context,
    String label,
    TextEditingController ctrl,
    String hint,
    ValueChanged<String> onChanged,
    OsPalette p,
  ) {
    return CarvedWell(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      child: Row(
        children: [
          SizedBox(
            width: 44,
            child: Text(label, style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
          ),
          Expanded(
            child: TextField(
              controller: ctrl,
              style: TextStyle(fontSize: 13, color: p.ink),
              decoration: InputDecoration(
                border: InputBorder.none,
                isDense: true,
                hintText: hint,
                hintStyle: TextStyle(fontSize: 13, color: p.inkDim),
              ),
              onChanged: onChanged,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildMorningBrief(
    BuildContext context,
    TodayPayload data,
    String dayPeriod,
    String dailyTier,
    OsPalette p,
  ) {
    final yesterdayDate = data.yesterdayDate.isNotEmpty
        ? data.yesterdayDate
        : DailyOsDate.addDays(data.date, -1);

    final canPinTop3 = data.top3.length < 3;
    final top3Ids = data.top3.map((t) => t.id).toSet();
    final top3Titles = data.top3.map((t) => t.title.trim().toLowerCase()).toSet();

    final list = <DailySignalItem>[...data.signals];
    final brief = data.morningBrief ?? (_lazyBrief?.date == data.date ? _lazyBrief : null);
    if (brief != null &&
        (dayPeriod != 'evening' || canPinTop3) &&
        !list.any((s) => s.kind == 'morning_brief')) {
      list.removeWhere((s) => s.kind == 'first_move');
      list.add(
        DailySignalItem(
          id: 'morning_brief:${data.date}',
          kind: 'morning_brief',
          priority: 20,
          label: brief.source == 'ai' ? 'Daily Brief · AI' : 'Daily Brief',
          headline: brief.headline,
          detail: brief.advice,
          suggestedTop3: brief.suggestedTop3,
        ),
      );
      list.sort((a, b) => a.priority.compareTo(b.priority));
    }

    if (list.isEmpty && _dismissedBriefDate != data.date) {
      final yesterdayNext = data.yesterdayNext.trim();
      final alreadyInTop3 = yesterdayNext.isNotEmpty &&
          data.top3.any((t) => t.title.toLowerCase() == yesterdayNext.toLowerCase());
      if (yesterdayNext.isNotEmpty && !alreadyInTop3) {
        list.add(
          DailySignalItem(
            id: 'first_move:${data.date}',
            kind: 'first_move',
            priority: 22,
            label: 'First Move From Last Night',
            headline: yesterdayNext,
            yesterdayNext: yesterdayNext,
          ),
        );
      }
      if ((data.momentum?.missedYesterday ?? false) && dailyTier == 'empty') {
        list.add(
          DailySignalItem(
            id: 'recovery:${data.date}',
            kind: 'recovery',
            priority: 60,
            label: 'Never Miss Twice',
            headline: 'Fresh day — one priority or habit lights your momentum back up.',
          ),
        );
      }
      if (!(data.momentum?.yesterdayShutdownDone ?? true) && dayPeriod != 'evening') {
        list.add(
          DailySignalItem(
            id: 'yesterday_unsealed:$yesterdayDate',
            kind: 'yesterday_unsealed',
            priority: 70,
            label: 'Yesterday Unsealed · Grace Window',
            headline: 'Forgot to log anything last night? Review before it seals.',
            yesterdayDate: yesterdayDate,
          ),
        );
      }
    }

    final visible = list.where((s) => !_dismissedSignalIds.contains(s.id)).toList();
    if (visible.isEmpty) return const SizedBox.shrink();

    final idx = _activeSignalIdx % visible.length;
    final signal = visible[idx];
    final filteredSuggestions = signal.suggestedTop3
        .where((sug) =>
            (sug.taskId == null || !top3Ids.contains(sug.taskId)) &&
            !top3Titles.contains(sug.title.trim().toLowerCase()))
        .toList();

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: ObsidianCard(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Flexible(
                            child: SectionMonoLabel(signal.label, color: p.inkDim),
                          ),
                          if (visible.length > 1) ...[
                            const SizedBox(width: 8),
                            CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                              onTap: () => setState(() => _activeSignalIdx = (idx + 1) % visible.length),
                              child: Text(
                                '${idx + 1}/${visible.length} ›',
                                style: OsTheme.mono(context, size: 10, color: p.inkMuted),
                              ),
                            ),
                          ],
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        signal.headline,
                        style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500, color: p.ink),
                      ),
                      if (signal.detail != null && signal.detail!.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(
                          signal.detail!,
                          style: TextStyle(fontSize: 12, color: p.inkMuted, height: 1.35),
                        ),
                      ],
                    ],
                  ),
                ),
                GestureDetector(
                  onTap: () => unawaited(_dismissSignal(data.date, signal.id)),
                  child: Padding(
                    padding: const EdgeInsets.all(4),
                    child: Icon(Icons.close_rounded, size: 15, color: p.inkDim),
                  ),
                ),
              ],
            ),

            if (signal.kind == 'morning_brief' && canPinTop3 && filteredSuggestions.isNotEmpty) ...[
              const SizedBox(height: 9),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: filteredSuggestions.take(3).map((sug) {
                  return CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                    borderColor: p.borderStrong,
                    onTap: () async {
                      HapticFeedback.lightImpact();
                      if (sug.taskId != null && sug.taskId!.isNotEmpty) {
                        await widget.controller.repo.updateTask(sug.taskId!, {
                          'scheduledDate': widget.controller.currentDate,
                          'isTop3': true,
                          'status': 'todo',
                        });
                      } else {
                        await widget.controller.repo.createTask({
                          'title': sug.title,
                          'listName': 'Inbox',
                          'scheduledDate': widget.controller.currentDate,
                          'isTop3': true,
                        });
                      }
                      await _load(silent: true);
                    },
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.add_rounded, size: 13, color: p.signal),
                        const SizedBox(width: 4),
                        ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 190),
                          child: Text(
                            sug.title,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 11.5, color: p.inkSecondary),
                          ),
                        ),
                      ],
                    ),
                  );
                }).toList(),
              ),
            ],

            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                if (signal.kind == 'weekly_reset') ...[
                  PrimarySilverButton(
                    label: 'Seal Week',
                    compact: true,
                    onPressed: () => unawaited(showWeeklyResetSheet(context, controller: widget.controller)),
                  ),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                    onTap: () => widget.controller.requestVoiceRitual('weekly_reset'),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.graphic_eq_rounded, size: 13.5, color: p.inkSecondary),
                        const SizedBox(width: 4),
                        Text('Voice', style: TextStyle(fontSize: 12, color: p.inkSecondary)),
                      ],
                    ),
                  ),
                ],
                if (signal.kind == 'morning_brief') ...[
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                    onTap: () => widget.controller.requestVoiceRitual('morning_brief'),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.graphic_eq_rounded, size: 13.5, color: p.inkSecondary),
                        const SizedBox(width: 4),
                        Text('Voice Brief', style: TextStyle(fontSize: 12, color: p.inkSecondary)),
                      ],
                    ),
                  ),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 7),
                    onTap: _briefLoading ? null : () => unawaited(_fetchMorningBrief(data.date, refresh: true)),
                    child: Icon(Icons.refresh_rounded, size: 14, color: p.inkMuted),
                  ),
                ],
                if (signal.kind == 'first_move' && canPinTop3 && (signal.yesterdayNext?.isNotEmpty ?? false))
                  PrimarySilverButton(
                    label: 'Pin #1',
                    icon: Icons.add_rounded,
                    compact: true,
                    onPressed: () async {
                      HapticFeedback.lightImpact();
                      await widget.controller.repo.createTask({
                        'title': signal.yesterdayNext!,
                        'listName': 'Inbox',
                        'scheduledDate': widget.controller.currentDate,
                        'isTop3': true,
                      });
                      await _load(silent: true);
                    },
                  ),
                if (signal.kind == 'first_move' && (signal.yesterdayNext?.isNotEmpty ?? false))
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                    onTap: () {
                      HapticFeedback.selectionClick();
                      widget.controller.startFocus(
                        label: signal.yesterdayNext!,
                        pomodoroMins: data.settings.pomodoroMins,
                      );
                    },
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.play_arrow_rounded, size: 14, color: p.inkSecondary),
                        const SizedBox(width: 4),
                        Text('Focus', style: TextStyle(fontSize: 12, color: p.inkSecondary)),
                      ],
                    ),
                  ),
                if (signal.kind == 'phone_drift')
                  PrimarySilverButton(
                    label: 'Start 25m Focus',
                    icon: Icons.play_arrow_rounded,
                    compact: true,
                    onPressed: () {
                      HapticFeedback.lightImpact();
                      widget.controller.startFocus(
                        label: 'Deep Work Reset',
                        pomodoroMins: data.settings.pomodoroMins,
                      );
                      unawaited(showFocusZenScreen(context, controller: widget.controller));
                    },
                  ),
                if (signal.kind == 'stuck_task' && signal.taskId != null && signal.taskTitle != null) ...[
                  PrimarySilverButton(
                    label: 'Shrink',
                    icon: Icons.auto_awesome_rounded,
                    compact: true,
                    onPressed: () => widget.controller.requestCoachPrompt(
                      'My task "${signal.taskTitle}" has rolled over ${signal.rolloverCount ?? 3} times. Help me shrink it into one concrete 15-minute starter step, or decide if I should defer or drop it.',
                    ),
                  ),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                    onTap: () async {
                      await widget.controller.repo.updateTask(signal.taskId!, {
                        'scheduledDate': null,
                        'isTop3': false,
                      });
                      await _load(silent: true);
                    },
                    child: Text('Backlog', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                  ),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                    onTap: () async {
                      await widget.controller.repo.updateTask(signal.taskId!, {
                        'status': 'dropped',
                        'isTop3': false,
                      });
                      await _load(silent: true);
                    },
                    child: Text('Drop', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                  ),
                ],
                if (signal.kind == 'sleep_drift')
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                    borderColor: p.borderStrong,
                    onTap: () => widget.controller.requestCoachPrompt(
                      'My recent sleep signal tripped (${signal.headline}). Help me adjust today\'s Top 3 scope and build a realistic wind-down plan tonight.',
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.auto_awesome_rounded, size: 13.5, color: p.ink),
                        const SizedBox(width: 5),
                        Text('Ask Coach', style: TextStyle(fontSize: 12, color: p.ink)),
                      ],
                    ),
                  ),
                if (signal.kind == 'yesterday_unsealed' && widget.onReviewYesterday != null)
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                    onTap: () => widget.onReviewYesterday!(signal.yesterdayDate ?? yesterdayDate),
                    child: Text(
                      'Review yesterday',
                      style: OsTheme.mono(context, size: 11, color: p.inkSecondary),
                    ),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _openPhoneInputDialog(int currentMins) async {
    final hrsCtrl = TextEditingController(text: '${currentMins ~/ 60}');
    final minsCtrl = TextEditingController(text: '${currentMins % 60}');
    try {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) {
          final dp = OsPalette.of(ctx);
          return AlertDialog(
            title: Text('Screen Time', style: OsTheme.display(ctx, size: 16)),
            content: Row(
              children: [
                Expanded(
                  child: CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    child: Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: hrsCtrl,
                            autofocus: true,
                            textAlign: TextAlign.center,
                            keyboardType: TextInputType.number,
                            style: OsTheme.mono(ctx, size: 18, weight: FontWeight.w600),
                            decoration: const InputDecoration(border: InputBorder.none, isDense: true),
                            onSubmitted: (_) => Navigator.pop(ctx, true),
                          ),
                        ),
                        Text('h', style: OsTheme.mono(ctx, size: 12, color: dp.inkDim)),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    child: Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: minsCtrl,
                            textAlign: TextAlign.center,
                            keyboardType: TextInputType.number,
                            style: OsTheme.mono(ctx, size: 18, weight: FontWeight.w600),
                            decoration: const InputDecoration(border: InputBorder.none, isDense: true),
                            onSubmitted: (_) => Navigator.pop(ctx, true),
                          ),
                        ),
                        Text('m', style: OsTheme.mono(ctx, size: 12, color: dp.inkDim)),
                      ],
                    ),
                  ),
                ),
              ],
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
              PrimarySilverButton(label: 'Save', compact: true, onPressed: () => Navigator.pop(ctx, true)),
            ],
          );
        },
      );
      if (ok == true) {
        final h = (int.tryParse(hrsCtrl.text.trim()) ?? 0).clamp(0, 24);
        final m = (int.tryParse(minsCtrl.text.trim()) ?? 0).clamp(0, 59);
        final total = (h * 60 + m).clamp(0, 1440);
        await _patchDailyLog({'phoneMinsManual': total});
      }
    } finally {
      hrsCtrl.dispose();
      minsCtrl.dispose();
    }
  }

  Future<void> _openWeightInputDialog(double current, String unit) async {
    final ctrl = TextEditingController(text: current.toString());
    try {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text('Edit Weight ($unit)', style: OsTheme.display(ctx, size: 16)),
          content: CarvedWell(
            child: TextField(
              controller: ctrl,
              autofocus: true,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              style: OsTheme.mono(ctx, size: 18, weight: FontWeight.w600),
              decoration: const InputDecoration(border: InputBorder.none, isDense: true),
              onSubmitted: (_) => Navigator.pop(ctx, true),
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            PrimarySilverButton(label: 'Save', compact: true, onPressed: () => Navigator.pop(ctx, true)),
          ],
        ),
      );
      if (ok == true) {
        final parsed = double.tryParse(ctrl.text.trim());
        if (parsed != null && parsed >= 20 && parsed <= 350) {
          final rounded = (parsed * 10).round() / 10;
          await _patchDailyLog({'bodyweightKg': rounded});
        }
      }
    } finally {
      ctrl.dispose();
    }
  }
}
