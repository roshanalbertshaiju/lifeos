import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// Platform channel bridge for Android-native zero-friction behavioral signals:
/// 1. Daily screen time via UsageStatsManager (zero-tap Phone telemetry)
/// 2. Single quiet evening Shutdown reminder via AlarmManager + BroadcastReceiver
/// Gracefully no-ops on non-Android platforms and in unit/widget tests.
class DeviceSignalsBridge {
  DeviceSignalsBridge({MethodChannel? channel})
      : _channel = channel ?? const MethodChannel('com.dailyos.daily_os_app/device_signals');

  final MethodChannel _channel;

  bool get isAndroid => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  void setSignalTapHandlers({
    VoidCallback? onShutdownTap,
    VoidCallback? onFocusDriftTap,
    ValueChanged<String>? onVoiceRitualTap,
  }) {
    if (!isAndroid) return;
    if (onShutdownTap == null && onFocusDriftTap == null && onVoiceRitualTap == null) {
      _channel.setMethodCallHandler(null);
      return;
    }
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'onShutdownNotificationTapped') {
        onShutdownTap?.call();
      } else if (call.method == 'onFocusDriftNotificationTapped') {
        onFocusDriftTap?.call();
      } else if (call.method == 'onVoiceRitualNotificationTapped') {
        final mode = call.arguments?.toString();
        if (mode != null && mode.isNotEmpty) {
          onVoiceRitualTap?.call(mode);
        }
      }
    });
  }

  void setShutdownTapHandler(VoidCallback? handler) {
    setSignalTapHandlers(onShutdownTap: handler);
  }

  Future<bool> hasUsageAccess() async {
    if (!isAndroid) return false;
    try {
      return (await _channel.invokeMethod<bool>('hasUsageAccess')) ?? false;
    } on MissingPluginException {
      return false;
    } catch (_) {
      return false;
    }
  }

  Future<void> openUsageAccessSettings() async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('openUsageAccessSettings');
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<int?> getTodayScreenTimeMins({int dayResetHour = 4}) async {
    if (!isAndroid) return null;
    try {
      final res = await _channel.invokeMethod<int>(
        'getTodayScreenTimeMins',
        {'dayResetHour': dayResetHour},
      );
      return res;
    } on MissingPluginException {
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<void> scheduleShutdownReminder({
    required bool enabled,
    int hour = 21,
    int minute = 30,
    int dayResetHour = 4,
  }) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('scheduleShutdownReminder', {
        'enabled': enabled,
        'hour': hour,
        'minute': minute,
        'dayResetHour': dayResetHour,
      });
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<void> markShutdownSealed(String isoDate) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('markShutdownSealed', {'date': isoDate});
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<bool> consumePendingOpenShutdown() async {
    if (!isAndroid) return false;
    try {
      return (await _channel.invokeMethod<bool>('consumePendingOpenShutdown')) ?? false;
    } on MissingPluginException {
      return false;
    } catch (_) {
      return false;
    }
  }

  Future<void> scheduleFocusDriftReminder({
    required bool enabled,
    int hour = 15,
    int minute = 0,
    int limitMins = 120,
    int dayResetHour = 4,
  }) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('scheduleFocusDriftReminder', {
        'enabled': enabled,
        'hour': hour,
        'minute': minute,
        'limitMins': limitMins,
        'dayResetHour': dayResetHour,
      });
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<void> markTodayProgressActive(String isoDate) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('markTodayProgressActive', {'date': isoDate});
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<bool> consumePendingOpenFocusZen() async {
    if (!isAndroid) return false;
    try {
      return (await _channel.invokeMethod<bool>('consumePendingOpenFocusZen')) ?? false;
    } on MissingPluginException {
      return false;
    } catch (_) {
      return false;
    }
  }

  Future<String?> consumePendingVoiceRitual() async {
    if (!isAndroid) return null;
    try {
      return await _channel.invokeMethod<String>('consumePendingVoiceRitual');
    } on MissingPluginException {
      return null;
    } catch (_) {
      return null;
    }
  }
}
