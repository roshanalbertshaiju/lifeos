import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

class NativeWakeState {
  const NativeWakeState({
    required this.active,
    this.bedtimeEpochMs,
    this.bedtimeIso,
    this.targetDate,
    this.detectedWakeEpochMs,
    this.openWakeCheckin = false,
  });

  final bool active;
  final int? bedtimeEpochMs;
  final String? bedtimeIso;
  final String? targetDate;
  final int? detectedWakeEpochMs;
  final bool openWakeCheckin;

  DateTime? get detectedWakeLocal =>
      detectedWakeEpochMs != null && detectedWakeEpochMs! > 0
          ? DateTime.fromMillisecondsSinceEpoch(detectedWakeEpochMs!)
          : null;

  factory NativeWakeState.fromMap(Map<Object?, Object?>? raw) {
    if (raw == null) {
      return const NativeWakeState(active: false);
    }
    return NativeWakeState(
      active: raw['active'] == true,
      bedtimeEpochMs: (raw['bedtimeEpochMs'] as num?)?.toInt(),
      bedtimeIso: raw['bedtimeIso'] as String?,
      targetDate: raw['targetDate'] as String?,
      detectedWakeEpochMs: (raw['detectedWakeEpochMs'] as num?)?.toInt(),
      openWakeCheckin: raw['openWakeCheckin'] == true,
    );
  }
}

/// Platform channel bridge to Android's [SleepWatchService] for overnight unlock
/// detection (ACTION_USER_PRESENT) and morning check-in notifications.
/// Gracefully no-ops on non-Android platforms and in unit/widget tests.
class SleepWatchBridge {
  SleepWatchBridge({MethodChannel? channel})
      : _channel = channel ?? const MethodChannel('com.dailyos.daily_os_app/sleep_watch');

  final MethodChannel _channel;

  bool get _isAndroid => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  void setNotificationTapHandler(void Function(NativeWakeState state)? handler) {
    if (!_isAndroid) return;
    if (handler == null) {
      _channel.setMethodCallHandler(null);
      return;
    }
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'onWakeNotificationTapped') {
        final map = call.arguments is Map ? call.arguments as Map<Object?, Object?> : null;
        handler(NativeWakeState.fromMap(map));
      }
    });
  }

  Future<void> startSleepWatch({
    required DateTime bedtimeLocal,
    required String bedtimeIso,
    required String bedtimeLabel,
    required String targetDate,
    int minSleepMins = 180,
  }) async {
    if (!_isAndroid) return;
    try {
      await _channel.invokeMethod<void>('startSleepWatch', {
        'bedtimeEpochMs': bedtimeLocal.millisecondsSinceEpoch,
        'bedtimeIso': bedtimeIso,
        'bedtimeLabel': bedtimeLabel,
        'targetDate': targetDate,
        'minSleepMins': minSleepMins,
      });
    } on MissingPluginException {
      // Safe no-op in tests or unsupported runners
    } catch (_) {
      // Ignore native notification / FGS errors
    }
  }

  Future<void> stopSleepWatch() async {
    if (!_isAndroid) return;
    try {
      await _channel.invokeMethod<void>('stopSleepWatch');
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<void> dismissWakeNotification() async {
    if (!_isAndroid) return;
    try {
      await _channel.invokeMethod<void>('dismissWakeNotification');
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<NativeWakeState> getPendingWakeState({bool consumeOpenFlag = false}) async {
    if (!_isAndroid) return const NativeWakeState(active: false);
    try {
      final res = await _channel.invokeMethod<Map<Object?, Object?>>(
        'getPendingWakeState',
        {'consumeOpenFlag': consumeOpenFlag},
      );
      return NativeWakeState.fromMap(res);
    } on MissingPluginException {
      return const NativeWakeState(active: false);
    } catch (_) {
      return const NativeWakeState(active: false);
    }
  }
}
