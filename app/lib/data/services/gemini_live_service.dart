import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

enum LiveVoiceState {
  idle,
  connecting,
  listening,
  speaking,
  muted,
  error,
  closed,
}

class LiveVoiceTurn {
  const LiveVoiceTurn({
    required this.id,
    required this.role,
    required this.text,
  });

  final String id;
  final String role; // 'user' | 'assistant'
  final String text;
}

class LiveVoiceToolCall {
  const LiveVoiceToolCall({
    required this.id,
    required this.name,
    required this.args,
  });

  final String id;
  final String name;
  final Map<String, dynamic> args;
}

/// Real-time bidirectional Gemini 4 Live voice engine for Flutter (Android native PCM + dart:io WebSocket).
class GeminiLiveService {
  GeminiLiveService({
    this.onStateChange,
    this.onLevels,
    this.onCaptions,
    this.onTurn,
    this.onToolCall,
    this.onAutoHangup,
    this.onStreamingChange,
    this.onNotice,
    this.onError,
  });

  static const _methodChannel = MethodChannel('com.dailyos.daily_os_app/live_audio');
  static const _eventChannel = EventChannel('com.dailyos.daily_os_app/live_audio_events');

  static const _vadRmsThreshold = 0.012;
  static const _vadPreRollChunks = 3; // 300ms
  static const _vadHangoverChunks = 12; // 1.2s

  final void Function(LiveVoiceState state)? onStateChange;
  final void Function(double input, double output)? onLevels;
  final void Function(String userCaption, String assistantCaption)? onCaptions;
  final void Function(LiveVoiceTurn turn)? onTurn;
  final Future<Map<String, dynamic>> Function(LiveVoiceToolCall call)? onToolCall;
  final VoidCallback? onAutoHangup;
  final void Function(bool streaming)? onStreamingChange;
  final void Function(String notice)? onNotice;
  final void Function(String error)? onError;

  WebSocket? _ws;
  StreamSubscription<dynamic>? _wsSub;
  StreamSubscription<dynamic>? _audioSub;

  LiveVoiceState _state = LiveVoiceState.idle;
  bool _muted = false;
  bool _ecoMicGate = true;
  bool _gateStreaming = false;
  int _gateHangoverLeft = 0;
  final List<Uint8List> _gatePreRoll = [];

  bool _setupReady = false;
  bool _audioPrepared = false;
  bool _closingIntentionally = false;
  bool _hangupPending = false;
  bool _hangupTurnDone = false;
  bool _aiPlaying = false;
  double _inputLevel = 0;
  double _outputLevel = 0;
  Timer? _hangupHardTimer;
  Timer? _hangupTailTimer;
  final Set<String> _cancelledToolIds = {};

  String _userCaption = '';
  String _assistantCaption = '';
  int _turnSeq = 0;

  LiveVoiceState get state => _state;
  bool get isMuted => _muted;
  bool get ecoMicGate => _ecoMicGate;
  bool get isAndroidSupported => !kIsWeb && Platform.isAndroid;

  /// Requests mic permission in parallel with backend token creation.
  Future<void> prepareAudio() async {
    if (_audioPrepared) return;
    if (!isAndroidSupported) {
      throw Exception('Live voice capture is currently supported on Android and Web.');
    }
    final granted = await _methodChannel.invokeMethod<bool>('requestMicPermission') ?? false;
    if (!granted) {
      throw Exception('Microphone permission denied. Allow mic access to use Live Talk.');
    }
    _audioPrepared = true;
  }

  Future<void> connect({
    required String token,
    required String model,
    String apiVersion = 'v1beta',
  }) async {
    _closingIntentionally = false;
    _hangupPending = false;
    _hangupTurnDone = false;
    _setupReady = false;
    _muted = false;
    _gateStreaming = false;
    _gateHangoverLeft = 0;
    _gatePreRoll.clear();
    _cancelledToolIds.clear();
    _userCaption = '';
    _assistantCaption = '';
    _clearHangupTimers();
    _setState(LiveVoiceState.connecting);

    await prepareAudio();

    final wsUrl =
        'wss://generativelanguage.googleapis.com/ws/'
        'google.ai.generativelanguage.$apiVersion.GenerativeService.BidiGenerateContentConstrained'
        '?access_token=${Uri.encodeQueryComponent(token)}';

    final setupCompleter = Completer<void>();

    try {
      final ws = await WebSocket.connect(wsUrl).timeout(const Duration(seconds: 15));
      if (_closingIntentionally) {
        await ws.close(1000);
        return;
      }
      _ws = ws;

      _wsSub = ws.listen(
        (raw) {
          unawaited(_handleServerMessage(raw, setupCompleter));
        },
        onError: (Object err) {
          if (!setupCompleter.isCompleted) {
            setupCompleter.completeError(err);
          }
          if (!_closingIntentionally) {
            onError?.call('Live connection error. Tap Reconnect to retry.');
            _teardown(LiveVoiceState.error);
          }
        },
        onDone: () {
          final code = ws.closeCode ?? 1000;
          final reason = ws.closeReason ?? '';
          final expected = _closingIntentionally || code == 1000;
          _flushPendingTranscripts();

          if (!setupCompleter.isCompleted) {
            setupCompleter.completeError(
              Exception(reason.isNotEmpty ? reason : 'Connection closed ($code)'),
            );
          } else if (!expected) {
            var friendly = reason.isNotEmpty ? reason : 'Live session disconnected ($code).';
            if (code == 1008 && friendly.toLowerCase().contains('inactivity')) {
              friendly = 'Session paused after 2 minutes of inactivity. Tap Reconnect.';
            }
            onError?.call(friendly);
          }
          _teardown(expected ? LiveVoiceState.closed : LiveVoiceState.error);
        },
      );

      final modelPath = model.startsWith('models/') ? model : 'models/$model';
      ws.add(jsonEncode({'setup': {'model': modelPath}}));

      await setupCompleter.future.timeout(
        const Duration(seconds: 15),
        onTimeout: () => throw TimeoutException('Timed out waiting for Gemini Live setup.'),
      );

      await _startNativeAudio();
      _setState(_muted ? LiveVoiceState.muted : LiveVoiceState.listening);
    } catch (e) {
      if (_closingIntentionally) {
        _teardown(LiveVoiceState.closed);
        return;
      }
      final msg = e.toString().replaceFirst('Exception: ', '');
      onError?.call(msg);
      _teardown(LiveVoiceState.error);
      rethrow;
    }
  }

  void setEcoMicGate(bool enabled) {
    if (_ecoMicGate == enabled) return;
    _ecoMicGate = enabled;
    if (!enabled) {
      _gatePreRoll.clear();
      _gateHangoverLeft = 0;
      if (!_muted && _setupReady) _setGateStreaming(true);
    } else if (_gateStreaming) {
      _gateHangoverLeft = 4;
    }
  }

  void setMuted(bool nextMuted) {
    if (_muted == nextMuted) return;
    _muted = nextMuted;
    unawaited(_methodChannel.invokeMethod('setMuted', {'muted': nextMuted}).catchError((_) {}));
    if (nextMuted) {
      _inputLevel = 0;
      _gatePreRoll.clear();
      _gateHangoverLeft = 0;
      if (_gateStreaming || !_ecoMicGate) {
        _setGateStreaming(false);
        _sendJson({'realtimeInput': {'audioStreamEnd': true}});
      }
      onLevels?.call(0, _outputLevel);
      if (!_aiPlaying && _state != LiveVoiceState.error && _state != LiveVoiceState.closed) {
        _setState(LiveVoiceState.muted);
      }
    } else if (!_aiPlaying && _state != LiveVoiceState.error && _state != LiveVoiceState.closed) {
      _setState(LiveVoiceState.listening);
    }
  }

  void sendText(String text) {
    final clean = text.trim();
    if (clean.isEmpty || !_setupReady || _ws == null) return;
    _flushUserCaption();
    onTurn?.call(
      LiveVoiceTurn(
        id: 'lv-${++_turnSeq}-${DateTime.now().microsecondsSinceEpoch}',
        role: 'user',
        text: clean,
      ),
    );
    _sendJson({'realtimeInput': {'text': clean}});
  }

  void interruptPlayback() {
    _aiPlaying = false;
    _outputLevel = 0;
    onLevels?.call(_inputLevel, 0);
    unawaited(_methodChannel.invokeMethod('clearPlayback').catchError((_) {}));
    if (_state == LiveVoiceState.speaking) {
      _setState(_muted ? LiveVoiceState.muted : LiveVoiceState.listening);
    }
  }

  void scheduleHangupAfterTurn() {
    if (_hangupPending) return;
    _hangupPending = true;
    _hangupTurnDone = false;
    setMuted(true);
    _clearHangupTimers();
    _hangupHardTimer = Timer(const Duration(seconds: 5), _finishAutoHangup);
  }

  Future<void> disconnect() async {
    _closingIntentionally = true;
    _clearHangupTimers();
    _flushPendingTranscripts();
    final ws = _ws;
    _ws = null;
    if (ws != null) {
      try {
        await ws.close(1000, 'User ended live session');
      } catch (_) {}
    }
    _teardown(LiveVoiceState.closed);
  }

  Future<void> _startNativeAudio() async {
    final prevSub = _audioSub;
    _audioSub = null;
    if (prevSub != null) unawaited(prevSub.cancel());
    _audioSub = _eventChannel.receiveBroadcastStream().listen(
      (dynamic event) {
        if (event is! Map) return;
        final type = event['type']?.toString();
        if (type == 'mic') {
          if (_muted || !_setupReady) return;
          final pcm = event['pcm'];
          final rms = (event['rms'] as num?)?.toDouble() ?? 0.0;
          _inputLevel = rms.isFinite ? (rms * 5.2).clamp(0.0, 1.0) : 0.0;
          onLevels?.call(_inputLevel, _outputLevel);
          if (pcm is Uint8List) {
            _handleMicPcmChunk(pcm, rms.isFinite ? rms : 0.0);
          }
        } else if (type == 'outputLevel') {
          final playing = (event['playing'] as bool?) ?? false;
          final rawLevel = (event['level'] as num?)?.toDouble() ?? 0.0;
          final level = rawLevel.isFinite ? rawLevel.clamp(0.0, 1.0) : 0.0;
          _aiPlaying = playing;
          _outputLevel = playing ? level : 0.0;
          onLevels?.call(_inputLevel, _outputLevel);
          if (playing) {
            if (_state != LiveVoiceState.speaking &&
                _state != LiveVoiceState.error &&
                _state != LiveVoiceState.closed) {
              _setState(LiveVoiceState.speaking);
            }
          } else {
            if (_state == LiveVoiceState.speaking) {
              _setState(_muted ? LiveVoiceState.muted : LiveVoiceState.listening);
            }
            if (_hangupPending && _hangupTurnDone) {
              _maybeCompleteHangup(delayMs: 280);
            }
          }
        }
      },
      onError: (Object _) {
        if (!_closingIntentionally) {
          onNotice?.call('Audio stream interrupted.');
        }
      },
    );

    final ok = await _methodChannel.invokeMethod<bool>('start') ?? false;
    if (!ok) {
      throw Exception('Unable to start Android audio recorder/player.');
    }
  }

  void _handleMicPcmChunk(Uint8List bytes, double rms) {
    if (!_ecoMicGate) {
      _setGateStreaming(true);
      _sendPcm(bytes);
      return;
    }

    final isSpeech = rms >= _vadRmsThreshold;
    if (isSpeech) {
      if (!_gateStreaming) {
        _setGateStreaming(true);
        for (final buffered in _gatePreRoll) {
          _sendPcm(buffered);
        }
        _gatePreRoll.clear();
      }
      _gateHangoverLeft = _vadHangoverChunks;
      _sendPcm(bytes);
      return;
    }

    if (_gateStreaming) {
      if (_gateHangoverLeft > 0) {
        _gateHangoverLeft--;
        _sendPcm(bytes);
      } else {
        _setGateStreaming(false);
        _sendJson({'realtimeInput': {'audioStreamEnd': true}});
      }
      return;
    }

    _gatePreRoll.add(bytes);
    if (_gatePreRoll.length > _vadPreRollChunks) {
      _gatePreRoll.removeAt(0);
    }
  }

  void _sendPcm(Uint8List bytes) {
    if (!_setupReady || _ws == null) return;
    _sendJson({
      'realtimeInput': {
        'audio': {
          'data': base64Encode(bytes),
          'mimeType': 'audio/pcm;rate=16000',
        },
      },
    });
  }

  void _sendJson(Map<String, dynamic> payload) {
    final ws = _ws;
    if (ws == null || ws.readyState != WebSocket.open || _closingIntentionally) return;
    try {
      ws.add(jsonEncode(payload));
    } catch (_) {}
  }

  Future<void> _handleServerMessage(dynamic raw, Completer<void> setupCompleter) async {
    String text;
    if (raw is String) {
      text = raw;
    } else if (raw is List<int>) {
      try {
        text = utf8.decode(raw, allowMalformed: true);
      } catch (_) {
        return;
      }
    } else {
      return;
    }

    Map<String, dynamic> msg;
    try {
      final decoded = jsonDecode(text);
      if (decoded is! Map<String, dynamic>) return;
      msg = decoded;
    } catch (_) {
      return;
    }

    if (msg.containsKey('setupComplete')) {
      _setupReady = true;
      if (!setupCompleter.isCompleted) setupCompleter.complete();
      return;
    }

    if (msg['goAway'] is Map<String, dynamic>) {
      final timeLeft = (msg['goAway'] as Map<String, dynamic>)['timeLeft'];
      onNotice?.call('Session refreshing soon${timeLeft != null ? ' ($timeLeft)' : ''}.');
    }

    if (msg['toolCallCancellation'] is Map<String, dynamic>) {
      final ids = (msg['toolCallCancellation'] as Map<String, dynamic>)['ids'];
      if (ids is List) {
        for (final id in ids) {
          _cancelledToolIds.add(id.toString());
        }
      }
    }

    if (msg['toolCall'] is Map<String, dynamic>) {
      final fcs = (msg['toolCall'] as Map<String, dynamic>)['functionCalls'];
      if (fcs is List && fcs.isNotEmpty) {
        unawaited(_handleToolCalls(fcs));
      }
    }

    final sc = msg['serverContent'];
    if (sc is! Map<String, dynamic>) return;

    if (sc['interrupted'] == true) {
      interruptPlayback();
      _flushAssistantCaption();
    }

    final inTr = sc['inputTranscription'];
    if (inTr is Map<String, dynamic>) {
      final t = inTr['text']?.toString() ?? '';
      if (t.isNotEmpty) {
        if (_assistantCaption.trim().isNotEmpty) _flushAssistantCaption();
        _userCaption += t;
        onCaptions?.call(_userCaption.trim(), _assistantCaption.trim());
      }
      if (inTr['finished'] == true) _flushUserCaption();
    }

    final outTr = sc['outputTranscription'];
    if (outTr is Map<String, dynamic>) {
      final t = outTr['text']?.toString() ?? '';
      if (t.isNotEmpty) {
        if (_userCaption.trim().isNotEmpty) _flushUserCaption();
        _assistantCaption += t;
        onCaptions?.call(_userCaption.trim(), _assistantCaption.trim());
      }
      if (outTr['finished'] == true) _flushAssistantCaption();
    }

    final modelTurn = sc['modelTurn'];
    if (modelTurn is Map<String, dynamic> && modelTurn['parts'] is List) {
      for (final part in (modelTurn['parts'] as List)) {
        if (part is! Map<String, dynamic>) continue;
        final inlineData = part['inlineData'];
        if (inlineData is Map<String, dynamic>) {
          final mime = inlineData['mimeType']?.toString() ?? 'audio/pcm';
          final b64 = inlineData['data']?.toString();
          if (b64 != null && b64.isNotEmpty && mime.startsWith('audio/pcm')) {
            if (_userCaption.trim().isNotEmpty) _flushUserCaption();
            try {
              final pcm = base64Decode(b64);
              unawaited(
                _methodChannel.invokeMethod('writePlaybackPcm', {'pcm': pcm}).catchError((_) {}),
              );
            } catch (_) {
              // Skip malformed audio frame instead of crashing async zone
            }
          }
        }
      }
    }

    if (sc['turnComplete'] == true) {
      _flushPendingTranscripts();
      if (_hangupPending) {
        _hangupTurnDone = true;
        _maybeCompleteHangup(delayMs: _aiPlaying ? 280 : 500);
      }
    }
  }

  Future<void> _handleToolCalls(List<dynamic> rawCalls) async {
    final responses = <Map<String, dynamic>>[];

    for (final raw in rawCalls) {
      if (raw is! Map<String, dynamic>) continue;
      final id = (raw['id'] ?? 'fc-${DateTime.now().microsecondsSinceEpoch}').toString();
      final name = (raw['name'] ?? '').toString();
      if (name.isEmpty || _cancelledToolIds.contains(id)) continue;

      final args = (raw['args'] is Map<String, dynamic>)
          ? (raw['args'] as Map<String, dynamic>)
          : <String, dynamic>{};

      Map<String, dynamic> payload;
      if (onToolCall == null) {
        payload = {'error': 'Tool execution unavailable.'};
      } else {
        try {
          payload = await onToolCall!(LiveVoiceToolCall(id: id, name: name, args: args));
        } catch (e) {
          payload = {'error': e.toString().replaceFirst('Exception: ', '')};
        }
      }

      if (_cancelledToolIds.contains(id)) continue;
      responses.add({'id': id, 'name': name, 'response': payload});
    }

    if (responses.isNotEmpty) {
      _sendJson({
        'toolResponse': {'functionResponses': responses},
      });
    }
  }

  void _flushUserCaption() {
    final clean = _userCaption.trim();
    if (clean.isEmpty) return;
    _userCaption = '';
    onCaptions?.call('', _assistantCaption.trim());
    onTurn?.call(
      LiveVoiceTurn(
        id: 'lv-${++_turnSeq}-${DateTime.now().microsecondsSinceEpoch}',
        role: 'user',
        text: clean,
      ),
    );
  }

  void _flushAssistantCaption() {
    final clean = _assistantCaption.trim();
    if (clean.isEmpty) return;
    _assistantCaption = '';
    onCaptions?.call(_userCaption.trim(), '');
    onTurn?.call(
      LiveVoiceTurn(
        id: 'lv-${++_turnSeq}-${DateTime.now().microsecondsSinceEpoch}',
        role: 'assistant',
        text: clean,
      ),
    );
  }

  void _flushPendingTranscripts() {
    _flushUserCaption();
    _flushAssistantCaption();
  }

  void _setGateStreaming(bool active) {
    if (_gateStreaming == active) return;
    _gateStreaming = active;
    onStreamingChange?.call(active);
  }

  void _setState(LiveVoiceState next) {
    if (_state == next) return;
    _state = next;
    onStateChange?.call(next);
  }

  void _clearHangupTimers() {
    _hangupHardTimer?.cancel();
    _hangupHardTimer = null;
    _hangupTailTimer?.cancel();
    _hangupTailTimer = null;
  }

  void _maybeCompleteHangup({int delayMs = 280}) {
    if (!_hangupPending || !_hangupTurnDone || _aiPlaying) return;
    _hangupTailTimer?.cancel();
    _hangupTailTimer = Timer(Duration(milliseconds: delayMs), _finishAutoHangup);
  }

  void _finishAutoHangup() {
    if (_closingIntentionally) return;
    unawaited(disconnect());
    onAutoHangup?.call();
  }

  void _teardown(LiveVoiceState finalState) {
    _clearHangupTimers();
    final wsSub = _wsSub;
    _wsSub = null;
    if (wsSub != null) unawaited(wsSub.cancel());
    final audioSub = _audioSub;
    _audioSub = null;
    if (audioSub != null) unawaited(audioSub.cancel());
    final ws = _ws;
    _ws = null;
    if (ws != null) {
      try {
        unawaited(ws.close(1000).catchError((_) => null));
      } catch (_) {}
    }
    _setupReady = false;
    _audioPrepared = false;
    _aiPlaying = false;
    _gatePreRoll.clear();
    _gateHangoverLeft = 0;
    _setGateStreaming(false);
    _inputLevel = 0;
    _outputLevel = 0;
    onLevels?.call(0, 0);
    if (isAndroidSupported) {
      unawaited(_methodChannel.invokeMethod('stop').catchError((_) {}));
    }
    _setState(finalState);
  }
}
