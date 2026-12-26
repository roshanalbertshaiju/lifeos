import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../data/models/daily_os_models.dart';
import '../../../data/repositories/daily_os_repository.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

const _sleepQualityLabels = <(int, String)>[
  (1, 'Rough'),
  (2, 'Light'),
  (3, 'Okay'),
  (4, 'Good'),
  (5, 'Deep'),
];

/// Bedtime bottom sheet: mark "Going to Sleep" now or at a chosen time.
Future<bool?> showGoingToSleepSheet(
  BuildContext context, {
  required AppController controller,
  DateTime? initialBedtime,
  bool isEditing = false,
}) {
  return showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _GoingToSleepSheet(
      controller: controller,
      initialBedtime: initialBedtime,
      isEditing: isEditing,
    ),
  );
}

class _GoingToSleepSheet extends StatefulWidget {
  const _GoingToSleepSheet({
    required this.controller,
    this.initialBedtime,
    this.isEditing = false,
  });

  final AppController controller;
  final DateTime? initialBedtime;
  final bool isEditing;

  @override
  State<_GoingToSleepSheet> createState() => _GoingToSleepSheetState();
}

class _GoingToSleepSheetState extends State<_GoingToSleepSheet> {
  late DateTime _selectedBedtime;
  String _selectedPreset = 'now';
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _selectedBedtime = widget.initialBedtime ??
        DateTime(now.year, now.month, now.day, now.hour, now.minute);
    if (widget.initialBedtime != null) {
      _selectedPreset = 'custom';
    }
  }

  void _applyOffset(int deltaMins, String key) {
    HapticFeedback.selectionClick();
    final now = DateTime.now();
    final base = DateTime(now.year, now.month, now.day, now.hour, now.minute);
    setState(() {
      _selectedBedtime = base.add(Duration(minutes: deltaMins));
      _selectedPreset = key;
    });
  }

  Future<void> _pickCustomTime() async {
    final picked = await showTimePicker(
      context: context,
      helpText: 'SELECT BEDTIME',
      initialTime: TimeOfDay(hour: _selectedBedtime.hour, minute: _selectedBedtime.minute),
    );
    if (picked == null || !mounted) return;
    HapticFeedback.selectionClick();
    setState(() {
      _selectedBedtime = DailyOsDate.resolveBedtimeLocal(
        DateTime.now(),
        picked.hour,
        picked.minute,
      );
      _selectedPreset = 'custom';
    });
  }

  Future<void> _confirm() async {
    if (_saving) return;
    HapticFeedback.mediumImpact();
    setState(() => _saving = true);
    try {
      await widget.controller.sleep.startSleep(_selectedBedtime);
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Bedtime saved locally; sync failed: $e')),
        );
        Navigator.of(context).pop(true);
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final clockText = DailyOsDate.formatLocalClock(_selectedBedtime);
    final targetDate = DailyOsDate.sleepTargetDate(_selectedBedtime);

    final mq = MediaQuery.of(context);
    final bottomSpace = math.max(mq.viewInsets.bottom, mq.viewPadding.bottom) + 16;

    return Padding(
      padding: EdgeInsets.only(
        bottom: bottomSpace,
        left: 12,
        right: 12,
      ),
      child: ObsidianCard(
        variant: ObsidianSurfaceVariant.raised,
        padding: const EdgeInsets.all(20),
        radius: 20,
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
                      widget.isEditing ? 'Update Bedtime' : 'Bedtime · Sleep Mode',
                      color: p.inkMuted,
                    ),
                    const SizedBox(height: 4),
                    Text(
                      widget.isEditing ? 'Adjust Bedtime' : 'Going to Sleep',
                      style: OsTheme.display(context, size: 18),
                    ),
                  ],
                ),
                CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  onTap: () => Navigator.of(context).pop(false),
                  child: Text('Close', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                ),
              ],
            ),
            const SizedBox(height: 16),

            // Focal Bedtime Clock Monolith
            CarvedWell(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
              borderColor: p.borderStrong,
              onTap: _pickCustomTime,
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const SectionMonoLabel('Bedtime'),
                      const SizedBox(height: 6),
                      Text(
                        clockText,
                        style: OsTheme.mono(context, size: 32, weight: FontWeight.w600),
                      ),
                    ],
                  ),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Icon(Icons.bedtime_rounded, size: 22, color: p.signal),
                      const SizedBox(height: 8),
                      Text(
                        'For ${DailyOsDate.readable(targetDate)}',
                        style: OsTheme.mono(context, size: 11, color: p.inkMuted),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),

            // 1-Tap Time Presets
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                _presetChip(context, p, 'Now', _selectedPreset == 'now', () => _applyOffset(0, 'now')),
                _presetChip(context, p, '-15m', _selectedPreset == '-15', () => _applyOffset(-15, '-15')),
                _presetChip(context, p, '-30m', _selectedPreset == '-30', () => _applyOffset(-30, '-30')),
                _presetChip(context, p, '+15m', _selectedPreset == '+15', () => _applyOffset(15, '+15')),
                _presetChip(context, p, '+30m', _selectedPreset == '+30', () => _applyOffset(30, '+30')),
                _presetChip(
                  context,
                  p,
                  'Pick time',
                  _selectedPreset == 'custom',
                  _pickCustomTime,
                  icon: Icons.schedule_rounded,
                ),
              ],
            ),
            const SizedBox(height: 14),

            Text(
              'Tomorrow when you pick up your phone, Daily OS will ask when you woke up and how your sleep was.',
              style: TextStyle(fontSize: 12.5, height: 1.4, color: p.inkMuted),
            ),
            const SizedBox(height: 18),

            PrimarySilverButton(
              label: widget.isEditing
                  ? 'Save Bedtime · $clockText'
                  : 'Goodnight · Sleep at $clockText',
              icon: Icons.bedtime_rounded,
              loading: _saving,
              onPressed: _confirm,
            ),
          ],
        ),
      ),
    );
  }

  Widget _presetChip(
    BuildContext context,
    OsPalette p,
    String label,
    bool active,
    VoidCallback onTap, {
    IconData? icon,
  }) {
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 140),
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
        decoration: BoxDecoration(
          color: active ? p.insetActive : p.wellBg,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: active ? p.borderStrong : p.border),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              Icon(icon, size: 13, color: active ? p.ink : p.inkMuted),
              const SizedBox(width: 5),
            ],
            Text(
              label,
              style: OsTheme.mono(
                context,
                size: 11.5,
                weight: active ? FontWeight.w600 : FontWeight.w500,
                color: active ? p.ink : p.inkMuted,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Good Morning / Wake-Up Check-in bottom sheet: asks wake time & sleep quality (1-5).
Future<bool?> showWakeCheckinSheet(
  BuildContext context, {
  required AppController controller,
  required ActiveSleepSession session,
}) {
  return showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _WakeCheckinSheet(controller: controller, session: session),
  );
}

class _WakeCheckinSheet extends StatefulWidget {
  const _WakeCheckinSheet({
    required this.controller,
    required this.session,
  });

  final AppController controller;
  final ActiveSleepSession session;

  @override
  State<_WakeCheckinSheet> createState() => _WakeCheckinSheetState();
}

class _WakeCheckinSheetState extends State<_WakeCheckinSheet> {
  late DateTime _bedtimeLocal;
  late DateTime _wakeLocal;
  DateTime? _detectedWake;
  String _wakePreset = 'now';
  int? _quality;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    final nowMin = DateTime(now.year, now.month, now.day, now.hour, now.minute);
    _bedtimeLocal = DailyOsDate.parseWallClockUtcToLocal(widget.session.sleepStartIso) ??
        nowMin.subtract(const Duration(hours: 7, minutes: 30));

    final detected = widget.session.detectedWakeAt;
    if (detected != null && detected.isAfter(_bedtimeLocal)) {
      _detectedWake = DateTime(
        detected.year,
        detected.month,
        detected.day,
        detected.hour,
        detected.minute,
      );
      _wakeLocal = _detectedWake!;
      _wakePreset = 'pickup';
    } else {
      _wakeLocal = nowMin.isAfter(_bedtimeLocal)
          ? nowMin
          : _bedtimeLocal.add(const Duration(minutes: 30));
      _wakePreset = 'now';
    }
  }

  int get _durationMins {
    var wake = _wakeLocal;
    if (!wake.isAfter(_bedtimeLocal)) {
      wake = wake.add(const Duration(days: 1));
    }
    return wake.difference(_bedtimeLocal).inMinutes;
  }

  void _setWakeOffset(int deltaMins, String presetKey) {
    HapticFeedback.selectionClick();
    final now = DateTime.now();
    final base = DateTime(now.year, now.month, now.day, now.hour, now.minute);
    final candidate = base.add(Duration(minutes: deltaMins));
    if (!candidate.isAfter(_bedtimeLocal)) return;
    setState(() {
      _wakeLocal = candidate;
      _wakePreset = presetKey;
    });
  }

  Future<void> _pickWakeTime() async {
    final picked = await showTimePicker(
      context: context,
      helpText: 'WHEN DID YOU WAKE UP?',
      initialTime: TimeOfDay(hour: _wakeLocal.hour, minute: _wakeLocal.minute),
    );
    if (picked == null || !mounted) return;
    HapticFeedback.selectionClick();
    setState(() {
      _wakeLocal = DailyOsDate.resolveWakeTimeLocal(
        _bedtimeLocal,
        picked.hour,
        picked.minute,
        anchor: DateTime.now(),
      );
      _wakePreset = 'custom';
    });
  }

  Future<void> _pickBedtime() async {
    final picked = await showTimePicker(
      context: context,
      helpText: 'ADJUST BEDTIME',
      initialTime: TimeOfDay(hour: _bedtimeLocal.hour, minute: _bedtimeLocal.minute),
    );
    if (picked == null || !mounted) return;
    HapticFeedback.selectionClick();
    setState(() {
      var nextBed = DateTime(
        _bedtimeLocal.year,
        _bedtimeLocal.month,
        _bedtimeLocal.day,
        picked.hour,
        picked.minute,
      );
      // Keep bedtime before wake time within 24h
      while (!nextBed.isBefore(_wakeLocal)) {
        nextBed = nextBed.subtract(const Duration(days: 1));
      }
      while (_wakeLocal.difference(nextBed) >= const Duration(hours: 24)) {
        nextBed = nextBed.add(const Duration(days: 1));
      }
      _bedtimeLocal = nextBed;
    });
  }

  Future<void> _save() async {
    if (_saving || _quality == null) return;
    HapticFeedback.mediumImpact();
    setState(() => _saving = true);
    try {
      final loggedDate = await widget.controller.sleep.completeSleep(
        bedtimeLocal: _bedtimeLocal,
        wakeLocal: _wakeLocal,
        quality: _quality!,
      );
      if (widget.controller.currentDate.compareTo(loggedDate) < 0) {
        widget.controller.setDate(loggedDate);
      }
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Could not save sleep: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final durMins = _durationMins;
    final bedStr = DailyOsDate.formatLocalClock(_bedtimeLocal);
    final wakeStr = DailyOsDate.formatLocalClock(_wakeLocal);

    final mq = MediaQuery.of(context);
    final bottomSpace = math.max(mq.viewInsets.bottom, mq.viewPadding.bottom) + 16;

    return Padding(
      padding: EdgeInsets.only(
        bottom: bottomSpace,
        left: 12,
        right: 12,
        top: 24,
      ),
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
                      SectionMonoLabel('Good Morning · Sleep Check-in', color: p.inkMuted),
                      const SizedBox(height: 4),
                      Text('How was your sleep?', style: OsTheme.display(context, size: 19)),
                    ],
                  ),
                  Icon(Icons.wb_twilight_rounded, size: 22, color: p.signal),
                ],
              ),
              const SizedBox(height: 16),

              // Live Sleep Summary Banner
              CarvedWell(
                padding: const EdgeInsets.all(14),
                borderColor: p.borderStrong,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      crossAxisAlignment: CrossAxisAlignment.baseline,
                      textBaseline: TextBaseline.alphabetic,
                      children: [
                        Text(
                          DailyOsDate.formatHm(durMins),
                          style: OsTheme.mono(context, size: 30, weight: FontWeight.w600),
                        ),
                        Text(
                          DailyOsDate.readable(widget.session.targetDate),
                          style: OsTheme.mono(context, size: 11, color: p.inkMuted),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        GestureDetector(
                          onTap: _pickBedtime,
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                            decoration: BoxDecoration(
                              color: p.insetBg,
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(color: p.border),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(Icons.bedtime_outlined, size: 12, color: p.inkMuted),
                                const SizedBox(width: 5),
                                Text(
                                  'Bed $bedStr',
                                  style: OsTheme.mono(context, size: 11.5, color: p.inkSecondary),
                                ),
                              ],
                            ),
                          ),
                        ),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 8),
                          child: Text('→', style: OsTheme.mono(context, size: 13, color: p.inkDim)),
                        ),
                        GestureDetector(
                          onTap: _pickWakeTime,
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                            decoration: BoxDecoration(
                              color: p.insetActive,
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(color: p.borderStrong),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(Icons.wb_sunny_outlined, size: 12, color: p.ink),
                                const SizedBox(width: 5),
                                Text(
                                  'Woke $wakeStr',
                                  style: OsTheme.mono(context, size: 11.5, weight: FontWeight.w600),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                    if (_detectedWake != null) ...[
                      const SizedBox(height: 8),
                      Text(
                        'Phone pickup detected at ${DailyOsDate.formatLocalClock(_detectedWake!)}',
                        style: OsTheme.mono(context, size: 10.5, color: p.inkMuted),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Question 1: Wake Time
              const SectionMonoLabel('When did you wake up?'),
              const SizedBox(height: 8),
              Wrap(
                spacing: 7,
                runSpacing: 7,
                children: [
                  if (_detectedWake != null)
                    _wakeChip(
                      context,
                      p,
                      'Pickup (${DailyOsDate.formatLocalClock(_detectedWake!)})',
                      _wakePreset == 'pickup',
                      () {
                        HapticFeedback.selectionClick();
                        setState(() {
                          _wakeLocal = _detectedWake!;
                          _wakePreset = 'pickup';
                        });
                      },
                    ),
                  _wakeChip(context, p, 'Just now', _wakePreset == 'now', () => _setWakeOffset(0, 'now')),
                  _wakeChip(context, p, '-15m', _wakePreset == '-15', () => _setWakeOffset(-15, '-15')),
                  _wakeChip(context, p, '-30m', _wakePreset == '-30', () => _setWakeOffset(-30, '-30')),
                  _wakeChip(context, p, '-1h', _wakePreset == '-60', () => _setWakeOffset(-60, '-60')),
                  _wakeChip(
                    context,
                    p,
                    'Pick time',
                    _wakePreset == 'custom',
                    _pickWakeTime,
                    icon: Icons.schedule_rounded,
                  ),
                ],
              ),
              const SizedBox(height: 18),

              // Question 2: Sleep Quality (1-5)
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const SectionMonoLabel('How was your sleep?'),
                  Text(
                    _quality != null ? '★ $_quality/5' : 'Tap to rate',
                    style: OsTheme.mono(
                      context,
                      size: 11,
                      color: _quality != null ? p.ink : p.inkDim,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  for (var i = 0; i < _sleepQualityLabels.length; i++) ...[
                    Expanded(
                      child: GestureDetector(
                        onTap: () {
                          HapticFeedback.selectionClick();
                          setState(() => _quality = _sleepQualityLabels[i].$1);
                        },
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 140),
                          padding: const EdgeInsets.symmetric(vertical: 11),
                          decoration: BoxDecoration(
                            color: _quality == _sleepQualityLabels[i].$1
                                ? p.insetActive
                                : p.wellBg,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(
                              color: _quality == _sleepQualityLabels[i].$1
                                  ? p.borderStrong
                                  : p.border,
                            ),
                          ),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                '${_sleepQualityLabels[i].$1}',
                                style: OsTheme.mono(
                                  context,
                                  size: 16,
                                  weight: FontWeight.w600,
                                  color: _quality == _sleepQualityLabels[i].$1
                                      ? p.ink
                                      : p.inkSecondary,
                                ),
                              ),
                              const SizedBox(height: 3),
                              Text(
                                _sleepQualityLabels[i].$2,
                                style: TextStyle(
                                  fontSize: 10,
                                  color: _quality == _sleepQualityLabels[i].$1
                                      ? p.ink
                                      : p.inkDim,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                    if (i < _sleepQualityLabels.length - 1) const SizedBox(width: 6),
                  ],
                ],
              ),
              const SizedBox(height: 20),

              Row(
                children: [
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
                    onTap: () {
                      widget.controller.sleep.dismissWakePromptForNow();
                      Navigator.of(context).pop(false);
                    },
                    child: Text('Later', style: TextStyle(fontSize: 13, color: p.inkMuted)),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: PrimarySilverButton(
                      label: _quality == null ? 'Select quality to save' : 'Log Sleep ✓',
                      loading: _saving,
                      onPressed: _quality == null ? null : _save,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _wakeChip(
    BuildContext context,
    OsPalette p,
    String label,
    bool active,
    VoidCallback onTap, {
    IconData? icon,
  }) {
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 140),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
        decoration: BoxDecoration(
          color: active ? p.insetActive : p.wellBg,
          borderRadius: BorderRadius.circular(9),
          border: Border.all(color: active ? p.borderStrong : p.border),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              Icon(icon, size: 12.5, color: active ? p.ink : p.inkMuted),
              const SizedBox(width: 4),
            ],
            Text(
              label,
              style: OsTheme.mono(
                context,
                size: 11.5,
                weight: active ? FontWeight.w600 : FontWeight.w500,
                color: active ? p.ink : p.inkMuted,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Unified manual sleep editor sheet for editing a specific day's sleep log cleanly.
Future<void> showManualSleepEditorSheet(
  BuildContext context, {
  required String date,
  required DailyLog dailyLog,
  required Future<void> Function(Map<String, dynamic> patch) onSave,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _ManualSleepEditorSheet(
      date: date,
      dailyLog: dailyLog,
      onSave: onSave,
    ),
  );
}

class _ManualSleepEditorSheet extends StatefulWidget {
  const _ManualSleepEditorSheet({
    required this.date,
    required this.dailyLog,
    required this.onSave,
  });

  final String date;
  final DailyLog dailyLog;
  final Future<void> Function(Map<String, dynamic> patch) onSave;

  @override
  State<_ManualSleepEditorSheet> createState() => _ManualSleepEditorSheetState();
}

class _ManualSleepEditorSheetState extends State<_ManualSleepEditorSheet> {
  late TimeOfDay _bed;
  late TimeOfDay _wake;
  late int _quality;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final startDt = DailyOsDate.parseWallClockUtcToLocal(widget.dailyLog.sleepStart);
    final endDt = DailyOsDate.parseWallClockUtcToLocal(widget.dailyLog.sleepEnd);
    _bed = TimeOfDay(hour: startDt?.hour ?? 23, minute: startDt?.minute ?? 30);
    _wake = TimeOfDay(hour: endDt?.hour ?? 7, minute: endDt?.minute ?? 0);
    _quality = widget.dailyLog.sleepQuality ?? 4;
  }

  (DateTime, DateTime) _buildWindow() {
    final bedDate = _bed.hour >= 12 ? DailyOsDate.addDays(widget.date, -1) : widget.date;
    final bedParts = bedDate.split('-').map(int.parse).toList();
    final wakeParts = widget.date.split('-').map(int.parse).toList();
    final start = DateTime(bedParts[0], bedParts[1], bedParts[2], _bed.hour, _bed.minute);
    var end = DateTime(wakeParts[0], wakeParts[1], wakeParts[2], _wake.hour, _wake.minute);
    if (!end.isAfter(start)) {
      end = end.add(const Duration(days: 1));
    }
    return (start, end);
  }

  Future<void> _pickTime({required bool isBed}) async {
    final picked = await showTimePicker(
      context: context,
      helpText: isBed ? 'SELECT BEDTIME' : 'SELECT WAKE TIME',
      initialTime: isBed ? _bed : _wake,
    );
    if (picked == null || !mounted) return;
    setState(() {
      if (isBed) {
        _bed = picked;
      } else {
        _wake = picked;
      }
    });
  }

  Future<void> _commit() async {
    setState(() => _saving = true);
    try {
      final (start, end) = _buildWindow();
      await widget.onSave({
        'sleepStart': DailyOsDate.toWallClockUtcIso(start),
        'sleepEnd': DailyOsDate.toWallClockUtcIso(end),
        'sleepQuality': _quality,
      });
      if (mounted) Navigator.of(context).pop();
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final (start, end) = _buildWindow();
    final mins = end.difference(start).inMinutes;

    final mq = MediaQuery.of(context);
    final bottomSpace = math.max(mq.viewInsets.bottom, mq.viewPadding.bottom) + 16;

    return Padding(
      padding: EdgeInsets.only(
        bottom: bottomSpace,
        left: 12,
        right: 12,
      ),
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
                        SectionMonoLabel('Edit Sleep · ${DailyOsDate.readable(widget.date)}', color: p.inkMuted),
                        const SizedBox(height: 4),
                        Text(DailyOsDate.formatHm(mins), style: OsTheme.mono(context, size: 24, weight: FontWeight.w600)),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    onTap: () => Navigator.of(context).pop(),
                    child: Text('Close', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                  ),
                ],
              ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: CarvedWell(
                    padding: const EdgeInsets.all(12),
                    onTap: () => _pickTime(isBed: true),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const SectionMonoLabel('Bedtime'),
                        const SizedBox(height: 6),
                        Text(
                          DailyOsDate.formatLocalClock(start),
                          style: OsTheme.mono(context, size: 22, weight: FontWeight.w600),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: CarvedWell(
                    padding: const EdgeInsets.all(12),
                    onTap: () => _pickTime(isBed: false),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const SectionMonoLabel('Wake Time'),
                        const SizedBox(height: 6),
                        Text(
                          DailyOsDate.formatLocalClock(end),
                          style: OsTheme.mono(context, size: 22, weight: FontWeight.w600),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            const SectionMonoLabel('Sleep Quality'),
            const SizedBox(height: 8),
            Row(
              children: [
                for (var i = 0; i < _sleepQualityLabels.length; i++) ...[
                  Expanded(
                    child: GestureDetector(
                      onTap: () => setState(() => _quality = _sleepQualityLabels[i].$1),
                      child: Container(
                        padding: const EdgeInsets.symmetric(vertical: 9),
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: _quality == _sleepQualityLabels[i].$1 ? p.insetActive : p.wellBg,
                          borderRadius: BorderRadius.circular(9),
                          border: Border.all(
                            color: _quality == _sleepQualityLabels[i].$1 ? p.borderStrong : p.border,
                          ),
                        ),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              '${_sleepQualityLabels[i].$1}',
                              style: OsTheme.mono(
                                context,
                                size: 12,
                                weight: FontWeight.w600,
                                color: _quality == _sleepQualityLabels[i].$1 ? p.ink : p.inkMuted,
                              ),
                            ),
                            Text(
                              _sleepQualityLabels[i].$2,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: OsTheme.mono(
                                context,
                                size: 9,
                                color: _quality == _sleepQualityLabels[i].$1 ? p.inkSecondary : p.inkDim,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  if (i < _sleepQualityLabels.length - 1) const SizedBox(width: 5),
                ],
              ],
            ),
            const SizedBox(height: 18),
            PrimarySilverButton(
              label: 'Save Sleep Log',
              loading: _saving,
              onPressed: _commit,
            ),
          ],
        ),
        ),
      ),
    );
  }
}
