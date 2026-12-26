import 'dart:async';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../../data/models/daily_os_models.dart';
import '../../../data/services/gemini_live_service.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

class LiveActionBadge {
  const LiveActionBadge({required this.id, required this.ok, required this.summary});
  final String id;
  final bool ok;
  final String summary;
}

class LiveTalkPanel extends StatefulWidget {
  const LiveTalkPanel({
    super.key,
    required this.controller,
    required this.liveModel,
    required this.availableVoices,
    this.ritualMode = 'freeform',
    required this.chatHistory,
    required this.onContextSynced,
    required this.onTranscriptCommit,
    required this.onClose,
  });

  final AppController controller;
  final String liveModel;
  final List<String> availableVoices;
  final String ritualMode;
  final List<Map<String, String>> chatHistory;
  final void Function(CoachContextSummary summary) onContextSynced;
  final void Function(List<LiveVoiceTurn> turns) onTranscriptCommit;
  final VoidCallback onClose;

  @override
  State<LiveTalkPanel> createState() => _LiveTalkPanelState();
}

class _LiveTalkPanelState extends State<LiveTalkPanel> {
  static const _prefVoice = 'daily_os_live_voice';
  static const _barWeights = [0.38, 0.62, 0.84, 0.96, 1.0, 0.96, 0.84, 0.62, 0.38];
  static const _mutatingTools = {
    'create_task',
    'update_task',
    'delete_task',
    'create_habit',
    'log_habit',
    'delete_habit',
    'create_target',
    'seal_day_shutdown',
  };
  static const _allowedServerTools = {
    'list_tasks',
    'create_task',
    'update_task',
    'delete_task',
    'create_habit',
    'log_habit',
    'delete_habit',
    'create_target',
    'seal_day_shutdown',
    'get_daily_os_details',
  };
  static const _ritualKickoffs = {
    'morning_brief': 'Start my 60-second morning brief now.',
    'evening_shutdown': 'Start my 60-second evening shutdown ritual now.',
    'weekly_reset': 'Start my 2-minute weekly reset ritual now.',
  };

  final _nudgeCtrl = TextEditingController();
  final _transcriptScroll = ScrollController();

  GeminiLiveService? _service;
  Timer? _clockTimer;

  String _voice = 'Kore';
  LiveVoiceState _state = LiveVoiceState.idle;
  String _connectStage = 'Connecting mic & live channel…';
  bool _muted = false;
  bool _ecoMicGate = true;
  bool _micStreaming = false;
  bool _awaitingConfirm = false;
  double _inputLevel = 0;
  double _outputLevel = 0;
  String _userCaption = '';
  String _assistantCaption = '';
  String? _notice;
  String? _error;
  int _elapsedSec = 0;
  int _attemptSeq = 0;

  final List<LiveVoiceTurn> _turns = [];
  final Set<String> _committedTurnIds = {};
  final List<LiveActionBadge> _actions = [];

  bool get _isActive =>
      _state == LiveVoiceState.listening ||
      _state == LiveVoiceState.speaking ||
      _state == LiveVoiceState.muted;

  bool get _isConnecting => _state == LiveVoiceState.connecting;

  @override
  void initState() {
    super.initState();
    unawaited(_initAndStart());
  }

  Future<void> _initAndStart() async {
    final voices = widget.availableVoices.isNotEmpty
        ? widget.availableVoices
        : CoachStatus.defaultVoices;
    try {
      final prefs = await SharedPreferences.getInstance();
      final saved = prefs.getString(_prefVoice);
      if (saved != null && voices.contains(saved)) {
        _voice = saved;
      } else {
        _voice = voices.first;
      }
    } catch (_) {
      _voice = voices.first;
    }
    if (mounted) {
      setState(() {});
      unawaited(_startSession(_voice));
    }
  }

  @override
  void dispose() {
    _attemptSeq++;
    _clockTimer?.cancel();
    final svc = _service;
    _service = null;
    if (svc != null) {
      unawaited(svc.disconnect().catchError((_) {}));
    }
    // Never synchronously call parent setState() during dispose (widget tree is locked)
    final fresh = _turns.where((t) => !_committedTurnIds.contains(t.id)).toList();
    if (fresh.isNotEmpty) {
      for (final t in fresh) {
        _committedTurnIds.add(t.id);
      }
      WidgetsBinding.instance.addPostFrameCallback((_) {
        widget.onTranscriptCommit(fresh);
      });
    }
    _nudgeCtrl.dispose();
    _transcriptScroll.dispose();
    super.dispose();
  }

  void _commitNewTurns() {
    final fresh = _turns.where((t) => !_committedTurnIds.contains(t.id)).toList();
    if (fresh.isEmpty) return;
    for (final t in fresh) {
      _committedTurnIds.add(t.id);
    }
    widget.onTranscriptCommit(fresh);
  }

  void _startElapsedTimer() {
    _clockTimer?.cancel();
    _clockTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted || !_isActive) return;
      setState(() => _elapsedSec++);
    });
  }

  Future<void> _startSession(String selectedVoice) async {
    final seq = ++_attemptSeq;
    _clockTimer?.cancel();
    await _service?.disconnect();
    _service = null;

    if (!mounted) return;
    setState(() {
      _error = null;
      _notice = null;
      _muted = false;
      _micStreaming = false;
      _userCaption = '';
      _assistantCaption = '';
      _elapsedSec = 0;
      _connectStage = 'Connecting mic & live channel…';
      _state = LiveVoiceState.connecting;
    });

    final service = GeminiLiveService(
      onStateChange: (next) {
        if (!mounted || seq != _attemptSeq) return;
        setState(() {
          _state = next;
          if (next == LiveVoiceState.muted) _muted = true;
          if (next == LiveVoiceState.listening) _muted = false;
        });
        if (next == LiveVoiceState.listening) {
          _startElapsedTimer();
        } else if (next == LiveVoiceState.closed || next == LiveVoiceState.error) {
          _clockTimer?.cancel();
          _commitNewTurns();
        }
      },
      onLevels: (inp, out) {
        if (!mounted || seq != _attemptSeq) return;
        setState(() {
          _inputLevel = inp;
          _outputLevel = out;
        });
      },
      onCaptions: (u, a) {
        if (!mounted || seq != _attemptSeq) return;
        setState(() {
          _userCaption = u;
          _assistantCaption = a;
        });
        _scrollTranscript();
      },
      onTurn: (turn) {
        if (!mounted || seq != _attemptSeq) return;
        setState(() => _turns.add(turn));
        _scrollTranscript();
      },
      onStreamingChange: (streaming) {
        if (!mounted || seq != _attemptSeq) return;
        setState(() => _micStreaming = streaming);
      },
      onToolCall: _handleToolCall,
      onAutoHangup: () {
        if (!mounted || seq != _attemptSeq) return;
        _commitNewTurns();
        widget.onClose();
      },
      onNotice: (msg) {
        if (!mounted || seq != _attemptSeq) return;
        setState(() => _notice = msg);
      },
      onError: (msg) {
        if (!mounted || seq != _attemptSeq) return;
        setState(() => _error = msg);
      },
    );
    service.setEcoMicGate(_ecoMicGate);
    _service = service;

    try {
      final tokenFuture = widget.controller.repo.createCoachLiveToken(
        date: widget.controller.currentDate,
        voice: selectedVoice,
        ritualMode: widget.ritualMode,
        history: widget.chatHistory.length > 4
            ? widget.chatHistory.sublist(widget.chatHistory.length - 4)
            : widget.chatHistory,
      );
      await Future.wait([service.prepareAudio(), tokenFuture]);
      final tokenRes = await tokenFuture;

      if (!mounted || seq != _attemptSeq) {
        await service.disconnect();
        return;
      }
      widget.onContextSynced(tokenRes.contextSummary);
      setState(() => _connectStage = 'Opening live voice stream…');

      await service.connect(
        token: tokenRes.token,
        model: tokenRes.model,
        apiVersion: tokenRes.apiVersion,
      );
      if (!mounted || seq != _attemptSeq) {
        await service.disconnect();
        return;
      }
      final kickoff = _ritualKickoffs[widget.ritualMode];
      if (kickoff != null) {
        service.sendText(kickoff);
      }
    } catch (e) {
      try {
        await service.disconnect();
      } catch (_) {}
      if (!mounted || seq != _attemptSeq) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _state = LiveVoiceState.error;
      });
    }
  }

  Future<Map<String, dynamic>> _handleToolCall(LiveVoiceToolCall call) async {
    if (call.name == 'end_call') {
      if (mounted) {
        setState(() {
          _notice = 'Ending call…';
          _actions.add(LiveActionBadge(id: call.id, ok: true, summary: 'Ending voice call'));
        });
      }
      _service?.scheduleHangupAfterTurn();
      return {
        'ok': true,
        'status': 'ending_call',
        'instruction': 'Say a very brief friendly goodbye (2 to 4 words) and stop.',
      };
    }

    if (!_allowedServerTools.contains(call.name)) {
      return {'ok': false, 'error': 'Unsupported tool: ${call.name}'};
    }

    var effectiveArgs = Map<String, dynamic>.from(call.args);
    if (_mutatingTools.contains(call.name)) {
      final wasMuted = _service?.isMuted ?? false;
      if (!wasMuted) _service?.setMuted(true);
      if (mounted) setState(() => _awaitingConfirm = true);

      final edited = mounted
          ? await _showConfirmActionDialog(call.name, effectiveArgs)
          : null;

      if (mounted) setState(() => _awaitingConfirm = false);
      if (!wasMuted) _service?.setMuted(false);

      if (edited == null) {
        if (mounted) {
          setState(() {
            _actions.add(
              LiveActionBadge(id: call.id, ok: false, summary: 'Cancelled by you'),
            );
          });
        }
        return {
          'ok': false,
          'cancelledByUser': true,
          'message': 'User rejected this change in the confirmation window. Ask what they meant.',
        };
      }
      effectiveArgs = edited;
    }

    final res = await widget.controller.repo.executeCoachTool(
      name: call.name,
      args: effectiveArgs,
      date: widget.controller.currentDate,
    );

    if (res.mutatedTasks) {
      if (call.name == 'seal_day_shutdown' && res.ok) {
        unawaited(widget.controller.signals.markShutdownSealed(widget.controller.currentDate));
      }
      widget.controller.bumpRevision();
    }

    if (mounted && (res.mutatedTasks || !res.ok)) {
      setState(() {
        _actions.add(LiveActionBadge(id: call.id, ok: res.ok, summary: res.summary));
      });
    }

    return res.result;
  }

  Future<Map<String, dynamic>?> _showConfirmActionDialog(
    String tool,
    Map<String, dynamic> rawArgs,
  ) async {
    final titleCtrl = TextEditingController(text: (rawArgs['title'] ?? '').toString());
    final taskTitleCtrl = TextEditingController(
      text: (rawArgs['taskTitle'] ?? rawArgs['taskId'] ?? '').toString(),
    );
    final newTitleCtrl = TextEditingController(text: (rawArgs['newTitle'] ?? '').toString());
    final schedCtrl = TextEditingController(
      text: (rawArgs['scheduledDate'] ?? (tool == 'create_task' ? 'today' : '')).toString(),
    );
    var listName = (rawArgs['listName'] ?? (tool == 'create_task' ? 'Inbox' : '')).toString();
    const allowedStatuses = ['', 'done', 'todo', 'dropped'];
    final rawStatus = (rawArgs['status'] ?? '').toString();
    var status = allowedStatuses.contains(rawStatus) ? rawStatus : '';
    var top3Mode = rawArgs['isTop3'] is bool
        ? ((rawArgs['isTop3'] as bool) ? 'true' : 'false')
        : (tool == 'create_task' ? 'false' : 'keep');

    final habitNameCtrl = TextEditingController(
      text: (rawArgs['habitName'] ?? rawArgs['name'] ?? '').toString(),
    );
    final habitGroupCtrl = TextEditingController(
      text: (rawArgs['groupName'] ?? 'Supplements').toString(),
    );
    var habitType = rawArgs['type'] == 'numeric' ? 'numeric' : 'binary';
    var habitCompleted = rawArgs['completed'] != false;
    var targetPeriodType = rawArgs['periodType'] == 'monthly' ? 'monthly' : 'weekly';
    final winCtrl = TextEditingController(text: (rawArgs['reflectionWin'] ?? '').toString());
    final blockerCtrl = TextEditingController(text: (rawArgs['reflectionBlocker'] ?? '').toString());
    final nextCtrl = TextEditingController(text: (rawArgs['reflectionNext'] ?? '').toString());

    const listOptions = ['Inbox', 'Work', 'Studies', 'Personal'];
    const habitGroups = ['Supplements', 'Morning', 'Core', 'Daily'];

    final badgeLabel = switch (tool) {
      'create_task' => 'CREATE TASK',
      'update_task' => 'MODIFY TASK',
      'delete_task' => 'DELETE TASK',
      'create_habit' => 'ADD HABIT',
      'log_habit' => 'LOG HABIT',
      'create_target' => 'ADD TARGET',
      'seal_day_shutdown' => 'SEAL SHUTDOWN',
      _ => 'REMOVE HABIT',
    };

    final approved = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModal) {
          final p = OsPalette.of(ctx);
          return AlertDialog(
            title: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(badgeLabel, style: OsTheme.mono(ctx, size: 10.5, color: p.inkDim)),
                const SizedBox(height: 4),
                Text('Confirm what Coach heard', style: OsTheme.display(ctx, size: 16)),
              ],
            ),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Edit any misheard details before applying to Daily OS.',
                    style: TextStyle(fontSize: 12, color: p.inkMuted),
                  ),
                  const SizedBox(height: 12),
                  if (tool == 'create_task') ...[
                    CarvedWell(
                      child: TextField(
                        controller: titleCtrl,
                        autofocus: true,
                        decoration: const InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: 'Task title',
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        for (final opt in listOptions)
                          CarvedWell(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                            radius: 8,
                            borderColor: listName == opt ? p.borderStrong : null,
                            onTap: () => setModal(() => listName = opt),
                            child: Text(
                              opt,
                              style: OsTheme.mono(
                                ctx,
                                size: 11,
                                color: listName == opt ? p.ink : p.inkMuted,
                              ),
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    CarvedWell(
                      child: TextField(
                        controller: schedCtrl,
                        decoration: const InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: 'today, tomorrow, backlog',
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    CarvedWell(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                      borderColor: top3Mode == 'true' ? p.borderStrong : null,
                      onTap: () => setModal(() => top3Mode = top3Mode == 'true' ? 'false' : 'true'),
                      child: Text(
                        top3Mode == 'true' ? 'Daily Top 3: Pinned' : 'Pin to Daily Top 3',
                        style: OsTheme.mono(
                          ctx,
                          size: 11,
                          color: top3Mode == 'true' ? p.ink : p.inkMuted,
                        ),
                      ),
                    ),
                  ] else if (tool == 'update_task') ...[
                    CarvedWell(
                      child: TextField(
                        controller: taskTitleCtrl,
                        decoration: const InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: 'Target task',
                        ),
                      ),
                    ),
                    if (newTitleCtrl.text.isNotEmpty || rawArgs.containsKey('newTitle')) ...[
                      const SizedBox(height: 8),
                      CarvedWell(
                        child: TextField(
                          controller: newTitleCtrl,
                          decoration: const InputDecoration(
                            border: InputBorder.none,
                            isDense: true,
                            hintText: 'Rename to',
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 8),
                    DropdownButtonFormField<String>(
                      initialValue: status,
                      decoration: const InputDecoration(border: InputBorder.none, isDense: true),
                      items: const [
                        DropdownMenuItem(value: '', child: Text('Status: No change')),
                        DropdownMenuItem(value: 'done', child: Text('Status: Mark Done')),
                        DropdownMenuItem(value: 'todo', child: Text('Status: Mark To Do')),
                        DropdownMenuItem(value: 'dropped', child: Text('Status: Drop')),
                      ],
                      onChanged: (v) => setModal(() => status = v ?? ''),
                    ),
                    const SizedBox(height: 8),
                    CarvedWell(
                      child: TextField(
                        controller: schedCtrl,
                        decoration: const InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: 'Schedule (leave empty for no change)',
                        ),
                      ),
                    ),
                  ] else if (tool == 'delete_task') ...[
                    CarvedWell(
                      child: TextField(
                        controller: taskTitleCtrl,
                        decoration: const InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: 'Task to delete',
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'This permanently deletes the task from Daily OS.',
                      style: TextStyle(fontSize: 12, color: p.inkMuted),
                    ),
                  ] else if (tool == 'create_habit') ...[
                    CarvedWell(
                      child: TextField(
                        controller: habitNameCtrl,
                        autofocus: true,
                        decoration: const InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: 'Habit or supplement name',
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        for (final g in habitGroups)
                          CarvedWell(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                            radius: 8,
                            borderColor: habitGroupCtrl.text.trim().toLowerCase() == g.toLowerCase()
                                ? p.borderStrong
                                : null,
                            onTap: () => setModal(() => habitGroupCtrl.text = g),
                            child: Text(
                              g,
                              style: OsTheme.mono(
                                ctx,
                                size: 11,
                                color: habitGroupCtrl.text.trim().toLowerCase() == g.toLowerCase()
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
                        controller: habitGroupCtrl,
                        onChanged: (_) => setModal(() {}),
                        decoration: const InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: 'Group',
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    DropdownButtonFormField<String>(
                      initialValue: habitType,
                      decoration: const InputDecoration(border: InputBorder.none, isDense: true),
                      items: const [
                        DropdownMenuItem(value: 'binary', child: Text('1-Tap Check')),
                        DropdownMenuItem(value: 'numeric', child: Text('Numeric Counter')),
                      ],
                      onChanged: (v) => setModal(() => habitType = v ?? 'binary'),
                    ),
                  ] else if (tool == 'log_habit') ...[
                    CarvedWell(
                      child: TextField(
                        controller: habitNameCtrl,
                        decoration: const InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: 'Habit / supplement name',
                        ),
                      ),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: CarvedWell(
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            borderColor: habitCompleted ? p.borderStrong : null,
                            onTap: () => setModal(() => habitCompleted = true),
                            child: Center(
                              child: Text(
                                'Check Off',
                                style: OsTheme.mono(
                                  ctx,
                                  size: 11,
                                  color: habitCompleted ? p.ink : p.inkMuted,
                                ),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: CarvedWell(
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            borderColor: !habitCompleted ? p.borderStrong : null,
                            onTap: () => setModal(() => habitCompleted = false),
                            child: Center(
                              child: Text(
                                'Uncheck',
                                style: OsTheme.mono(
                                  ctx,
                                  size: 11,
                                  color: !habitCompleted ? p.ink : p.inkMuted,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ] else if (tool == 'delete_habit') ...[
                    CarvedWell(
                      child: TextField(
                        controller: habitNameCtrl,
                        decoration: const InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: 'Habit / supplement to remove',
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'Removes from Habit Stacks while preserving past history.',
                      style: TextStyle(fontSize: 12, color: p.inkMuted),
                    ),
                  ],
                  if (tool == 'create_target') ...[
                    CarvedWell(
                      child: TextField(
                        controller: titleCtrl,
                        autofocus: true,
                        decoration: const InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: 'Target outcome',
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        for (final pt in const ['weekly', 'monthly']) ...[
                          Expanded(
                            child: CarvedWell(
                              padding: const EdgeInsets.symmetric(vertical: 8),
                              borderColor: targetPeriodType == pt ? p.borderStrong : null,
                              onTap: () => setModal(() => targetPeriodType = pt),
                              child: Text(
                                pt == 'weekly' ? 'Weekly' : 'Monthly',
                                textAlign: TextAlign.center,
                                style: OsTheme.mono(
                                  ctx,
                                  size: 11.5,
                                  color: targetPeriodType == pt ? p.ink : p.inkMuted,
                                ),
                              ),
                            ),
                          ),
                          if (pt == 'weekly') const SizedBox(width: 8),
                        ],
                      ],
                    ),
                  ],
                  if (tool == 'seal_day_shutdown') ...[
                    CarvedWell(
                      child: TextField(
                        controller: winCtrl,
                        decoration: const InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: "Today's win (optional)",
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    CarvedWell(
                      child: TextField(
                        controller: blockerCtrl,
                        decoration: const InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: 'Main blocker (optional)',
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    CarvedWell(
                      child: TextField(
                        controller: nextCtrl,
                        decoration: const InputDecoration(
                          border: InputBorder.none,
                          isDense: true,
                          hintText: "Tomorrow's first move (optional)",
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Reject'),
              ),
              PrimarySilverButton(
                label: tool.startsWith('delete_') ? 'Confirm Remove' : 'Confirm',
                compact: true,
                onPressed: () => Navigator.pop(ctx, true),
              ),
            ],
          );
        },
      ),
    );

    final out = Map<String, dynamic>.from(rawArgs);
    if (approved == true) {
      if (tool == 'create_task') {
        out['title'] = titleCtrl.text.trim();
        out['listName'] = listName.isEmpty ? 'Inbox' : listName;
        out['scheduledDate'] = schedCtrl.text.trim().isEmpty ? 'today' : schedCtrl.text.trim();
        out['isTop3'] = top3Mode == 'true';
      } else if (tool == 'update_task') {
        final nextTitle = taskTitleCtrl.text.trim();
        if (nextTitle.isNotEmpty) {
          if (nextTitle != (rawArgs['taskTitle'] ?? '').toString().trim()) {
            out.remove('taskId');
          }
          out['taskTitle'] = nextTitle;
        }
        if (newTitleCtrl.text.trim().isNotEmpty) {
          out['newTitle'] = newTitleCtrl.text.trim();
        } else {
          out.remove('newTitle');
        }
        if (status.isNotEmpty) {
          out['status'] = status;
        } else {
          out.remove('status');
        }
        if (schedCtrl.text.trim().isNotEmpty) {
          out['scheduledDate'] = schedCtrl.text.trim();
        } else {
          out.remove('scheduledDate');
        }
      } else if (tool == 'delete_task') {
        final nextTitle = taskTitleCtrl.text.trim();
        if (nextTitle.isNotEmpty) {
          if (nextTitle != (rawArgs['taskTitle'] ?? '').toString().trim()) {
            out.remove('taskId');
          }
          out['taskTitle'] = nextTitle;
        }
      } else if (tool == 'create_habit') {
        out['name'] = habitNameCtrl.text.trim();
        out['groupName'] = habitGroupCtrl.text.trim().isEmpty ? 'Daily' : habitGroupCtrl.text.trim();
        out['type'] = habitType;
      } else if (tool == 'log_habit') {
        final nextName = habitNameCtrl.text.trim();
        if (nextName != (rawArgs['habitName'] ?? rawArgs['name'] ?? '').toString().trim()) {
          out.remove('habitId');
        }
        out['habitName'] = nextName;
        out['completed'] = habitCompleted;
        if (!habitCompleted) out.remove('value');
      } else if (tool == 'delete_habit') {
        final nextName = habitNameCtrl.text.trim();
        if (nextName != (rawArgs['habitName'] ?? rawArgs['name'] ?? '').toString().trim()) {
          out.remove('habitId');
        }
        out['habitName'] = nextName;
      } else if (tool == 'create_target') {
        out['title'] = titleCtrl.text.trim();
        out['periodType'] = targetPeriodType;
      } else if (tool == 'seal_day_shutdown') {
        out['date'] = (rawArgs['date'] ?? 'today').toString();
        if (winCtrl.text.trim().isNotEmpty) out['reflectionWin'] = winCtrl.text.trim();
        if (blockerCtrl.text.trim().isNotEmpty) out['reflectionBlocker'] = blockerCtrl.text.trim();
        if (nextCtrl.text.trim().isNotEmpty) out['reflectionNext'] = nextCtrl.text.trim();
      }
    }

    titleCtrl.dispose();
    taskTitleCtrl.dispose();
    newTitleCtrl.dispose();
    schedCtrl.dispose();
    habitNameCtrl.dispose();
    habitGroupCtrl.dispose();
    winCtrl.dispose();
    blockerCtrl.dispose();
    nextCtrl.dispose();

    return approved == true ? out : null;
  }

  void _scrollTranscript() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_transcriptScroll.hasClients) {
        _transcriptScroll.animateTo(
          _transcriptScroll.position.maxScrollExtent,
          duration: const Duration(milliseconds: 180),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Future<void> _selectVoice(String nextVoice) async {
    setState(() => _voice = nextVoice);
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_prefVoice, nextVoice);
    } catch (_) {}
    if (_isActive || _isConnecting) {
      await _startSession(nextVoice);
    }
  }

  void _endAndClose() {
    _attemptSeq++;
    _clockTimer?.cancel();
    unawaited(_service?.disconnect());
    _service = null;
    _commitNewTurns();
    widget.onClose();
  }

  String _formatClock(int totalSec) {
    final m = totalSec ~/ 60;
    final s = totalSec % 60;
    return '${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final voices = widget.availableVoices.isNotEmpty
        ? widget.availableVoices
        : CoachStatus.defaultVoices;
    final activeLevel = _state == LiveVoiceState.speaking
        ? _outputLevel.clamp(0.18, 1.0)
        : (_state == LiveVoiceState.listening ? _inputLevel.clamp(0.06, 1.0) : 0.0);

    final statusLabel = _awaitingConfirm
        ? 'Waiting for confirmation…'
        : switch (_state) {
            LiveVoiceState.connecting => _connectStage,
            LiveVoiceState.listening => _ecoMicGate && !_micStreaming
                ? 'Eco Standby — speak to stream'
                : 'Listening — speak naturally',
            LiveVoiceState.speaking => 'Coach Speaking — interrupt anytime',
            LiveVoiceState.muted => 'Microphone Muted',
            LiveVoiceState.error => 'Connection Interrupted',
            LiveVoiceState.closed => 'Session Ended',
            LiveVoiceState.idle => 'Ready for Live Talk',
          };

    return ObsidianCard(
      variant: ObsidianSurfaceVariant.raised,
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Top bar
          Row(
            children: [
              Container(
                width: 8,
                height: 8,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: _state == LiveVoiceState.speaking
                      ? p.ink
                      : (_isActive ? p.signal : p.inkDim),
                ),
              ),
              const SizedBox(width: 8),
              Flexible(
                child: Text(
                  'Live AI Talk',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: OsTheme.display(context, size: 15),
                ),
              ),
              const SizedBox(width: 8),
              Flexible(
                child: CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                  radius: 7,
                  child: Text(
                    widget.liveModel,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: OsTheme.mono(context, size: 10, color: p.inkMuted),
                  ),
                ),
              ),
              if (_isActive) ...[
                const SizedBox(width: 8),
                Text(
                  _formatClock(_elapsedSec),
                  style: OsTheme.mono(context, size: 11, color: p.inkSecondary),
                ),
              ],
              const SizedBox(width: 8),
              CarvedWell(
                padding: const EdgeInsets.all(5),
                radius: 8,
                onTap: _endAndClose,
                child: Icon(Icons.close_rounded, size: 16, color: p.inkMuted),
              ),
            ],
          ),
          const SizedBox(height: 10),
          // Voice selector chips
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                Text('VOICE', style: OsTheme.mono(context, size: 10, color: p.inkDim)),
                const SizedBox(width: 8),
                for (final v in voices) ...[
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                    radius: 8,
                    borderColor: _voice == v ? p.borderStrong : null,
                    onTap: () => unawaited(_selectVoice(v)),
                    child: Text(
                      v,
                      style: OsTheme.mono(
                        context,
                        size: 10.5,
                        color: _voice == v ? p.ink : p.inkMuted,
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                ],
              ],
            ),
          ),
          const SizedBox(height: 18),

          // Acoustic Visualizer Orb
          Center(
            child: SizedBox(
              width: 124,
              height: 124,
              child: Stack(
                alignment: Alignment.center,
                children: [
                  AnimatedContainer(
                    duration: const Duration(milliseconds: 90),
                    width: 96 + (activeLevel * 26),
                    height: 96 + (activeLevel * 26),
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border: Border.all(
                        color: p.borderStrong.withValues(alpha: _isActive ? (0.3 + activeLevel * 0.5) : 0.14),
                      ),
                    ),
                  ),
                  Container(
                    width: 84,
                    height: 84,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: p.wellBg,
                      border: Border.all(color: p.borderStrong),
                    ),
                    child: Center(
                      child: _isConnecting
                          ? SizedBox(
                              width: 22,
                              height: 22,
                              child: CircularProgressIndicator(strokeWidth: 2, color: p.ink),
                            )
                          : _state == LiveVoiceState.muted
                              ? Icon(Icons.mic_off_rounded, size: 24, color: p.inkDim)
                              : !_isActive
                                  ? Icon(Icons.graphic_eq_rounded, size: 24, color: p.inkMuted)
                                  : Row(
                                      mainAxisSize: MainAxisSize.min,
                                      crossAxisAlignment: CrossAxisAlignment.center,
                                      children: [
                                        for (final w in _barWeights) ...[
                                          AnimatedContainer(
                                            duration: const Duration(milliseconds: 70),
                                            width: 3,
                                            height: (6 + (activeLevel * w * 30)).clamp(5, 34),
                                            decoration: BoxDecoration(
                                              borderRadius: BorderRadius.circular(99),
                                              color: _state == LiveVoiceState.speaking
                                                  ? p.ink
                                                  : p.signal.withValues(alpha: 0.72 + activeLevel * 0.28),
                                            ),
                                          ),
                                          const SizedBox(width: 3),
                                        ],
                                      ],
                                    ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Center(
            child: Text(
              statusLabel,
              textAlign: TextAlign.center,
              style: OsTheme.mono(context, size: 11.5, color: p.ink),
            ),
          ),
          const SizedBox(height: 14),

          // Controls
          Wrap(
            alignment: WrapAlignment.center,
            spacing: 8,
            runSpacing: 8,
            children: [
              if (_isActive) ...[
                CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  borderColor: _muted ? p.borderStrong : null,
                  onTap: () {
                    final next = !_muted;
                    setState(() => _muted = next);
                    _service?.setMuted(next);
                  },
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        _muted ? Icons.mic_off_rounded : Icons.mic_rounded,
                        size: 15,
                        color: _muted ? p.ink : p.inkSecondary,
                      ),
                      const SizedBox(width: 6),
                      Text(
                        _muted ? 'Unmute' : 'Mute',
                        style: TextStyle(fontSize: 12, color: _muted ? p.ink : p.inkSecondary),
                      ),
                    ],
                  ),
                ),
                CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
                  borderColor: _ecoMicGate ? p.borderStrong : null,
                  onTap: () {
                    final next = !_ecoMicGate;
                    setState(() => _ecoMicGate = next);
                    _service?.setEcoMicGate(next);
                  },
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.eco_outlined, size: 15, color: _ecoMicGate ? p.ink : p.inkMuted),
                      const SizedBox(width: 5),
                      Text(
                        _ecoMicGate ? 'Eco Mic' : 'Always On',
                        style: TextStyle(fontSize: 12, color: _ecoMicGate ? p.ink : p.inkMuted),
                      ),
                    ],
                  ),
                ),
                if (_state == LiveVoiceState.speaking)
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
                    onTap: () => _service?.interruptPlayback(),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.stop_rounded, size: 15, color: p.inkSecondary),
                        const SizedBox(width: 4),
                        Text('Interrupt', style: TextStyle(fontSize: 12, color: p.inkSecondary)),
                      ],
                    ),
                  ),
                PrimarySilverButton(
                  label: 'End Call',
                  icon: Icons.call_end_rounded,
                  compact: true,
                  onPressed: _endAndClose,
                ),
              ] else if (_isConnecting) ...[
                CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                  onTap: _endAndClose,
                  child: Text('Cancel', style: TextStyle(fontSize: 12, color: p.inkSecondary)),
                ),
              ] else ...[
                PrimarySilverButton(
                  label: _state == LiveVoiceState.idle ? 'Start Live Talk' : 'Reconnect',
                  icon: Icons.refresh_rounded,
                  compact: true,
                  onPressed: () => unawaited(_startSession(_voice)),
                ),
              ],
            ],
          ),

          if (_notice != null) ...[
            const SizedBox(height: 10),
            CarvedWell(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              child: Text(_notice!, style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
            ),
          ],

          if (_actions.isNotEmpty) ...[
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final act in _actions.reversed.take(6))
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                    radius: 8,
                    borderColor: act.ok ? p.borderStrong : null,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          act.ok ? Icons.check_circle_outline_rounded : Icons.cancel_outlined,
                          size: 13,
                          color: act.ok ? p.ink : p.inkMuted,
                        ),
                        const SizedBox(width: 5),
                        Text(
                          act.summary,
                          style: OsTheme.mono(
                            context,
                            size: 10.5,
                            color: act.ok ? p.ink : p.inkMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ],

          if (_error != null) ...[
            const SizedBox(height: 10),
            CarvedWell(
              borderColor: p.borderStrong,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
              child: Row(
                children: [
                  Expanded(
                    child: Text(_error!, style: TextStyle(fontSize: 12, color: p.ink)),
                  ),
                  const SizedBox(width: 8),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    radius: 7,
                    onTap: () => unawaited(_startSession(_voice)),
                    child: Text('Retry', style: OsTheme.mono(context, size: 10.5, color: p.ink)),
                  ),
                ],
              ),
            ),
          ],

          if (_turns.isNotEmpty || _userCaption.isNotEmpty || _assistantCaption.isNotEmpty) ...[
            const SizedBox(height: 12),
            CarvedWell(
              padding: const EdgeInsets.all(10),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 150),
                child: ListView(
                  controller: _transcriptScroll,
                  shrinkWrap: true,
                  children: [
                    Text(
                      'LIVE TRANSCRIPT · SYNCS TO CHAT ON END',
                      style: OsTheme.mono(context, size: 9.5, color: p.inkDim),
                    ),
                    const SizedBox(height: 6),
                    for (final t in _turns) ...[
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          SizedBox(
                            width: 44,
                            child: Text(
                              t.role == 'user' ? 'YOU' : 'COACH',
                              style: OsTheme.mono(
                                context,
                                size: 9.5,
                                color: t.role == 'user' ? p.ink : p.inkDim,
                              ),
                            ),
                          ),
                          Expanded(
                            child: Text(
                              t.text,
                              style: TextStyle(
                                fontSize: 12,
                                color: t.role == 'user' ? p.ink : p.inkSecondary,
                                height: 1.4,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 5),
                    ],
                    if (_userCaption.isNotEmpty)
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          SizedBox(
                            width: 44,
                            child: Text('YOU', style: OsTheme.mono(context, size: 9.5, color: p.ink)),
                          ),
                          Expanded(
                            child: Text(
                              _userCaption,
                              style: TextStyle(
                                fontSize: 12,
                                fontStyle: FontStyle.italic,
                                color: p.ink,
                              ),
                            ),
                          ),
                        ],
                      ),
                    if (_assistantCaption.isNotEmpty)
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          SizedBox(
                            width: 44,
                            child: Text('COACH', style: OsTheme.mono(context, size: 9.5, color: p.inkDim)),
                          ),
                          Expanded(
                            child: Text(
                              _assistantCaption,
                              style: TextStyle(fontSize: 12, color: p.inkSecondary),
                            ),
                          ),
                        ],
                      ),
                  ],
                ),
              ),
            ),
          ],

          if (_isActive) ...[
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
                    child: TextField(
                      controller: _nudgeCtrl,
                      style: TextStyle(fontSize: 12.5, color: p.ink),
                      decoration: InputDecoration(
                        border: InputBorder.none,
                        isDense: true,
                        hintText: 'Type a quick note into live call…',
                        hintStyle: TextStyle(fontSize: 12, color: p.inkDim),
                      ),
                      onSubmitted: (val) {
                        if (val.trim().isEmpty) return;
                        _service?.sendText(val);
                        _nudgeCtrl.clear();
                      },
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                  onTap: () {
                    final val = _nudgeCtrl.text.trim();
                    if (val.isEmpty) return;
                    _service?.sendText(val);
                    _nudgeCtrl.clear();
                  },
                  child: Icon(Icons.send_rounded, size: 15, color: p.inkSecondary),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
