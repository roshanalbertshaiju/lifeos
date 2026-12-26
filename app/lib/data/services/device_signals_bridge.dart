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
    void Function({String? taskId, String? taskTitle})? onFocusDriftTap,
    ValueChanged<String>? onVoiceRitualTap,
    VoidCallback? onBedtimeCueTap,
    VoidCallback? onWorkoutTap,
    VoidCallback? onWeeklyReviewTap,
    ValueChanged<String>? onFocusNotificationAction,
    ValueChanged<String>? onTaskMarkDoneFromNotif,
    void Function({required String bedtimeIso, required String targetDate})? onSleepWatchStartedFromNotif,
  }) {
    if (!isAndroid) return;
    if (onShutdownTap == null &&
        onFocusDriftTap == null &&
        onVoiceRitualTap == null &&
        onBedtimeCueTap == null &&
        onWorkoutTap == null &&
        onWeeklyReviewTap == null &&
        onFocusNotificationAction == null &&
        onTaskMarkDoneFromNotif == null &&
        onSleepWatchStartedFromNotif == null) {
      _channel.setMethodCallHandler(null);
      return;
    }
    _channel.setMethodCallHandler((call) async {
      switch (call.method) {
        case 'onShutdownNotificationTapped':
          onShutdownTap?.call();
          break;
        case 'onFocusDriftNotificationTapped':
          String? taskId;
          String? taskTitle;
          if (call.arguments is Map) {
            final map = call.arguments as Map<Object?, Object?>;
            taskId = map['taskId'] as String?;
            taskTitle = map['taskTitle'] as String?;
          }
          onFocusDriftTap?.call(taskId: taskId, taskTitle: taskTitle);
          break;
        case 'onVoiceRitualNotificationTapped':
          final mode = call.arguments?.toString();
          if (mode != null && mode.isNotEmpty) {
            onVoiceRitualTap?.call(mode);
          }
          break;
        case 'onBedtimeCueNotificationTapped':
          onBedtimeCueTap?.call();
          break;
        case 'onWorkoutNotificationTapped':
          onWorkoutTap?.call();
          break;
        case 'onWeeklyReviewNotificationTapped':
          onWeeklyReviewTap?.call();
          break;
        case 'onFocusNotificationAction':
          final action = call.arguments?.toString();
          if (action != null && action.isNotEmpty) {
            onFocusNotificationAction?.call(action);
          }
          break;
        case 'onTaskMarkDoneFromNotif':
          final id = call.arguments?.toString();
          if (id != null && id.isNotEmpty) {
            onTaskMarkDoneFromNotif?.call(id);
          }
          break;
        case 'onSleepWatchStartedFromNotif':
          if (call.arguments is Map) {
            final map = call.arguments as Map<Object?, Object?>;
            final iso = map['bedtimeIso'] as String?;
            final targetDate = map['targetDate'] as String?;
            if (iso != null && iso.isNotEmpty && targetDate != null && targetDate.isNotEmpty) {
              onSleepWatchStartedFromNotif?.call(bedtimeIso: iso, targetDate: targetDate);
            }
          }
          break;
      }
    });
  }

  void clearSignalTapHandlers() {
    _channel.setMethodCallHandler(null);
  }

  void setShutdownTapHandler(VoidCallback? handler) {
    setSignalTapHandlers(onShutdownTap: handler);
  }

  Future<void> markWorkoutLoggedToday(String isoDate) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('markWorkoutLoggedToday', {
        'isoDate': isoDate,
      });
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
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
    bool lateNightEnabled = false,
    int lateNightHour = 22,
    int lateNightMinute = 30,
  }) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('scheduleFocusDriftReminder', {
        'enabled': enabled,
        'hour': hour,
        'minute': minute,
        'limitMins': limitMins,
        'dayResetHour': dayResetHour,
        'lateNightEnabled': lateNightEnabled,
        'lateNightHour': lateNightHour,
        'lateNightMinute': lateNightMinute,
      });
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<void> scheduleBedtimeCue({
    required bool enabled,
    int bedtimeHour = 23,
    int bedtimeMinute = 0,
    int leadMins = 30,
    int dayResetHour = 4,
  }) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('scheduleBedtimeCue', {
        'enabled': enabled,
        'bedtimeHour': bedtimeHour,
        'bedtimeMinute': bedtimeMinute,
        'leadMins': leadMins,
        'dayResetHour': dayResetHour,
      });
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<void> updateFocusTimerNotification({
    required bool active,
    required bool running,
    required String mode,
    required String label,
    String? taskId,
    required int targetSec,
    required int elapsedSec,
  }) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('updateFocusTimerNotification', {
        'active': active,
        'running': running,
        'mode': mode,
        'label': label,
        'taskId': taskId,
        'targetSec': targetSec,
        'elapsedSec': elapsedSec,
      });
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<String?> consumePendingFocusAction() async {
    if (!isAndroid) return null;
    try {
      return await _channel.invokeMethod<String>('consumePendingFocusAction');
    } on MissingPluginException {
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<void> scheduleMorningTop3({
    required bool enabled,
    int hour = 8,
    int minute = 30,
    int dayResetHour = 4,
  }) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('scheduleMorningTop3', {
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

  Future<void> scheduleTaskReminder({
    required bool enabled,
    int hour = 17,
    int minute = 0,
    int dayResetHour = 4,
  }) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('scheduleTaskReminder', {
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

  Future<void> syncTodayNudgeContext({
    required String isoDate,
    String? top3Title,
    String? top3TaskId,
    required bool top3StartedOrDone,
    String? dueTaskId,
    String? dueTaskTitle,
    required int dueTaskCount,
    required bool workoutLogged,
  }) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('syncTodayNudgeContext', {
        'isoDate': isoDate,
        'top3Title': top3Title,
        'top3TaskId': top3TaskId,
        'top3StartedOrDone': top3StartedOrDone,
        'dueTaskId': dueTaskId,
        'dueTaskTitle': dueTaskTitle,
        'dueTaskCount': dueTaskCount,
        'workoutLogged': workoutLogged,
      });
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<void> scheduleWorkoutRestTimer(int durationSec) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('scheduleWorkoutRestTimer', {
        'durationSec': durationSec,
      });
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<void> scheduleWorkoutCue({
    required bool enabled,
    int hour = 18,
    int minute = 0,
    int dayResetHour = 4,
  }) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('scheduleWorkoutCue', {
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

  Future<void> scheduleWeeklyReview({
    required bool enabled,
    int dayOfWeek = 1, // Calendar.SUNDAY
    int hour = 19,
    int minute = 0,
  }) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('scheduleWeeklyReview', {
        'enabled': enabled,
        'dayOfWeek': dayOfWeek,
        'hour': hour,
        'minute': minute,
      });
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<void> markWeeklyReviewDone(String weekKey) async {
    if (!isAndroid) return;
    try {
      await _channel.invokeMethod<void>('markWeeklyReviewDone', {
        'weekKey': weekKey,
      });
    } on MissingPluginException {
      // Safe no-op
    } catch (_) {
      // Ignore
    }
  }

  Future<Map<String, dynamic>> consumePendingProactiveNav() async {
    if (!isAndroid) return const {};
    try {
      final res = await _channel.invokeMethod<Map<Object?, Object?>>('consumePendingProactiveNav');
      if (res == null) return const {};
      return res.map((k, v) => MapEntry(k.toString(), v));
    } on MissingPluginException {
      return const {};
    } catch (_) {
      return const {};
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
