import 'dart:async';
import 'package:flutter/material.dart';
import '../../../data/models/daily_os_models.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import 'active_workout_view.dart';

class WorkoutScreen extends StatefulWidget {
  const WorkoutScreen({super.key, required this.controller});

  final AppController controller;

  @override
  State<WorkoutScreen> createState() => _WorkoutScreenState();
}

class _WorkoutScreenState extends State<WorkoutScreen> {
  WorkoutsOverview? _overview;
  String _weightUnit = 'kg';
  WorkoutFinishSummary? _summary;
  bool _loading = true;
  int _loadedRev = -1;

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_onControllerChange);
    unawaited(_load());
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onControllerChange);
    super.dispose();
  }

  void _onControllerChange() {
    if (widget.controller.revision != _loadedRev) {
      unawaited(_load(silent: true));
    }
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent) setState(() => _loading = true);
    try {
      final results = await Future.wait([
        widget.controller.repo.getWorkoutsOverview(),
        widget.controller.repo.getSettings(),
      ]);
      if (!mounted) return;
      _loadedRev = widget.controller.revision;
      setState(() {
        _overview = results[0] as WorkoutsOverview;
        _weightUnit = (results[1] as UserSettings).weightUnit;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _startWorkout({String? templateId}) async {
    await widget.controller.repo.startWorkout(
      date: widget.controller.currentDate,
      templateId: templateId,
    );
    await _load(silent: true);
  }

  Future<void> _newExerciseDialog() async {
    final nameCtrl = TextEditingController();
    final muscleCtrl = TextEditingController(text: 'Chest');
    final restCtrl = TextEditingController(text: '90');
    var type = 'weighted';

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModal) => AlertDialog(
          title: Text('New Exercise', style: OsTheme.display(ctx, size: 16)),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              CarvedWell(
                child: TextField(
                  controller: nameCtrl,
                  autofocus: true,
                  decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: 'Exercise name'),
                ),
              ),
              const SizedBox(height: 8),
              CarvedWell(
                child: TextField(
                  controller: muscleCtrl,
                  decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: 'Muscle group'),
                ),
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: type,
                decoration: const InputDecoration(border: InputBorder.none, isDense: true),
                items: const [
                  DropdownMenuItem(value: 'weighted', child: Text('Weighted')),
                  DropdownMenuItem(value: 'weighted_bw', child: Text('Weighted Bodyweight')),
                  DropdownMenuItem(value: 'bodyweight', child: Text('Bodyweight')),
                  DropdownMenuItem(value: 'timed', child: Text('Timed (sec)')),
                ],
                onChanged: (v) => setModal(() => type = v ?? 'weighted'),
              ),
              const SizedBox(height: 8),
              CarvedWell(
                child: TextField(
                  controller: restCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: 'Default rest (sec)'),
                ),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            PrimarySilverButton(label: 'Save', compact: true, onPressed: () => Navigator.pop(ctx, true)),
          ],
        ),
      ),
    );

    final name = nameCtrl.text.trim();
    final muscle = muscleCtrl.text.trim();
    final rest = (int.tryParse(restCtrl.text.trim()) ?? 90).clamp(15, 600);
    nameCtrl.dispose();
    muscleCtrl.dispose();
    restCtrl.dispose();

    if (ok == true && name.isNotEmpty) {
      await widget.controller.repo.createExercise({
        'name': name,
        'muscleGroup': muscle.isEmpty ? 'Other' : muscle,
        'type': type,
        'defaultRestSec': rest,
      });
      await _load(silent: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);

    if (_loading && _overview == null) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 1.8));
    }

    final data = _overview;
    if (data == null) {
      return Center(
        child: PrimarySilverButton(label: 'Retry', compact: true, onPressed: _load),
      );
    }

    if (data.activeWorkout != null) {
      return ActiveWorkoutView(
        controller: widget.controller,
        workout: data.activeWorkout!,
        exercises: data.exercises,
        ghosts: data.ghosts,
        weightUnit: _weightUnit,
        onFinished: (summary) {
          widget.controller.markWorkoutLoggedToday(widget.controller.currentDate);
          unawaited(widget.controller.signals.scheduleWorkoutRestTimer(0));
          setState(() => _summary = summary);
          unawaited(_load(silent: true));
        },
        onDiscarded: () {
          unawaited(widget.controller.signals.scheduleWorkoutRestTimer(0));
          unawaited(_load(silent: true));
        },
      );
    }

    final exMap = {for (final e in data.exercises) e.id: e};

    return RefreshIndicator(
      color: p.signal,
      backgroundColor: p.tileRaisedBottom,
      onRefresh: () => _load(silent: true),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 110),
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const SectionMonoLabel('Training · Offline-Safe'),
                  const SizedBox(height: 2),
                  Text('Workout Tracker', style: OsTheme.display(context, size: 20)),
                ],
              ),
              Row(
                children: [
                  CarvedWell(
                    padding: const EdgeInsets.all(8),
                    onTap: _newExerciseDialog,
                    child: Icon(Icons.add_rounded, size: 17, color: p.inkMuted),
                  ),
                  const SizedBox(width: 8),
                  PrimarySilverButton(
                    label: 'Blank',
                    icon: Icons.play_arrow_rounded,
                    compact: true,
                    onPressed: () => _startWorkout(),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 16),

          if (_summary != null) ...[
            ObsidianCard(
              variant: ObsidianSurfaceVariant.raised,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text('Session Complete', style: OsTheme.display(context, size: 15.5)),
                      CarvedWell(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        onTap: () => setState(() => _summary = null),
                        child: Text('Dismiss', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(child: _statBox(context, 'Duration', '${_summary!.durationMins}m')),
                      const SizedBox(width: 8),
                      Expanded(child: _statBox(context, 'Sets', '${_summary!.totalSets}')),
                      const SizedBox(width: 8),
                      Expanded(child: _statBox(context, 'Volume', '${_summary!.totalVolumeKg.round()} $_weightUnit')),
                    ],
                  ),
                  if (_summary!.prsHit.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    SectionMonoLabel('New PRs (${_summary!.prsHit.length})'),
                    const SizedBox(height: 6),
                    for (final pr in _summary!.prsHit)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: CarvedWell(
                          borderColor: p.borderStrong,
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Text(
                                  pr.exerciseName,
                                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500, color: p.ink),
                                ),
                              ),
                              Text(
                                pr.prTypes.join(' · ').toUpperCase(),
                                style: OsTheme.mono(context, size: 10.5, color: p.inkSecondary),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 16),
          ],

          const SectionMonoLabel('Start From Template'),
          const SizedBox(height: 10),
          for (final tpl in data.templates)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: ObsidianCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            Icon(Icons.fitness_center_rounded, size: 16, color: p.inkSecondary),
                            const SizedBox(width: 8),
                            Text(tpl.name, style: OsTheme.display(context, size: 15.5)),
                          ],
                        ),
                        Text(
                          tpl.lastPerformed != null ? 'Last ${tpl.lastPerformed!.substring(5)}' : 'Ready',
                          style: OsTheme.mono(context, size: 11, color: p.inkDim),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    for (final exRef in tpl.exercises)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              exMap[exRef.exerciseId]?.name ?? 'Exercise',
                              style: TextStyle(fontSize: 13, color: p.inkMuted),
                            ),
                            Text(
                              '${exRef.defaultSets} sets',
                              style: OsTheme.mono(context, size: 11, color: p.inkDim),
                            ),
                          ],
                        ),
                      ),
                    const SizedBox(height: 12),
                    ShadowRowCard(
                      highlighted: true,
                      onTap: () => _startWorkout(templateId: tpl.id),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(Icons.play_arrow_rounded, size: 16, color: p.ink),
                          const SizedBox(width: 6),
                          Text(
                            'Start ${tpl.name}',
                            style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: p.ink),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),

          const SizedBox(height: 6),
          SectionMonoLabel('Recent Sessions (${data.recentSessions.length})'),
          const SizedBox(height: 10),
          if (data.recentSessions.isEmpty)
            ObsidianCard(
              variant: ObsidianSurfaceVariant.quiet,
              child: Center(
                child: Text('No completed sessions yet.', style: TextStyle(fontSize: 12.5, color: p.inkDim)),
              ),
            )
          else
            for (final s in data.recentSessions)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: ObsidianCard(
                  variant: ObsidianSurfaceVariant.quiet,
                  padding: const EdgeInsets.all(14),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Text(s.templateName, style: OsTheme.display(context, size: 14.5)),
                              if (s.prCount > 0) ...[
                                const SizedBox(width: 8),
                                CarvedWell(
                                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                  borderColor: p.borderStrong,
                                  child: Text('${s.prCount} PR', style: OsTheme.mono(context, size: 10)),
                                ),
                              ],
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${s.date} · ${s.durationMins ?? '—'}m · ${s.setCount} sets',
                            style: OsTheme.mono(context, size: 11, color: p.inkMuted),
                          ),
                        ],
                      ),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Text(
                            '${s.totalVolumeKg.round()} $_weightUnit',
                            style: OsTheme.mono(context, size: 14, weight: FontWeight.w600),
                          ),
                          Text('volume', style: OsTheme.mono(context, size: 10, color: p.inkDim)),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
        ],
      ),
    );
  }

  Widget _statBox(BuildContext context, String label, String value) {
    return CarvedWell(
      padding: const EdgeInsets.all(10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SectionMonoLabel(label),
          const SizedBox(height: 4),
          Text(value, style: OsTheme.mono(context, size: 16, weight: FontWeight.w600)),
        ],
      ),
    );
  }
}
