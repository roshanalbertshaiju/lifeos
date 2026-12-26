import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../data/models/daily_os_models.dart';
import '../../data/repositories/daily_os_repository.dart';
import '../../data/services/sleep_watch_bridge.dart';

/// Isolated Sleep Session controller managing bedtime state, Android phone-pickup
/// wake detection, cross-device API sync, and morning check-in triggering.
class SleepSessionController extends ChangeNotifier {
  SleepSessionController({
    required this.repo,
    required this.onDataMutated,
    SleepWatchBridge? bridge,
  }) : _bridge = bridge ?? SleepWatchBridge();

  static const _prefActiveSleep = 'daily_os_active_sleep_v1';

  final DailyOsRepository repo;
  final VoidCallback onDataMutated;
  final SleepWatchBridge _bridge;

  ActiveSleepSession? _active;
  bool _saving = false;
  int _wakePromptRequestTick = 0;
  String? _dismissedPromptKey;

  ActiveSleepSession? get active => _active;
  bool get isSleeping => _active != null;
  bool get saving => _saving;

  /// Incremented whenever the native notification or wake detector explicitly
  /// requests opening the morning Wake-Up Check-in sheet.
  int get wakePromptRequestTick => _wakePromptRequestTick;

  DateTime? get bedtimeLocal => DailyOsDate.parseWallClockUtcToLocal(_active?.sleepStartIso);

  String get _sessionKey => _active == null ? '' : '${_active!.targetDate}|${_active!.sleepStartIso}';

  Future<void> init() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_prefActiveSleep);
      if (raw != null && raw.isNotEmpty) {
        final decoded = jsonDecode(raw);
        if (decoded is Map<String, dynamic>) {
          final parsed = ActiveSleepSession.fromJson(decoded);
          if (parsed.targetDate.isNotEmpty && parsed.sleepStartIso.isNotEmpty) {
            _active = parsed;
          }
        }
      }
    } catch (_) {
      // Ignore malformed local state
    }

    _bridge.setNotificationTapHandler(_onNativeNotificationTapped);
    await refreshNativeWakeState(requestPromptIfReady: true);
    notifyListeners();
  }

  void _onNativeNotificationTapped(NativeWakeState native) {
    _mergeNativeWakeState(native, forcePrompt: true);
  }

  Future<bool> refreshNativeWakeState({
    int dayResetHour = 4,
    bool requestPromptIfReady = false,
  }) async {
    final native = await _bridge.getPendingWakeState(consumeOpenFlag: true);
    return _mergeNativeWakeState(
      native,
      dayResetHour: dayResetHour,
      forcePrompt: native.openWakeCheckin,
      requestPromptIfReady: requestPromptIfReady,
    );
  }

  bool _mergeNativeWakeState(
    NativeWakeState native, {
    int dayResetHour = 4,
    bool forcePrompt = false,
    bool requestPromptIfReady = false,
  }) {
    var changed = false;

    // Recover active session from native prefs if Flutter prefs missed it
    if (_active == null &&
        native.active &&
        native.targetDate != null &&
        native.targetDate!.isNotEmpty &&
        native.bedtimeIso != null &&
        native.bedtimeIso!.isNotEmpty) {
      _active = ActiveSleepSession(
        targetDate: native.targetDate!,
        sleepStartIso: native.bedtimeIso!,
        detectedWakeAt: native.detectedWakeLocal,
      );
      changed = true;
    } else if (_active != null &&
        native.detectedWakeLocal != null &&
        _active!.detectedWakeAt == null) {
      _active = _active!.copyWith(detectedWakeAt: native.detectedWakeLocal);
      changed = true;
    }

    if (changed) {
      unawaited(_persistLocal());
    }

    if (forcePrompt && _active != null) {
      _dismissedPromptKey = null;
      _wakePromptRequestTick++;
      notifyListeners();
      return true;
    }

    final shouldAuto = shouldAutoPromptWake(dayResetHour: dayResetHour);
    if (shouldAuto && requestPromptIfReady) {
      _wakePromptRequestTick++;
      notifyListeners();
      return true;
    }

    if (changed) notifyListeners();
    return shouldAuto;
  }

  /// Syncs active sleep state from a freshly fetched [TodayPayload] so mobile and web
  /// stay in lockstep across devices.
  void syncFromServerToday(TodayPayload payload) {
    final serverActive = payload.activeSleep;

    // If the date our local session targeted now has a completed sleepEnd on the server,
    // another device already logged the wake-up — clear local sleep mode!
    if (_active != null &&
        payload.date == _active!.targetDate &&
        payload.dailyLog.sleepEnd != null) {
      _active = null;
      _dismissedPromptKey = null;
      unawaited(_persistLocal());
      unawaited(_bridge.stopSleepWatch());
      notifyListeners();
      return;
    }

    if (serverActive != null) {
      final isDifferent = _active == null ||
          _active!.targetDate != serverActive.targetDate ||
          _active!.sleepStartIso != serverActive.sleepStartIso;
      if (isDifferent) {
        final preservedWake =
            (_active != null && _active!.targetDate == serverActive.targetDate)
                ? _active!.detectedWakeAt
                : null;
        _active = serverActive.copyWith(detectedWakeAt: preservedWake);
        unawaited(_persistLocal());
        final bedLocal = DailyOsDate.parseWallClockUtcToLocal(serverActive.sleepStartIso);
        if (bedLocal != null && preservedWake == null) {
          unawaited(
            _bridge.startSleepWatch(
              bedtimeLocal: bedLocal,
              bedtimeIso: serverActive.sleepStartIso,
              bedtimeLabel: DailyOsDate.formatLocalClock(bedLocal),
              targetDate: serverActive.targetDate,
            ),
          );
        }
        if (shouldAutoPromptWake(dayResetHour: payload.settings.dayResetHour)) {
          _wakePromptRequestTick++;
        }
        notifyListeners();
      }
    }
  }

  /// Returns true when we should pop the Good Morning check-in sheet automatically.
  bool shouldAutoPromptWake({int dayResetHour = 4, DateTime? now}) {
    final session = _active;
    if (session == null) return false;
    if (_dismissedPromptKey == _sessionKey) return false;
    if (session.detectedWakeAt != null) return true;
    final bed = DailyOsDate.parseWallClockUtcToLocal(session.sleepStartIso);
    if (bed == null) return false;
    return DailyOsDate.shouldPromptMorningCheckin(
      bed,
      session.targetDate,
      now: now,
      dayResetHour: dayResetHour,
    );
  }

  void dismissWakePromptForNow() {
    if (_active == null) return;
    _dismissedPromptKey = _sessionKey;
    unawaited(_bridge.dismissWakeNotification());
  }

  /// Marks "Going to Sleep" (now or at a chosen local time), saves to API, and arms Android unlock detection.
  Future<void> startSleep(DateTime bedtimeLocal) async {
    final normalized = DateTime(
      bedtimeLocal.year,
      bedtimeLocal.month,
      bedtimeLocal.day,
      bedtimeLocal.hour,
      bedtimeLocal.minute,
    );
    final targetDate = DailyOsDate.sleepTargetDate(normalized);
    final bedtimeIso = DailyOsDate.toWallClockUtcIso(normalized);
    final previous = _active;

    _active = ActiveSleepSession(
      targetDate: targetDate,
      sleepStartIso: bedtimeIso,
    );
    _dismissedPromptKey = null;
    _saving = true;
    notifyListeners();

    await _persistLocal();
    await _bridge.startSleepWatch(
      bedtimeLocal: normalized,
      bedtimeIso: bedtimeIso,
      bedtimeLabel: DailyOsDate.formatLocalClock(normalized),
      targetDate: targetDate,
    );

    try {
      // If user edited bedtime across a targetDate boundary, clear stale pending sleepStart on previous date
      if (previous != null && previous.targetDate != targetDate) {
        await repo.upsertDailyLog(previous.targetDate, {
          'sleepStart': null,
          'sleepEnd': null,
          'sleepQuality': null,
        });
      }
      await repo.upsertDailyLog(targetDate, {
        'sleepStart': bedtimeIso,
        'sleepEnd': null,
        'sleepQuality': null,
      });
      onDataMutated();
    } catch (_) {
      // Keep local active sleep intact so morning check-in still fires even if offline
      rethrow;
    } finally {
      _saving = false;
      notifyListeners();
    }
  }

  /// Arms local + Android sleep watch after Evening Shutdown has already written `sleepStart` atomically.
  Future<void> armAfterShutdown(DateTime bedtimeLocal) async {
    final normalized = DateTime(
      bedtimeLocal.year,
      bedtimeLocal.month,
      bedtimeLocal.day,
      bedtimeLocal.hour,
      bedtimeLocal.minute,
    );
    final targetDate = DailyOsDate.sleepTargetDate(normalized);
    final bedtimeIso = DailyOsDate.toWallClockUtcIso(normalized);

    _active = ActiveSleepSession(
      targetDate: targetDate,
      sleepStartIso: bedtimeIso,
    );
    _dismissedPromptKey = null;
    notifyListeners();

    await _persistLocal();
    await _bridge.startSleepWatch(
      bedtimeLocal: normalized,
      bedtimeIso: bedtimeIso,
      bedtimeLabel: DailyOsDate.formatLocalClock(normalized),
      targetDate: targetDate,
    );
  }

  /// Completes sleep in the morning with wake time and sleep quality rating (1–5).
  Future<String> completeSleep({
    required DateTime bedtimeLocal,
    required DateTime wakeLocal,
    required int quality,
  }) async {
    final prev = _active;
    final bedNorm = DateTime(
      bedtimeLocal.year,
      bedtimeLocal.month,
      bedtimeLocal.day,
      bedtimeLocal.hour,
      bedtimeLocal.minute,
    );
    var wakeNorm = DateTime(
      wakeLocal.year,
      wakeLocal.month,
      wakeLocal.day,
      wakeLocal.hour,
      wakeLocal.minute,
    );
    if (!wakeNorm.isAfter(bedNorm)) {
      wakeNorm = wakeNorm.add(const Duration(days: 1));
    }

    final targetDate = prev?.targetDate ?? DailyOsDate.sleepTargetDate(bedNorm);
    final startIso = DailyOsDate.toWallClockUtcIso(bedNorm);
    final endIso = DailyOsDate.toWallClockUtcIso(wakeNorm);

    _saving = true;
    notifyListeners();

    try {
      await repo.upsertDailyLog(targetDate, {
        'sleepStart': startIso,
        'sleepEnd': endIso,
        'sleepQuality': quality.clamp(1, 5),
      });
      _active = null;
      _dismissedPromptKey = null;
      await _persistLocal();
      await _bridge.stopSleepWatch();
      onDataMutated();
      return targetDate;
    } finally {
      _saving = false;
      notifyListeners();
    }
  }

  /// Cancels an active "Going to Sleep" session (e.g., decided to stay up).
  Future<void> cancelSleep() async {
    final prev = _active;
    _active = null;
    _dismissedPromptKey = null;
    notifyListeners();

    await _persistLocal();
    await _bridge.stopSleepWatch();

    if (prev != null) {
      try {
        await repo.upsertDailyLog(prev.targetDate, {
          'sleepStart': null,
          'sleepEnd': null,
          'sleepQuality': null,
        });
        onDataMutated();
      } catch (_) {
        // Ignore offline cancellation error
      }
    }
  }

  Future<void> clearLocalOnly() async {
    _active = null;
    _dismissedPromptKey = null;
    await _persistLocal();
    await _bridge.stopSleepWatch();
    notifyListeners();
  }

  Future<void> _persistLocal() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      if (_active == null) {
        await prefs.remove(_prefActiveSleep);
      } else {
        await prefs.setString(_prefActiveSleep, jsonEncode(_active!.toJson()));
      }
    } catch (_) {
      // Ignore storage errors
    }
  }

  bool _disposed = false;

  @override
  void notifyListeners() {
    if (_disposed) return;
    super.notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _bridge.setNotificationTapHandler(null);
    super.dispose();
  }
}
