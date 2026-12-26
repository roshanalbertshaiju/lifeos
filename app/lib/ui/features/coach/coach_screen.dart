import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../data/models/daily_os_models.dart';
import '../../../data/services/gemini_live_service.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import 'live_talk_panel.dart';

class _CoachMessage {
  _CoachMessage({
    required this.id,
    required this.role,
    required this.content,
    this.isVoice = false,
    this.actions = const [],
  });

  final String id;
  final String role; // 'user' | 'assistant'
  final String content;
  final bool isVoice;
  final List<CoachActionItem> actions;
  bool savedToVault = false;
}

class CoachScreen extends StatefulWidget {
  const CoachScreen({super.key, required this.controller});

  final AppController controller;

  @override
  State<CoachScreen> createState() => _CoachScreenState();
}

class _CoachScreenState extends State<CoachScreen> {
  final _inputCtrl = TextEditingController();
  final _editCtrl = TextEditingController();
  final _scrollCtrl = ScrollController();
  final List<_CoachMessage> _messages = [];

  CoachStatus? _status;
  CoachContextSummary? _contextSummary;
  CoachUsage? _usage;
  List<String> _followUps = const [];
  String? _interactionId;
  String? _editingMsgId;
  bool _loadingStatus = true;
  bool _sending = false;
  bool _liveTalkOpen = false;
  String _activeRitualMode = 'freeform';
  int _lastHandledPromptTick = 0;
  int _lastHandledRitualTick = 0;
  int _requestSeq = 0;
  String? _error;

  static const _fallbackPrompts = [
    'Plan my next 2 hours based on today’s Top 3 and energy',
    'Review my week: habits, deep work, and biggest blind spots',
    'Help me triage my overdue and rolled-over tasks',
    'Analyze my recent workouts and suggest today’s training focus',
  ];

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_syncPendingFromController);
    _syncPendingFromController();
    unawaited(_loadStatus());
  }

  void _syncPendingFromController() {
    final c = widget.controller;
    if (c.coachPromptTick != _lastHandledPromptTick || c.pendingCoachPrompt != null) {
      _lastHandledPromptTick = c.coachPromptTick;
      final prompt = c.consumePendingCoachPrompt();
      if (prompt != null && prompt.trim().isNotEmpty && mounted) {
        setState(() {
          _liveTalkOpen = false;
          _inputCtrl.text = prompt.trim();
        });
      }
    }
    if (c.voiceRitualTick != _lastHandledRitualTick || c.pendingVoiceRitual != null) {
      _lastHandledRitualTick = c.voiceRitualTick;
      final ritual = c.consumePendingVoiceRitualMode();
      if (ritual != null && ritual.isNotEmpty && mounted) {
        setState(() {
          _activeRitualMode = ritual;
          _liveTalkOpen = true;
        });
      }
    }
  }

  @override
  void dispose() {
    widget.controller.removeListener(_syncPendingFromController);
    _requestSeq++;
    _inputCtrl.dispose();
    _editCtrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  String? get _lastUserMsgId {
    for (var i = _messages.length - 1; i >= 0; i--) {
      if (_messages[i].role == 'user') return _messages[i].id;
    }
    return null;
  }

  Future<void> _loadStatus() async {
    try {
      final status = await widget.controller.repo.getCoachStatus(
        date: widget.controller.currentDate,
        warm: true,
      );
      if (!mounted) return;
      setState(() {
        _status = status;
        if (status.usage != null) {
          _usage = status.usage;
        }
        _loadingStatus = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loadingStatus = false;
        _error = e.toString().replaceFirst('Exception: ', '');
      });
    }
  }

  void _commitLiveTurns(List<LiveVoiceTurn> turns) {
    if (turns.isEmpty || !mounted) return;
    setState(() {
      _interactionId = null;
      for (final t in turns) {
        _messages.add(
          _CoachMessage(
            id: t.id,
            role: t.role,
            content: t.text,
            isVoice: true,
          ),
        );
      }
    });
    _scrollToBottom();
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (_scrollCtrl.hasClients) {
        _scrollCtrl.animateTo(
          _scrollCtrl.position.maxScrollExtent,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOutCubic,
        );
      }
    });
  }

  void _stopGeneration() {
    _requestSeq++;
    setState(() {
      _sending = false;
    });
  }

  Future<void> _executeRequest({
    required String prompt,
    required List<_CoachMessage> priorMessages,
    required String? prevInteractionId,
  }) async {
    final seq = ++_requestSeq;
    final history = priorMessages
        .reversed
        .take(12)
        .toList()
        .reversed
        .map((m) => {'role': m.role, 'content': m.content})
        .toList();

    setState(() {
      _sending = true;
      _error = null;
      _followUps = const [];
    });
    _scrollToBottom();

    try {
      final res = await widget.controller.repo.sendCoachMessage(
        message: prompt,
        date: widget.controller.currentDate,
        history: history,
        previousInteractionId: prevInteractionId,
      );
      if (!mounted || seq != _requestSeq) return;
      final visibleActions = res.actions
          .where((a) => a.tool != 'list_tasks' && a.tool != 'get_daily_os_details')
          .toList();
      if (res.mutatedTasks) {
        widget.controller.bumpRevision();
      }
      setState(() {
        _interactionId = res.interactionId;
        _contextSummary = res.contextSummary;
        if (res.usage != null) {
          _usage = res.usage;
        }
        _followUps = res.suggestedFollowUps;
        _messages.add(
          _CoachMessage(
            id: 'a-${DateTime.now().microsecondsSinceEpoch}',
            role: 'assistant',
            content: res.reply,
            actions: visibleActions,
          ),
        );
        _sending = false;
      });
      _scrollToBottom();
    } catch (e) {
      if (!mounted || seq != _requestSeq) return;
      setState(() {
        _sending = false;
        _error = e.toString().replaceFirst('Exception: ', '');
      });
      unawaited(_loadStatus());
    }
  }

  Future<void> _send(String raw) async {
    final clean = raw.trim();
    if (clean.isEmpty || _sending) return;

    final prior = List<_CoachMessage>.from(_messages);
    setState(() {
      _editingMsgId = null;
      _messages.add(
        _CoachMessage(
          id: 'u-${DateTime.now().microsecondsSinceEpoch}',
          role: 'user',
          content: clean,
        ),
      );
      _inputCtrl.clear();
    });

    await _executeRequest(
      prompt: clean,
      priorMessages: prior,
      prevInteractionId: _interactionId,
    );
  }

  Future<void> _submitEditedPrompt(String msgId) async {
    final clean = _editCtrl.text.trim();
    if (clean.isEmpty) return;
    final idx = _messages.indexWhere((m) => m.id == msgId);
    if (idx == -1) return;

    final prior = _messages.sublist(0, idx);
    setState(() {
      _editingMsgId = null;
      _interactionId = null;
      _messages
        ..clear()
        ..addAll(prior)
        ..add(
          _CoachMessage(
            id: 'u-${DateTime.now().microsecondsSinceEpoch}',
            role: 'user',
            content: clean,
          ),
        );
    });

    await _executeRequest(
      prompt: clean,
      priorMessages: prior,
      prevInteractionId: null,
    );
  }

  Future<void> _retryPrompt(_CoachMessage msg) async {
    final idx = _messages.indexWhere((m) => m.id == msg.id);
    if (idx == -1) return;
    final prior = _messages.sublist(0, idx);
    setState(() {
      _editingMsgId = null;
      _interactionId = null;
      _messages
        ..clear()
        ..addAll(prior)
        ..add(msg);
    });

    await _executeRequest(
      prompt: msg.content,
      priorMessages: prior,
      prevInteractionId: null,
    );
  }

  void _resetChat() {
    _requestSeq++;
    setState(() {
      _sending = false;
      _messages.clear();
      _interactionId = null;
      _editingMsgId = null;
      _followUps = const [];
      _error = null;
    });
  }

  Future<void> _saveToVault(_CoachMessage msg) async {
    if (msg.savedToVault) return;
    final firstLine = msg.content
        .split('\n')
        .map((l) => l.replaceAll(RegExp(r'^[#*\-•\s]+'), '').replaceAll('**', '').trim())
        .firstWhere((l) => l.isNotEmpty, orElse: () => 'Coach Note');
    final title = 'Coach · ${firstLine.length > 56 ? firstLine.substring(0, 56) : firstLine}';
    try {
      await widget.controller.repo.createVaultNote({
        'title': title,
        'contentMd': msg.content,
        'tags': ['coach', 'gemini'],
        'pinned': false,
      });
      if (!mounted) return;
      setState(() => msg.savedToVault = true);
      widget.controller.bumpRevision();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Saved Coach reply to Idea Vault')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Save failed: ${e.toString().replaceFirst('Exception: ', '')}')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final configured = _status?.configured ?? true;
    final modelName = (_status?.model.isNotEmpty ?? false) ? _status!.model : 'gemini-4-hydrogen';
    final prompts = (_status?.suggestedPrompts.isNotEmpty ?? false)
        ? _status!.suggestedPrompts
        : _fallbackPrompts;
    final lastUserId = _lastUserMsgId;

    return Column(
      children: [
        // Top Header
        Container(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
          decoration: BoxDecoration(
            color: p.sidebar,
            border: Border(bottom: BorderSide(color: p.border)),
          ),
          child: Row(
            children: [
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: p.tileRaisedTop,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: p.borderStrong),
                ),
                child: Icon(Icons.auto_awesome_rounded, size: 17, color: p.ink),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Daily OS Coach', style: OsTheme.display(context, size: 17)),
                    const SizedBox(height: 2),
                    Row(
                      children: [
                        Container(
                          width: 6,
                          height: 6,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: configured ? p.signal : p.inkDim,
                          ),
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            'Gemini · $modelName · ${widget.controller.currentDate}',
                            overflow: TextOverflow.ellipsis,
                            style: OsTheme.mono(context, size: 10.5, color: p.inkMuted),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              if (configured) ...[
                if (_liveTalkOpen)
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    borderColor: p.borderStrong,
                    onTap: () => setState(() {
                      _liveTalkOpen = false;
                      _activeRitualMode = 'freeform';
                    }),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.graphic_eq_rounded, size: 14, color: p.ink),
                        const SizedBox(width: 5),
                        Text('Close', style: OsTheme.mono(context, size: 11, color: p.ink)),
                      ],
                    ),
                  )
                else
                  PrimarySilverButton(
                    label: 'Live',
                    icon: Icons.graphic_eq_rounded,
                    compact: true,
                    onPressed: () {
                      if (_sending) _stopGeneration();
                      setState(() => _liveTalkOpen = true);
                    },
                  ),
                const SizedBox(width: 6),
              ],
              if (_messages.isNotEmpty)
                CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  onTap: _resetChat,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.refresh_rounded, size: 13, color: p.inkSecondary),
                      const SizedBox(width: 5),
                      Text('New', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                    ],
                  ),
                ),
            ],
          ),
        ),

        // Body
        Expanded(
          child: ListView(
            controller: _scrollCtrl,
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 20),
            children: [
              // Live context telemetry strip
              ObsidianCard(
                variant: ObsidianSurfaceVariant.quiet,
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                radius: 14,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SizedBox(
                      width: double.infinity,
                      child: Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        alignment: WrapAlignment.spaceBetween,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          const SectionMonoLabel('Live Context Synced'),
                          if (_usage != null) _buildUsagePill(context, p, _usage!),
                        ],
                      ),
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: _buildContextPills(context, p),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              if (!_loadingStatus && !configured) ...[
                ObsidianCard(
                  variant: ObsidianSurfaceVariant.raised,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'GEMINI_API_KEY NOT CONFIGURED',
                        style: OsTheme.mono(context, size: 11, weight: FontWeight.w600, color: p.ink),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Set GEMINI_API_KEY in the API server environment to enable Daily OS Coach.',
                        style: TextStyle(fontSize: 13, color: p.inkMuted, height: 1.4),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
              ],

              if (_liveTalkOpen && configured) ...[
                LiveTalkPanel(
                  key: ValueKey('live-${widget.controller.currentDate}-$_activeRitualMode'),
                  controller: widget.controller,
                  liveModel: (_status?.liveModel.isNotEmpty ?? false)
                      ? _status!.liveModel
                      : 'gemini-4-live',
                  availableVoices: _status?.liveVoices ?? CoachStatus.defaultVoices,
                  ritualMode: _activeRitualMode,
                  chatHistory: _messages
                      .reversed
                      .take(4)
                      .toList()
                      .reversed
                      .map((m) => {'role': m.role, 'content': m.content})
                      .toList(),
                  onContextSynced: (summary) {
                    if (mounted) setState(() => _contextSummary = summary);
                  },
                  onTranscriptCommit: _commitLiveTurns,
                  onClose: () {
                    if (mounted) {
                      setState(() {
                        _liveTalkOpen = false;
                        _activeRitualMode = 'freeform';
                      });
                      unawaited(_loadStatus());
                    }
                  },
                ),
                const SizedBox(height: 14),
              ],

              if (_messages.isEmpty && !_liveTalkOpen) ...[
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Ask anything about your day, week, gym, or vault.',
                        style: OsTheme.display(context, size: 18),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Gemini grounds every answer in your live Top 3, habits, sleep, deep work, workouts, and pinned notes.',
                        style: TextStyle(fontSize: 13, color: p.inkMuted, height: 1.45),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 10),
                for (final prompt in prompts) ...[
                  ShadowRowCard(
                    onTap: configured && !_sending ? () => unawaited(_send(prompt)) : null,
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            prompt,
                            style: TextStyle(fontSize: 13.5, color: p.inkSecondary, height: 1.35),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Icon(Icons.auto_awesome_rounded, size: 14, color: p.inkDim),
                      ],
                    ),
                  ),
                  const SizedBox(height: 8),
                ],
              ] else ...[
                for (final msg in _messages) ...[
                  if (msg.role == 'user')
                    _buildUserBubble(context, p, msg, isLastUser: msg.id == lastUserId)
                  else
                    ObsidianCard(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Icon(Icons.auto_awesome_rounded, size: 14, color: p.ink),
                              const SizedBox(width: 6),
                              SectionMonoLabel(
                                msg.isVoice ? 'Gemini Coach · Live Voice' : 'Gemini Coach',
                              ),
                              const Spacer(),
                              CarvedWell(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                radius: 8,
                                onTap: () {
                                  unawaited(Clipboard.setData(ClipboardData(text: msg.content)));
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(content: Text('Copied response')),
                                  );
                                },
                                child: Icon(Icons.copy_rounded, size: 13, color: p.inkMuted),
                              ),
                              const SizedBox(width: 6),
                              CarvedWell(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                radius: 8,
                                onTap: msg.savedToVault ? null : () => unawaited(_saveToVault(msg)),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(
                                      msg.savedToVault
                                          ? Icons.check_rounded
                                          : Icons.bookmark_add_outlined,
                                      size: 13,
                                      color: msg.savedToVault ? p.ink : p.inkMuted,
                                    ),
                                    const SizedBox(width: 4),
                                    Text(
                                      msg.savedToVault ? 'Saved' : 'Vault',
                                      style: OsTheme.mono(
                                        context,
                                        size: 10.5,
                                        color: msg.savedToVault ? p.ink : p.inkMuted,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                          if (msg.actions.isNotEmpty) ...[
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              children: [
                                for (final act in msg.actions)
                                  CarvedWell(
                                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                    radius: 7,
                                    borderColor: act.ok ? p.borderStrong : null,
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Icon(
                                          Icons.check_circle_outline_rounded,
                                          size: 12,
                                          color: act.ok ? p.ink : p.inkMuted,
                                        ),
                                        const SizedBox(width: 4),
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
                          const SizedBox(height: 10),
                          SelectableText(
                            msg.content,
                            style: TextStyle(fontSize: 13.5, color: p.inkSecondary, height: 1.5),
                          ),
                        ],
                      ),
                    ),
                  const SizedBox(height: 12),
                ],
                if (_sending)
                  ObsidianCard(
                    variant: ObsidianSurfaceVariant.quiet,
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    child: Row(
                      children: [
                        SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(
                            strokeWidth: 1.8,
                            color: p.ink,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            'Analyzing your Daily OS telemetry...',
                            style: OsTheme.mono(context, size: 11.5, color: p.inkMuted),
                          ),
                        ),
                        CarvedWell(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                          radius: 8,
                          borderColor: p.borderStrong,
                          onTap: _stopGeneration,
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(Icons.stop_rounded, size: 13, color: p.ink),
                              const SizedBox(width: 4),
                              Text('Stop', style: OsTheme.mono(context, size: 11, color: p.ink)),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                if (!_sending && _followUps.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final q in _followUps)
                        CarvedWell(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                          onTap: () => unawaited(_send(q)),
                          child: Text(
                            q,
                            style: TextStyle(fontSize: 12, color: p.inkSecondary),
                          ),
                        ),
                    ],
                  ),
                ],
              ],

              if (_error != null) ...[
                const SizedBox(height: 10),
                CarvedWell(
                  borderColor: p.borderStrong,
                  child: Text(_error!, style: TextStyle(fontSize: 12.5, color: p.ink)),
                ),
              ],
            ],
          ),
        ),

        // Bottom Composer
        Container(
          decoration: BoxDecoration(
            color: p.sidebar,
            border: Border(top: BorderSide(color: p.border)),
          ),
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
              child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                  child: TextField(
                    controller: _inputCtrl,
                    enabled: configured,
                    minLines: 1,
                    maxLines: 4,
                    textInputAction: TextInputAction.send,
                    style: TextStyle(fontSize: 14, color: p.ink),
                    decoration: const InputDecoration(
                      border: InputBorder.none,
                    ),
                    onSubmitted: (v) {
                      if (!_sending) unawaited(_send(v));
                    },
                  ),
                ),
              ),
              const SizedBox(width: 8),
              if (!_sending && configured) ...[
                CarvedWell(
                  padding: const EdgeInsets.all(10),
                  borderColor: _liveTalkOpen ? p.borderStrong : null,
                  onTap: () => setState(() => _liveTalkOpen = !_liveTalkOpen),
                  child: Icon(
                    Icons.mic_rounded,
                    size: 18,
                    color: _liveTalkOpen ? p.ink : p.inkSecondary,
                  ),
                ),
                const SizedBox(width: 6),
              ],
              if (_sending)
                PrimarySilverButton(
                  label: 'Stop',
                  icon: Icons.stop_rounded,
                  compact: true,
                  onPressed: _stopGeneration,
                )
              else
                PrimarySilverButton(
                  label: 'Send',
                  icon: Icons.arrow_upward_rounded,
                  compact: true,
                  onPressed: configured ? () => unawaited(_send(_inputCtrl.text)) : null,
                ),
            ],
          ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildUserBubble(
    BuildContext context,
    OsPalette p,
    _CoachMessage msg, {
    required bool isLastUser,
  }) {
    if (_editingMsgId == msg.id) {
      return ObsidianCard(
        variant: ObsidianSurfaceVariant.raised,
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            CarvedWell(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              child: TextField(
                controller: _editCtrl,
                autofocus: true,
                minLines: 1,
                maxLines: 4,
                style: TextStyle(fontSize: 13.5, color: p.ink),
                decoration: const InputDecoration(border: InputBorder.none),
                onSubmitted: (_) => unawaited(_submitEditedPrompt(msg.id)),
              ),
            ),
            const SizedBox(height: 10),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  onTap: () => setState(() => _editingMsgId = null),
                  child: Text('Cancel', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                ),
                const SizedBox(width: 8),
                PrimarySilverButton(
                  label: 'Save & Send',
                  compact: true,
                  onPressed: () => unawaited(_submitEditedPrompt(msg.id)),
                ),
              ],
            ),
          ],
        ),
      );
    }

    return Align(
      alignment: Alignment.centerRight,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 460),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
              decoration: BoxDecoration(
                color: p.insetActive,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: p.borderStrong),
              ),
              child: Text(
                msg.content,
                style: TextStyle(fontSize: 13.5, color: p.ink, height: 1.45),
              ),
            ),
            if (isLastUser) ...[
              const SizedBox(height: 5),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    radius: 8,
                    onTap: () {
                      unawaited(Clipboard.setData(ClipboardData(text: msg.content)));
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('Copied prompt')),
                      );
                    },
                    child: Icon(Icons.copy_rounded, size: 12, color: p.inkMuted),
                  ),
                  const SizedBox(width: 6),
                  CarvedWell(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    radius: 8,
                    onTap: () {
                      _editCtrl.text = msg.content;
                      setState(() => _editingMsgId = msg.id);
                    },
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.edit_outlined, size: 12, color: p.inkMuted),
                        const SizedBox(width: 4),
                        Text('Edit', style: OsTheme.mono(context, size: 10.5, color: p.inkMuted)),
                      ],
                    ),
                  ),
                  if (!_sending) ...[
                    const SizedBox(width: 6),
                    CarvedWell(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      radius: 8,
                      onTap: () => unawaited(_retryPrompt(msg)),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.refresh_rounded, size: 12, color: p.inkMuted),
                          const SizedBox(width: 4),
                          Text('Retry', style: OsTheme.mono(context, size: 10.5, color: p.inkMuted)),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildUsagePill(BuildContext context, OsPalette p, CoachUsage usage) {
    final isDanger = usage.status == 'exhausted' || usage.status == 'critical';
    final isWarning = usage.status == 'warning';
    final accent = isDanger
        ? const Color(0xFFEF4444)
        : isWarning
            ? const Color(0xFFF59E0B)
            : p.signal;
    final textColor = isDanger || isWarning ? accent : p.inkSecondary;
    final fillFrac = usage.usedPercent == 0
        ? 0.0
        : (usage.usedPercent / 100.0).clamp(0.06, 1.0);
    final tokK = usage.totalTokens >= 1000
        ? '${(usage.totalTokens / 1000).toStringAsFixed(usage.totalTokens >= 10000 ? 0 : 1)}k'
        : '${usage.totalTokens}';
    final limK = usage.tokenLimit >= 1000
        ? '${(usage.tokenLimit / 1000).round()}k'
        : '${usage.tokenLimit}';
    final tooltipMsg = usage.rateLimited
        ? 'Gemini rate limit reached (${usage.requestsUsed}/${usage.requestLimit} reqs · $tokK/$limK tokens today)'
        : 'Daily Gemini usage: ${usage.usedPercent}% used (${usage.remainingPercent}% left) · ${usage.requestsUsed}/${usage.requestLimit} reqs · $tokK/$limK tokens';

    return Tooltip(
      message: tooltipMsg,
      child: CarvedWell(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        radius: 8,
        borderColor: isDanger
            ? const Color(0x73EF4444)
            : isWarning
                ? const Color(0x66F59E0B)
                : null,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '${usage.rateLimited ? 'AI Limit' : 'AI Usage'} ${usage.usedPercent}%',
              style: OsTheme.mono(context, size: 10, color: textColor),
            ),
            const SizedBox(width: 6),
            Container(
              width: 36,
              height: 5,
              decoration: BoxDecoration(
                color: p.borderStrong,
                borderRadius: BorderRadius.circular(99),
              ),
              clipBehavior: Clip.antiAlias,
              child: FractionallySizedBox(
                alignment: Alignment.centerLeft,
                widthFactor: fillFrac,
                child: Container(
                  decoration: BoxDecoration(
                    color: accent,
                    borderRadius: BorderRadius.circular(99),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 6),
            Text(
              '${usage.requestsUsed}/${usage.requestLimit}',
              style: OsTheme.mono(context, size: 9.5, color: p.inkDim),
            ),
          ],
        ),
      ),
    );
  }

  List<Widget> _buildContextPills(BuildContext context, OsPalette p) {
    final s = _contextSummary;
    final cached = widget.controller.repo.getMemoryToday(widget.controller.currentDate);
    final top3Total = s?.top3Total ?? cached?.top3.length;
    final top3Done = s?.top3Done ?? cached?.top3.where((t) => t.status == 'done').length;
    final habitsSched =
        s?.habitsScheduled ?? cached?.habits.where((h) => h.isScheduledToday).length;
    final habitsDone = s?.habitsDone ??
        cached?.habits.where((h) => h.isScheduledToday && (h.log?.completed ?? false)).length;
    final focusMins = s?.todayFocusMins ?? cached?.todayFocusMins;

    final labels = <String>[
      if (top3Total != null) 'Top 3: ${top3Done ?? 0}/$top3Total',
      if (habitsSched != null) 'Habits: ${habitsDone ?? 0}/$habitsSched',
      if (focusMins != null) 'Focus: ${focusMins}m',
      if (s?.sleepHours != null) 'Sleep: ${s!.sleepHours}h',
      if (s != null) 'Workouts: ${s.recentWorkouts}',
      if (s != null) 'Vault: ${s.pinnedNotes} pinned',
      if (top3Total == null && s == null) 'Today, Habits, Workouts & Vault',
    ];

    return [
      for (final text in labels)
        CarvedWell(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
          radius: 8,
          child: Text(text, style: OsTheme.mono(context, size: 10.5, color: p.inkSecondary)),
        ),
    ];
  }
}
