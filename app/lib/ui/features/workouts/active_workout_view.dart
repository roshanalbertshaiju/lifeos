import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../data/models/daily_os_models.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

class ActiveWorkoutView extends StatefulWidget {
  const ActiveWorkoutView({
    super.key,
    required this.controller,
    required this.workout,
    required this.exercises,
    required this.ghosts,
    required this.weightUnit,
    required this.onFinished,
    required this.onDiscarded,
  });

  final AppController controller;
  final ActiveWorkout workout;
  final List<ExerciseItem> exercises;
  final Map<String, List<GhostSet>> ghosts;
  final String weightUnit;
  final ValueChanged<WorkoutFinishSummary> onFinished;
  final VoidCallback onDiscarded;

  @override
  State<ActiveWorkoutView> createState() => _ActiveWorkoutViewState();
}

class _ActiveWorkoutViewState extends State<ActiveWorkoutView> {
  late List<WorkoutSetItem> _sets;
  late final TextEditingController _bwCtrl;
  late final TextEditingController _notesCtrl;
  bool _finishing = false;

  // Isolated rest timer notifier so 1-second ticks NEVER rebuild the exercise list
  final ValueNotifier<({int left, int total})> _restState = ValueNotifier((left: 0, total: 90));
  Timer? _restTimer;

  // Per-set debounce timers so typing weight/reps doesn't fire an API call per keystroke
  final Map<String, Timer> _setDebounceTimers = {};
  final Map<String, WorkoutSetItem> _pendingSets = {};

  @override
  void initState() {
    super.initState();
    _sets = List<WorkoutSetItem>.from(widget.workout.sets);
    _bwCtrl = TextEditingController(text: widget.workout.bodyweightKg?.toString() ?? '');
    _notesCtrl = TextEditingController(text: widget.workout.notes);
  }

  @override
  void dispose() {
    _restTimer?.cancel();
    _restState.dispose();
    for (final t in _setDebounceTimers.values) {
      t.cancel();
    }
    _setDebounceTimers.clear();
    if (_pendingSets.isNotEmpty) {
      final toFlush = _pendingSets.values.toList();
      _pendingSets.clear();
      for (final s in toFlush) {
        unawaited(
          widget.controller.repo
              .upsertWorkoutSet(widget.workout.id, {
                'id': s.id,
                'exerciseId': s.exerciseId,
                'exerciseOrder': s.exerciseOrder,
                'setNo': s.setNo,
                'supersetGroup': s.supersetGroup,
                'weightKg': s.weightKg,
                'reps': s.reps,
                'durationSec': s.durationSec,
                'tag': s.tag,
                'completed': s.completed,
              })
              .catchError((_) {}),
        );
      }
    }
    _bwCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  void _startRest(int sec) {
    _restTimer?.cancel();
    final dur = sec.clamp(5, 600);
    _restState.value = (left: dur, total: dur);
    unawaited(widget.controller.signals.scheduleWorkoutRestTimer(dur));
    _restTimer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      final cur = _restState.value;
      if (cur.left <= 1) {
        t.cancel();
        HapticFeedback.mediumImpact();
        _restState.value = (left: 0, total: cur.total);
      } else {
        _restState.value = (left: cur.left - 1, total: cur.total);
      }
    });
  }

  void _nudgeRest(int delta) {
    final cur = _restState.value;
    final next = cur.left + delta;
    if (next <= 0) {
      _restTimer?.cancel();
      _restState.value = (left: 0, total: cur.total);
      unawaited(widget.controller.signals.scheduleWorkoutRestTimer(0));
    } else {
      _restState.value = (
        left: next,
        total: next > cur.total ? next : cur.total,
      );
      unawaited(widget.controller.signals.scheduleWorkoutRestTimer(next));
    }
  }

  Future<void> _sendSetToApi(WorkoutSetItem next) {
    return widget.controller.repo.upsertWorkoutSet(widget.workout.id, {
      'id': next.id,
      'exerciseId': next.exerciseId,
      'exerciseOrder': next.exerciseOrder,
      'setNo': next.setNo,
      'supersetGroup': next.supersetGroup,
      'weightKg': next.weightKg,
      'reps': next.reps,
      'durationSec': next.durationSec,
      'tag': next.tag,
      'completed': next.completed,
    });
  }

  Future<void> _flushPendingSets() async {
    final jobs = <Future<void>>[];
    for (final entry in _setDebounceTimers.entries) {
      entry.value.cancel();
      final payload = _pendingSets.remove(entry.key);
      if (payload != null) jobs.add(_sendSetToApi(payload));
    }
    _setDebounceTimers.clear();
    if (jobs.isNotEmpty) await Future.wait(jobs);
  }

  void _updateSetDebounced(WorkoutSetItem next) {
    // Mutate in-memory list immediately without forcing a full rebuild on every keystroke
    final idx = _sets.indexWhere((s) => s.id == next.id);
    if (idx != -1) _sets[idx] = next;
    _pendingSets[next.id] = next;
    _setDebounceTimers[next.id]?.cancel();
    _setDebounceTimers[next.id] = Timer(const Duration(milliseconds: 350), () {
      _setDebounceTimers.remove(next.id);
      final latest = _pendingSets.remove(next.id);
      if (latest != null) unawaited(_sendSetToApi(latest));
    });
  }

  Future<void> _persistSet(WorkoutSetItem next) async {
    _setDebounceTimers.remove(next.id)?.cancel();
    _pendingSets.remove(next.id);
    setState(() {
      final idx = _sets.indexWhere((s) => s.id == next.id);
      if (idx == -1) {
        _sets.add(next);
      } else {
        _sets[idx] = next;
      }
    });
    await _sendSetToApi(next);
  }

  String _fmtGhost(GhostSet? g, String type) {
    if (g == null) return '—';
    if (type == 'timed') return g.durationSec != null ? '${g.durationSec}s' : '—';
    if (type == 'bodyweight') return g.reps != null ? '${g.reps} reps' : '—';
    return '${g.weightKg ?? 0}×${g.reps ?? 0}';
  }

  Future<void> _toggleComplete(WorkoutSetItem s, GhostSet? ghost, ExerciseItem? ex) async {
    HapticFeedback.lightImpact();
    // Always read the latest in-memory set (including any debounced weight/reps edits)
    final latest = _sets.firstWhere((item) => item.id == s.id, orElse: () => s);
    final nextCompleted = !latest.completed;
    var weight = latest.weightKg;
    var reps = latest.reps;
    var dur = latest.durationSec;

    if (nextCompleted && ghost != null) {
      if (ex?.type == 'timed') {
        dur ??= ghost.durationSec;
      } else if (ex?.type == 'bodyweight') {
        reps ??= ghost.reps;
      } else {
        weight ??= ghost.weightKg;
        reps ??= ghost.reps;
      }
    }

    await _persistSet(
      latest.copyWith(weightKg: weight, reps: reps, durationSec: dur, completed: nextCompleted),
    );
    if (!mounted) return;
    if (nextCompleted) {
      _startRest(ex?.defaultRestSec ?? 90);
    }
  }

  Future<void> _addSet(String exerciseId, int order, List<WorkoutSetItem> existing) async {
    final last = existing.isNotEmpty ? existing.last : null;
    final id = 'set-${DateTime.now().microsecondsSinceEpoch}';
    final next = WorkoutSetItem(
      id: id,
      workoutId: widget.workout.id,
      exerciseId: exerciseId,
      exerciseOrder: order,
      setNo: (last?.setNo ?? 0) + 1,
      supersetGroup: last?.supersetGroup,
      weightKg: last?.weightKg,
      reps: last?.reps,
      durationSec: last?.durationSec,
      tag: 'working',
      completed: false,
    );
    await _persistSet(next);
  }

  Future<void> _finish() async {
    if (_finishing) return;
    setState(() => _finishing = true);
    try {
      await _flushPendingSets();
      final bw = double.tryParse(_bwCtrl.text.trim());
      final summary = await widget.controller.repo.finishWorkout(widget.workout.id, {
        'bodyweightKg': bw,
        'notes': _notesCtrl.text,
      });
      _restTimer?.cancel();
      widget.controller.bumpRevision();
      if (mounted) {
        widget.onFinished(summary);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.maybeOf(context)?.showSnackBar(
          SnackBar(content: Text('Could not finish workout: ${e.toString().replaceFirst('Exception: ', '')}')),
        );
      }
    } finally {
      if (mounted) setState(() => _finishing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final exMap = {for (final e in widget.exercises) e.id: e};

    final sorted = [..._sets]
      ..sort((a, b) {
        final cmp = a.exerciseOrder.compareTo(b.exerciseOrder);
        return cmp != 0 ? cmp : a.setNo.compareTo(b.setNo);
      });

    final blocks = <({String exerciseId, int order, List<WorkoutSetItem> sets})>[];
    for (final s in sorted) {
      final idx = blocks.indexWhere((b) => b.order == s.exerciseOrder && b.exerciseId == s.exerciseId);
      if (idx == -1) {
        blocks.add((exerciseId: s.exerciseId, order: s.exerciseOrder, sets: [s]));
      } else {
        blocks[idx].sets.add(s);
      }
    }

    final doneCount = _sets.where((s) => s.completed).length;
    final pct = _sets.isNotEmpty ? doneCount / _sets.length : 0.0;

    return Stack(
      children: [
        ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 140),
          children: [
            ObsidianCard(
              variant: ObsidianSurfaceVariant.raised,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Row(
                        children: [
                          Container(
                            width: 8,
                            height: 8,
                            decoration: BoxDecoration(shape: BoxShape.circle, color: p.signal),
                          ),
                          const SizedBox(width: 8),
                          const SectionMonoLabel('Active Session'),
                        ],
                      ),
                      Row(
                        children: [
                          CarvedWell(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                            onTap: () async {
                              await widget.controller.repo.deleteWorkout(widget.workout.id);
                              widget.onDiscarded();
                            },
                            child: Text('Discard', style: TextStyle(fontSize: 12, color: p.inkMuted)),
                          ),
                          const SizedBox(width: 8),
                          PrimarySilverButton(
                            label: 'Finish',
                            icon: Icons.emoji_events_outlined,
                            compact: true,
                            loading: _finishing,
                            onPressed: _finish,
                          ),
                        ],
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(
                    '${widget.workout.date} · $doneCount/${_sets.length} sets logged',
                    style: OsTheme.display(context, size: 17),
                  ),
                  const SizedBox(height: 10),
                  MonochromeProgressBar(value: pct, height: 5),
                  const SizedBox(height: 10),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
                    child: Row(
                      children: [
                        Text('BW (${widget.weightUnit})', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                        const SizedBox(width: 8),
                        Expanded(
                          child: TextField(
                            controller: _bwCtrl,
                            keyboardType: const TextInputType.numberWithOptions(decimal: true),
                            style: OsTheme.mono(context, size: 13, weight: FontWeight.w600),
                            decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: '74.0'),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            for (final block in blocks) ...[
              Builder(
                builder: (_) {
                  final ex = exMap[block.exerciseId];
                  final type = ex?.type ?? 'weighted';
                  final exGhosts = widget.ghosts[block.exerciseId] ?? const <GhostSet>[];
                  var workIdx = 0;

                  return Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: ObsidianCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(ex?.name ?? 'Exercise', style: OsTheme.display(context, size: 15)),
                                    Text(
                                      '${ex?.muscleGroup ?? ''} · rest ${ex?.defaultRestSec ?? 90}s',
                                      style: OsTheme.mono(context, size: 11, color: p.inkDim),
                                    ),
                                  ],
                                ),
                              ),
                              CarvedWell(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                                onTap: () => _addSet(block.exerciseId, block.order, block.sets),
                                child: Text('+ Set', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          for (final s in block.sets) ...[
                            Builder(
                              builder: (_) {
                                final ghost = s.tag == 'warmup'
                                    ? null
                                    : (workIdx < exGhosts.length ? exGhosts[workIdx++] : null);
                                return Padding(
                                  padding: const EdgeInsets.only(bottom: 7),
                                  child: ShadowRowCard(
                                    settled: s.completed,
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                    child: Row(
                                      children: [
                                        SizedBox(
                                          width: 46,
                                          child: Row(
                                            children: [
                                              Text(
                                                '${s.setNo}',
                                                style: OsTheme.mono(
                                                  context,
                                                  size: 12,
                                                  color: s.completed ? p.inkDim : p.inkSecondary,
                                                ),
                                              ),
                                              const SizedBox(width: 4),
                                              GestureDetector(
                                                onTap: () {
                                                  const order = ['working', 'warmup', 'failure'];
                                                  final next = order[(order.indexOf(s.tag) + 1) % 3];
                                                  unawaited(_persistSet(s.copyWith(tag: next)));
                                                },
                                                child: CarvedWell(
                                                  padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                                                  child: Text(
                                                    s.tag == 'warmup' ? 'W' : s.tag == 'failure' ? 'F' : '●',
                                                    style: OsTheme.mono(context, size: 10, color: p.inkSecondary),
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                        SizedBox(
                                          width: 58,
                                          child: Text(
                                            _fmtGhost(ghost, type),
                                            overflow: TextOverflow.ellipsis,
                                            style: OsTheme.mono(context, size: 11, color: p.inkDim),
                                          ),
                                        ),
                                        if (type == 'timed' || type == 'bodyweight')
                                          Expanded(
                                            child: CarvedWell(
                                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                              child: TextFormField(
                                                key: ValueKey('${s.id}-single-${s.completed}'),
                                                initialValue: type == 'timed'
                                                    ? (s.durationSec?.toString() ?? '')
                                                    : (s.reps?.toString() ?? ''),
                                                keyboardType: TextInputType.number,
                                                style: OsTheme.mono(context, size: 13, weight: FontWeight.w600),
                                                decoration: InputDecoration(
                                                  border: InputBorder.none,
                                                  isDense: true,
                                                  hintText: type == 'timed' ? 'sec' : 'reps',
                                                  hintStyle: OsTheme.mono(context, size: 12, color: p.inkDim),
                                                ),
                                                onChanged: (v) {
                                                  final n = int.tryParse(v.trim());
                                                  final latest = _sets.firstWhere((item) => item.id == s.id, orElse: () => s);
                                                  if (type == 'timed') {
                                                    _updateSetDebounced(latest.copyWith(durationSec: n, clearDuration: n == null));
                                                  } else {
                                                    _updateSetDebounced(latest.copyWith(reps: n, clearReps: n == null));
                                                  }
                                                },
                                              ),
                                            ),
                                          )
                                        else ...[
                                          Expanded(
                                            child: CarvedWell(
                                              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 4),
                                              child: TextFormField(
                                                key: ValueKey('${s.id}-w-${s.completed}'),
                                                initialValue: s.weightKg?.toString() ?? '',
                                                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                                style: OsTheme.mono(context, size: 13, weight: FontWeight.w600),
                                                decoration: InputDecoration(
                                                  border: InputBorder.none,
                                                  isDense: true,
                                                  hintText: ghost?.weightKg?.toString() ?? widget.weightUnit,
                                                  hintStyle: OsTheme.mono(context, size: 11.5, color: p.inkDim),
                                                ),
                                                onChanged: (v) {
                                                  final n = double.tryParse(v.trim());
                                                  final latest = _sets.firstWhere((item) => item.id == s.id, orElse: () => s);
                                                  _updateSetDebounced(latest.copyWith(weightKg: n, clearWeight: n == null));
                                                },
                                              ),
                                            ),
                                          ),
                                          const SizedBox(width: 6),
                                          Expanded(
                                            child: CarvedWell(
                                              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 4),
                                              child: TextFormField(
                                                key: ValueKey('${s.id}-r-${s.completed}'),
                                                initialValue: s.reps?.toString() ?? '',
                                                keyboardType: TextInputType.number,
                                                style: OsTheme.mono(context, size: 13, weight: FontWeight.w600),
                                                decoration: InputDecoration(
                                                  border: InputBorder.none,
                                                  isDense: true,
                                                  hintText: ghost?.reps?.toString() ?? 'reps',
                                                  hintStyle: OsTheme.mono(context, size: 11.5, color: p.inkDim),
                                                ),
                                                onChanged: (v) {
                                                  final n = int.tryParse(v.trim());
                                                  final latest = _sets.firstWhere((item) => item.id == s.id, orElse: () => s);
                                                  _updateSetDebounced(latest.copyWith(reps: n, clearReps: n == null));
                                                },
                                              ),
                                            ),
                                          ),
                                        ],
                                        const SizedBox(width: 8),
                                        GestureDetector(
                                          onTap: () => _toggleComplete(s, ghost, ex),
                                          child: Container(
                                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                            decoration: BoxDecoration(
                                              color: s.completed ? p.wellBg : p.insetActive,
                                              borderRadius: BorderRadius.circular(8),
                                              border: Border.all(color: p.borderStrong),
                                            ),
                                            child: s.completed
                                                ? Icon(Icons.check_rounded, size: 14, color: p.inkSecondary)
                                                : Text('Log', style: OsTheme.mono(context, size: 11, color: p.ink)),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                );
                              },
                            ),
                          ],
                        ],
                      ),
                    ),
                  );
                },
              ),
            ],

            // Add Exercise Dropdown + Notes
            ObsidianCard(
              variant: ObsidianSurfaceVariant.quiet,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  DropdownButtonFormField<String>(
                    initialValue: null,
                    hint: Text('+ Add exercise to session...', style: TextStyle(fontSize: 13, color: p.inkMuted)),
                    decoration: const InputDecoration(border: InputBorder.none, isDense: true),
                    items: widget.exercises
                        .map((e) => DropdownMenuItem(value: e.id, child: Text('${e.name} (${e.muscleGroup})')))
                        .toList(),
                    onChanged: (exId) {
                      if (exId == null) return;
                      final nextOrder = blocks.isEmpty ? 0 : blocks.last.order + 1;
                      unawaited(_addSet(exId, nextOrder, const []));
                    },
                  ),
                  const SizedBox(height: 10),
                  CarvedWell(
                    padding: const EdgeInsets.all(10),
                    child: TextField(
                      controller: _notesCtrl,
                      maxLines: 2,
                      style: OsTheme.mono(context, size: 12),
                      decoration: InputDecoration(
                        border: InputBorder.none,
                        isDense: true,
                        hintText: 'Session notes...',
                        hintStyle: OsTheme.mono(context, size: 12, color: p.inkDim),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),

        // Floating Rest Timer Pill (isolated leaf — ticks NEVER rebuild exercise list)
        ValueListenableBuilder<({int left, int total})>(
          valueListenable: _restState,
          builder: (context, rest, _) {
            if (rest.left <= 0) return const SizedBox.shrink();
            final restPct = rest.total > 0 ? (rest.left / rest.total).clamp(0.0, 1.0) : 0.0;
            return Positioned(
              left: 16,
              right: 16,
              bottom: 72,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(14),
                child: Stack(
                  children: [
                    ObsidianCard(
                      variant: ObsidianSurfaceVariant.raised,
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      radius: 14,
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Row(
                            children: [
                              Container(
                                width: 7,
                                height: 7,
                                decoration: BoxDecoration(shape: BoxShape.circle, color: p.signal),
                              ),
                              const SizedBox(width: 8),
                              Text('Rest', style: TextStyle(fontSize: 12.5, color: p.inkMuted)),
                              const SizedBox(width: 8),
                              Text(
                                formatTimerClock(rest.left),
                                style: OsTheme.mono(context, size: 16, weight: FontWeight.w600),
                              ),
                            ],
                          ),
                          Row(
                            children: [
                              CarvedWell(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                                onTap: () => _nudgeRest(-15),
                                child: Text('-15s', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                              ),
                              const SizedBox(width: 6),
                              CarvedWell(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                                onTap: () => _nudgeRest(15),
                                child: Text('+15s', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                              ),
                              const SizedBox(width: 6),
                              PrimarySilverButton(
                                label: 'Skip',
                                compact: true,
                                onPressed: () {
                                  _restTimer?.cancel();
                                  _restState.value = (left: 0, total: rest.total);
                                },
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    Positioned(
                      top: 0,
                      left: 0,
                      right: 0,
                      child: MonochromeProgressBar(value: restPct, height: 2.5),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
      ],
    );
  }
}
