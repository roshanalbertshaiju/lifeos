import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../data/models/daily_os_models.dart';
import '../../../data/repositories/daily_os_repository.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

class TasksProjectsScreen extends StatefulWidget {
  const TasksProjectsScreen({super.key, required this.controller});

  final AppController controller;

  @override
  State<TasksProjectsScreen> createState() => _TasksProjectsScreenState();
}

class _TasksProjectsScreenState extends State<TasksProjectsScreen> {
  String _filter = 'today'; // today | inbox | upcoming | projects | list:<name>
  bool _showCompleted = false;
  String _targetPeriod = 'weekly';
  String? _expandedTaskId;
  String? _expandedProjectId;

  List<TaskItem> _tasks = [];
  List<String> _lists = ['Inbox', 'Work', 'Studies', 'Personal'];
  List<ProjectItem> _projects = [];
  List<TargetItem> _weeklyTargets = [];
  List<TargetItem> _monthlyTargets = [];
  bool _loading = true;
  int _loadedRev = -1;

  final _quickTaskCtrl = TextEditingController();
  final _targetCtrl = TextEditingController();
  final _subtaskCtrls = <String, TextEditingController>{};

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_onControllerChange);
    unawaited(_load());
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onControllerChange);
    _quickTaskCtrl.dispose();
    _targetCtrl.dispose();
    for (final c in _subtaskCtrls.values) {
      c.dispose();
    }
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
      final date = widget.controller.currentDate;
      final weekKey = DailyOsDate.isoWeekKey(date);
      final monthKey = DailyOsDate.monthKey(date);
      final results = await Future.wait([
        widget.controller.repo.getTasks(),
        widget.controller.repo.getProjects(),
        widget.controller.repo.getTargets(weekKey, monthKey),
      ]);
      if (!mounted) return;
      final tasksRes = results[0] as ({List<TaskItem> tasks, List<String> lists});
      final projRes = results[1] as List<ProjectItem>;
      final targetsRes = results[2] as ({List<TargetItem> weekly, List<TargetItem> monthly});
      _loadedRev = widget.controller.revision;
      setState(() {
        _tasks = tasksRes.tasks;
        _lists = tasksRes.lists;
        _projects = projRes;
        _weeklyTargets = targetsRes.weekly;
        _monthlyTargets = targetsRes.monthly;
        _expandedProjectId ??= projRes.firstOrNull?.id;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _createProjectDialog() async {
    final titleCtrl = TextEditingController();
    final catCtrl = TextEditingController(text: 'Work');
    final deadCtrl = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('New Project', style: OsTheme.display(ctx, size: 16)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            CarvedWell(
              child: TextField(
                controller: titleCtrl,
                autofocus: true,
                decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: 'Project title'),
              ),
            ),
            const SizedBox(height: 8),
            CarvedWell(
              child: TextField(
                controller: catCtrl,
                decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: 'Category'),
              ),
            ),
            const SizedBox(height: 8),
            CarvedWell(
              child: TextField(
                controller: deadCtrl,
                decoration: const InputDecoration(border: InputBorder.none, isDense: true, hintText: 'Deadline (YYYY-MM-DD, optional)'),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          PrimarySilverButton(label: 'Create', compact: true, onPressed: () => Navigator.pop(ctx, true)),
        ],
      ),
    );

    final title = titleCtrl.text.trim();
    final cat = catCtrl.text.trim();
    final dead = deadCtrl.text.trim();
    titleCtrl.dispose();
    catCtrl.dispose();
    deadCtrl.dispose();

    if (ok == true && title.isNotEmpty) {
      await widget.controller.repo.createProject({
        'title': title,
        'category': cat.isEmpty ? 'Work' : cat,
        'deadline': dead.isEmpty ? null : dead,
      });
      widget.controller.bumpRevision();
      await _load(silent: true);
    }
  }

  Future<void> _optimisticUpdateTask(TaskItem task, Map<String, dynamic> patch) async {
    HapticFeedback.selectionClick();
    final prevTasks = _tasks;
    final prevProjects = _projects;
    setState(() {
      _tasks = _tasks.map((t) {
        if (t.id != task.id) return t;
        return t.copyWith(
          status: patch['status'] as String?,
          isTop3: patch['isTop3'] as bool?,
          scheduledDate: patch.containsKey('scheduledDate') ? patch['scheduledDate'] as String? : null,
          clearScheduledDate: patch.containsKey('scheduledDate') && patch['scheduledDate'] == null,
        );
      }).toList();
      _projects = _projects.map((p) {
        if (!p.tasks.any((t) => t.id == task.id)) return p;
        final nextTasks = p.tasks.map((t) {
          if (t.id != task.id) return t;
          return t.copyWith(
            status: patch['status'] as String?,
            isTop3: patch['isTop3'] as bool?,
            scheduledDate: patch.containsKey('scheduledDate') ? patch['scheduledDate'] as String? : null,
            clearScheduledDate: patch.containsKey('scheduledDate') && patch['scheduledDate'] == null,
          );
        }).toList();
        return p.copyWith(
          tasks: nextTasks,
          doneTasks: nextTasks.where((t) => t.isDone).length,
        );
      }).toList();
    });
    try {
      await widget.controller.repo.updateTask(task.id, patch);
      widget.controller.bumpRevision();
    } catch (e) {
      if (mounted) {
        setState(() {
          _tasks = prevTasks;
          _projects = prevProjects;
        });
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
      }
    }
  }

  Future<void> _optimisticDeleteTask(String taskId) async {
    HapticFeedback.selectionClick();
    final prevTasks = _tasks;
    setState(() {
      _tasks = _tasks.where((t) => t.id != taskId && t.parentId != taskId).toList();
    });
    try {
      await widget.controller.repo.deleteTask(taskId);
      widget.controller.bumpRevision();
    } catch (_) {
      if (mounted) setState(() => _tasks = prevTasks);
    }
  }

  Future<void> _optimisticToggleTarget(TargetItem target) async {
    HapticFeedback.selectionClick();
    final nextVal = !target.completed;
    final prevW = _weeklyTargets;
    final prevM = _monthlyTargets;
    setState(() {
      _weeklyTargets = _weeklyTargets
          .map((t) => t.id == target.id ? t.copyWith(completed: nextVal) : t)
          .toList();
      _monthlyTargets = _monthlyTargets
          .map((t) => t.id == target.id ? t.copyWith(completed: nextVal) : t)
          .toList();
    });
    try {
      await widget.controller.repo.updateTarget(target.id, nextVal);
    } catch (_) {
      if (mounted) {
        setState(() {
          _weeklyTargets = prevW;
          _monthlyTargets = prevM;
        });
      }
    }
  }

  Future<void> _optimisticDeleteTarget(String targetId) async {
    HapticFeedback.selectionClick();
    final prevW = _weeklyTargets;
    final prevM = _monthlyTargets;
    setState(() {
      _weeklyTargets = _weeklyTargets.where((t) => t.id != targetId).toList();
      _monthlyTargets = _monthlyTargets.where((t) => t.id != targetId).toList();
    });
    try {
      await widget.controller.repo.deleteTarget(targetId);
    } catch (_) {
      if (mounted) {
        setState(() {
          _weeklyTargets = prevW;
          _monthlyTargets = prevM;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final date = widget.controller.currentDate;
    final weekKey = DailyOsDate.isoWeekKey(date);
    final monthKey = DailyOsDate.monthKey(date);

    final subtasksByParent = <String, List<TaskItem>>{};
    for (final t in _tasks) {
      if (t.parentId != null) {
        subtasksByParent.putIfAbsent(t.parentId!, () => []).add(t);
      }
    }
    final topTasks = _tasks.where((t) => t.parentId == null).toList();
    final filteredTasks = topTasks.where((t) {
      if (!_showCompleted && t.isDone) return false;
      if (_filter == 'inbox') return t.listName == 'Inbox' && t.scheduledDate == null;
      if (_filter == 'today') {
        return t.scheduledDate == date ||
            (t.scheduledDate != null && t.scheduledDate!.compareTo(date) < 0 && !t.isDone);
      }
      if (_filter == 'upcoming') {
        return t.scheduledDate != null && t.scheduledDate!.compareTo(date) > 0;
      }
      if (_filter.startsWith('list:')) {
        return t.listName == _filter.substring(5);
      }
      return false;
    }).toList()
      ..sort((a, b) => a.position.compareTo(b.position));

    final filterChips = <(String, String)>[
      ('today', 'Today'),
      ('inbox', 'Inbox'),
      ('upcoming', 'Upcoming'),
      ('projects', 'Projects (${_projects.where((pr) => pr.status != 'done').length})'),
      for (final l in _lists) ('list:$l', l),
    ];

    final activeTargets = _targetPeriod == 'weekly' ? _weeklyTargets : _monthlyTargets;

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
                  const SectionMonoLabel('Works to Do'),
                  const SizedBox(height: 2),
                  Text('Tasks & Projects', style: OsTheme.display(context, size: 20)),
                ],
              ),
              if (_filter == 'projects')
                PrimarySilverButton(
                  label: 'New Project',
                  icon: Icons.add_rounded,
                  compact: true,
                  onPressed: _createProjectDialog,
                )
              else
                CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                  borderColor: _showCompleted ? p.borderStrong : null,
                  onTap: () => setState(() => _showCompleted = !_showCompleted),
                  child: Text(
                    _showCompleted ? 'Hide Done' : 'Show Done',
                    style: TextStyle(fontSize: 12, color: _showCompleted ? p.ink : p.inkMuted),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 14),

          // Horizontal Filter Chips
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: filterChips.map((chip) {
                final active = _filter == chip.$1;
                return Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: GestureDetector(
                    onTap: () => setState(() => _filter = chip.$1),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 140),
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                      decoration: BoxDecoration(
                        color: active ? p.insetActive : p.wellBg,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: active ? p.borderStrong : p.border),
                      ),
                      child: Text(
                        chip.$2,
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: active ? FontWeight.w600 : FontWeight.w400,
                          color: active ? p.ink : p.inkMuted,
                        ),
                      ),
                    ),
                  ),
                );
              }).toList(),
            ),
          ),
          const SizedBox(height: 14),

          if (_loading)
            const Padding(
              padding: EdgeInsets.all(40),
              child: Center(child: CircularProgressIndicator(strokeWidth: 1.8)),
            )
          else if (_filter == 'projects')
            _buildProjectsSection(context, date, p)
          else ...[
            // Main Tasks Card
            ObsidianCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                    child: Row(
                      children: [
                        Icon(Icons.add_rounded, size: 17, color: p.inkDim),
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
                              final parsed = parseQuickTask(raw, date);
                              final defaultList = _filter.startsWith('list:')
                                  ? _filter.substring(5)
                                  : parsed.listName;
                              await widget.controller.repo.createTask({
                                'title': parsed.title,
                                'listName': defaultList,
                                'scheduledDate': parsed.scheduledDate ?? (_filter == 'today' ? date : null),
                                'isTop3': parsed.isTop3,
                              });
                              _quickTaskCtrl.clear();
                              widget.controller.bumpRevision();
                              await _load(silent: true);
                            },
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (filteredTasks.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 20),
                      child: Text(
                        'No tasks in this view.',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 12.5, color: p.inkDim),
                      ),
                    )
                  else
                    for (final task in filteredTasks)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: _buildTaskRow(
                          context,
                          task,
                          subtasksByParent[task.id] ?? const [],
                          date,
                          p,
                        ),
                      ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            // Weekly / Monthly Targets Box (Plane 2B: Quiet)
            ObsidianCard(
              variant: ObsidianSurfaceVariant.quiet,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const SectionMonoLabel('Targets'),
                      CarvedWell(
                        padding: const EdgeInsets.all(2),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            for (final tab in [
                              ('weekly', weekKey.substring(5)),
                              ('monthly', monthKey),
                            ])
                              GestureDetector(
                                onTap: () => setState(() => _targetPeriod = tab.$1),
                                child: Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                                  decoration: BoxDecoration(
                                    color: _targetPeriod == tab.$1 ? p.insetActive : Colors.transparent,
                                    borderRadius: BorderRadius.circular(7),
                                  ),
                                  child: Text(
                                    tab.$2,
                                    style: OsTheme.mono(
                                      context,
                                      size: 11,
                                      color: _targetPeriod == tab.$1 ? p.ink : p.inkMuted,
                                    ),
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  for (final target in activeTargets)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: ShadowRowCard(
                        settled: target.completed,
                        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
                        onTap: () => unawaited(_optimisticToggleTarget(target)),
                        child: Row(
                          children: [
                            MonochromeCheckbox(checked: target.completed, size: 16),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                target.title,
                                style: TextStyle(
                                  fontSize: 13,
                                  color: target.completed ? p.inkDim : p.inkSecondary,
                                  decoration: target.completed ? TextDecoration.lineThrough : null,
                                ),
                              ),
                            ),
                            GestureDetector(
                              onTap: () => unawaited(_optimisticDeleteTarget(target.id)),
                              child: Icon(Icons.delete_outline_rounded, size: 15, color: p.inkDim),
                            ),
                          ],
                        ),
                      ),
                    ),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    child: TextField(
                      controller: _targetCtrl,
                      style: TextStyle(fontSize: 13, color: p.ink),
                      decoration: InputDecoration(
                        border: InputBorder.none,
                        isDense: true,
                        hintText: 'Add $_targetPeriod target...',
                        hintStyle: TextStyle(fontSize: 13, color: p.inkDim),
                      ),
                      onSubmitted: (v) async {
                        if (v.trim().isEmpty) return;
                        await widget.controller.repo.createTarget({
                          'title': v.trim(),
                          'periodType': _targetPeriod,
                          'periodKey': _targetPeriod == 'weekly' ? weekKey : monthKey,
                        });
                        _targetCtrl.clear();
                        await _load(silent: true);
                      },
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildTaskRow(
    BuildContext context,
    TaskItem task,
    List<TaskItem> subtasks,
    String date,
    OsPalette p,
  ) {
    final expanded = _expandedTaskId == task.id;
    final doneSubs = subtasks.where((s) => s.isDone).length;
    final subCtrl = _subtaskCtrls.putIfAbsent(task.id, TextEditingController.new);

    return ShadowRowCard(
      settled: task.isDone,
      highlighted: expanded,
      padding: EdgeInsets.zero,
      child: Column(
        children: [
          InkWell(
            borderRadius: BorderRadius.circular(10),
            onTap: () => unawaited(_optimisticUpdateTask(task, {'status': task.isDone ? 'todo' : 'done'})),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              child: Row(
                children: [
                  MonochromeCheckbox(checked: task.isDone, circular: true, size: 17),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          task.title,
                          style: TextStyle(
                            fontSize: 13.5,
                            fontWeight: task.isDone ? FontWeight.w400 : FontWeight.w500,
                            color: task.isDone ? p.inkDim : p.ink,
                            decoration: task.isDone ? TextDecoration.lineThrough : null,
                          ),
                        ),
                        if (task.dueDate != null || subtasks.isNotEmpty) ...[
                          const SizedBox(height: 3),
                          Row(
                            children: [
                              if (subtasks.isNotEmpty)
                                Padding(
                                  padding: const EdgeInsets.only(right: 8),
                                  child: Text(
                                    '$doneSubs/${subtasks.length} steps',
                                    style: OsTheme.mono(context, size: 10.5, color: p.inkMuted),
                                  ),
                                ),
                              if (task.dueDate != null)
                                Text(
                                  'due ${task.dueDate!.substring(5)}',
                                  style: OsTheme.mono(context, size: 10.5, color: p.inkSecondary),
                                ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                  if (!task.isDone) ...[
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      icon: Icon(
                        task.isTop3 ? Icons.star_rounded : Icons.star_border_rounded,
                        size: 16,
                        color: task.isTop3 ? p.ink : p.inkMuted,
                      ),
                      onPressed: () => unawaited(
                        _optimisticUpdateTask(task, {
                          'isTop3': !task.isTop3,
                          'scheduledDate': task.scheduledDate ?? date,
                        }),
                      ),
                    ),
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      icon: Icon(Icons.play_arrow_rounded, size: 18, color: p.inkSecondary),
                      onPressed: () => widget.controller.startFocus(
                        taskId: task.id,
                        projectId: task.projectId,
                        label: task.title,
                      ),
                    ),
                  ],
                  IconButton(
                    visualDensity: VisualDensity.compact,
                    icon: Icon(
                      expanded ? Icons.keyboard_arrow_up_rounded : Icons.keyboard_arrow_down_rounded,
                      size: 18,
                      color: p.inkMuted,
                    ),
                    onPressed: () => setState(() => _expandedTaskId = expanded ? null : task.id),
                  ),
                ],
              ),
            ),
          ),
          if (expanded)
            Container(
              padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
              decoration: BoxDecoration(border: Border(top: BorderSide(color: p.borderSubtle))),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final s in subtasks)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: CarvedWell(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                        onTap: () => unawaited(_optimisticUpdateTask(s, {'status': s.isDone ? 'todo' : 'done'})),
                        child: Row(
                          children: [
                            MonochromeCheckbox(checked: s.isDone, size: 15),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                s.title,
                                style: TextStyle(
                                  fontSize: 12.5,
                                  color: s.isDone ? p.inkDim : p.inkSecondary,
                                  decoration: s.isDone ? TextDecoration.lineThrough : null,
                                ),
                              ),
                            ),
                            GestureDetector(
                              onTap: () => unawaited(_optimisticDeleteTask(s.id)),
                              child: Icon(Icons.close_rounded, size: 14, color: p.inkDim),
                            ),
                          ],
                        ),
                      ),
                    ),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    child: TextField(
                      controller: subCtrl,
                      style: TextStyle(fontSize: 12.5, color: p.ink),
                      decoration: InputDecoration(
                        border: InputBorder.none,
                        isDense: true,
                        hintText: '+ Add subtask...',
                        hintStyle: TextStyle(fontSize: 12.5, color: p.inkDim),
                      ),
                      onSubmitted: (v) async {
                        if (v.trim().isEmpty) return;
                        await widget.controller.repo.createTask({
                          'title': v.trim(),
                          'listName': task.listName,
                          'parentId': task.id,
                        });
                        subCtrl.clear();
                        await _load(silent: true);
                      },
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.end,
                    children: [
                      CarvedWell(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                        onTap: () => unawaited(_optimisticDeleteTask(task.id)),
                        child: Text('Delete Task', style: TextStyle(fontSize: 12, color: p.inkMuted)),
                      ),
                    ],
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildProjectsSection(BuildContext context, String date, OsPalette p) {
    if (_projects.isEmpty) {
      return ObsidianCard(
        variant: ObsidianSurfaceVariant.quiet,
        child: Center(
          child: Text('No projects yet. Tap New Project to start one.', style: TextStyle(fontSize: 13, color: p.inkDim)),
        ),
      );
    }

    return Column(
      children: _projects.map((proj) {
        final expanded = _expandedProjectId == proj.id;
        final pct = proj.totalTasks > 0 ? proj.doneTasks / proj.totalTasks : 0.0;
        final daysLeft = proj.deadline != null ? DailyOsDate.diffDays(date, proj.deadline!) : null;
        final stepCtrl = _subtaskCtrls.putIfAbsent('proj:${proj.id}', TextEditingController.new);

        return Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: ObsidianCard(
            variant: expanded ? ObsidianSurfaceVariant.raised : ObsidianSurfaceVariant.standard,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                GestureDetector(
                  onTap: () => setState(() => _expandedProjectId = expanded ? null : proj.id),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(proj.title, style: OsTheme.display(context, size: 15.5)),
                            const SizedBox(height: 4),
                            Wrap(
                              spacing: 6,
                              children: [
                                Text(proj.category, style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                                if (daysLeft != null)
                                  Text(
                                    daysLeft < 0
                                        ? '· ${daysLeft.abs()}d overdue'
                                        : daysLeft == 0
                                            ? '· Due today'
                                            : '· ${daysLeft}d left',
                                    style: OsTheme.mono(
                                      context,
                                      size: 11,
                                      color: daysLeft <= 5 ? p.ink : p.inkMuted,
                                    ),
                                  ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      Icon(
                        expanded ? Icons.keyboard_arrow_up_rounded : Icons.keyboard_arrow_down_rounded,
                        color: p.inkMuted,
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('${proj.doneTasks}/${proj.totalTasks} steps', style: OsTheme.mono(context, size: 11, color: p.inkDim)),
                    Text('${(pct * 100).round()}%', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                  ],
                ),
                const SizedBox(height: 6),
                MonochromeProgressBar(value: pct, height: 5),
                if (expanded) ...[
                  const SizedBox(height: 14),
                  for (final t in proj.tasks)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 7),
                      child: ShadowRowCard(
                        settled: t.isDone,
                        onTap: () => unawaited(_optimisticUpdateTask(t, {'status': t.isDone ? 'todo' : 'done'})),
                        child: Row(
                          children: [
                            MonochromeCheckbox(checked: t.isDone, circular: true, size: 16),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                t.title,
                                style: TextStyle(
                                  fontSize: 13,
                                  color: t.isDone ? p.inkDim : p.ink,
                                  decoration: t.isDone ? TextDecoration.lineThrough : null,
                                ),
                              ),
                            ),
                            if (!t.isDone)
                              CarvedWell(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                borderColor: t.scheduledDate == date ? p.borderStrong : null,
                                onTap: () => unawaited(
                                  _optimisticUpdateTask(t, {
                                    'scheduledDate': t.scheduledDate == date ? null : date,
                                  }),
                                ),
                                child: Text(
                                  t.scheduledDate == date ? 'Today ✓' : 'Today',
                                  style: OsTheme.mono(
                                    context,
                                    size: 10.5,
                                    color: t.scheduledDate == date ? p.ink : p.inkMuted,
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    child: TextField(
                      controller: stepCtrl,
                      style: TextStyle(fontSize: 13, color: p.ink),
                      decoration: InputDecoration(
                        border: InputBorder.none,
                        isDense: true,
                        hintText: '+ Add project step...',
                        hintStyle: TextStyle(fontSize: 13, color: p.inkDim),
                      ),
                      onSubmitted: (v) async {
                        if (v.trim().isEmpty) return;
                        await widget.controller.repo.createTask({
                          'title': v.trim(),
                          'listName': proj.category,
                          'projectId': proj.id,
                          'scheduledDate': null,
                        });
                        stepCtrl.clear();
                        widget.controller.bumpRevision();
                        await _load(silent: true);
                      },
                    ),
                  ),
                ],
              ],
            ),
          ),
        );
      }).toList(),
    );
  }
}
