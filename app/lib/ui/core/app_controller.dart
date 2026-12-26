import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../../data/repositories/daily_os_repository.dart';
import '../../data/services/device_signals_bridge.dart';
import '../../data/services/supabase_config.dart';
import 'sleep_controller.dart';

/// Isolated Focus Timer notifier so 1-second timer ticks ONLY rebuild
/// compact focus timer UI leaves — never MaterialApp or full screens.
class FocusTimerController extends ChangeNotifier {
  FocusTimerController({required this.repo, required this.onSessionLogged});

  final DailyOsRepository repo;
  final VoidCallback onSessionLogged;

  bool _active = false;
  bool _running = false;
  String _mode = 'pomodoro';
  int _targetSec = 25 * 60;
  int _accumulatedSec = 0;
  DateTime? _startedAt;
  String _label = 'Deep Work';
  String? _taskId;
  String? _projectId;
  bool _logging = false;
  Timer? _ticker;

  bool get active => _active;
  bool get running => _running;
  String get mode => _mode;
  int get targetSec => _targetSec;
  String get label => _label;
  String? get taskId => _taskId;
  bool get logging => _logging;

  int get elapsedSec {
    final runningDelta = (_running && _startedAt != null)
        ? DateTime.now().difference(_startedAt!).inSeconds.clamp(0, 86400)
        : 0;
    return _accumulatedSec + runningDelta;
  }

  int get displaySec {
    if (_mode == 'pomodoro') {
      final rem = _targetSec - elapsedSec;
      return rem > 0 ? rem : 0;
    }
    return elapsedSec;
  }

  double get progress {
    if (!_active || _mode != 'pomodoro' || _targetSec <= 0) return 0;
    return (elapsedSec / _targetSec).clamp(0.0, 1.0);
  }

  void start({
    String? taskId,
    String? projectId,
    String? label,
    int pomodoroMins = 25,
  }) {
    _active = true;
    _running = true;
    _targetSec = pomodoroMins * 60;
    _accumulatedSec = 0;
    _startedAt = DateTime.now();
    _taskId = taskId;
    _projectId = projectId;
    _label = (label != null && label.trim().isNotEmpty) ? label.trim() : 'Deep Work';
    _ensureTicker();
    notifyListeners();
  }

  void togglePause() {
    if (!_active) {
      start();
      return;
    }
    if (_running && _startedAt != null) {
      _accumulatedSec += DateTime.now().difference(_startedAt!).inSeconds.clamp(0, 86400);
      _startedAt = null;
      _running = false;
      _ticker?.cancel();
    } else {
      _running = true;
      _startedAt = DateTime.now();
      _ensureTicker();
    }
    notifyListeners();
  }

  void toggleMode() {
    _mode = _mode == 'pomodoro' ? 'stopwatch' : 'pomodoro';
    notifyListeners();
  }

  Future<void> logSession({bool markTaskDone = false}) async {
    if (_logging) return;
    final mins = (elapsedSec / 60).round().clamp(1, 600);
    final linkedTaskId = _taskId;
    _logging = true;
    notifyListeners();
    try {
      await repo.createFocusSession({
        'taskId': linkedTaskId,
        'projectId': _projectId,
        'durationMins': mins,
        'mode': _mode,
        'note': _label,
      });
      if (markTaskDone && linkedTaskId != null) {
        await repo.updateTask(linkedTaskId, {'status': 'done'});
      }
      discard();
      onSessionLogged();
    } finally {
      _logging = false;
      notifyListeners();
    }
  }

  void discard() {
    _ticker?.cancel();
    _active = false;
    _running = false;
    _accumulatedSec = 0;
    _startedAt = null;
    _taskId = null;
    _projectId = null;
    _label = 'Deep Work';
    notifyListeners();
  }

  void _ensureTicker() {
    _ticker?.cancel();
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (_running) notifyListeners();
    });
  }

  @override
  void dispose() {
    _ticker?.cancel();
    super.dispose();
  }
}

/// Global app state: theme mode, Supabase Auth session, configurable API base URL,
/// active logical date, isolated Focus Timer, and cross-tab refresh trigger.
class AppController extends ChangeNotifier {
  AppController({required this.repo, this.supabaseEnabled = false}) {
    focusTimer = FocusTimerController(
      repo: repo,
      onSessionLogged: () {
        unawaited(signals.markTodayProgressActive(_currentDate));
        bumpRevision();
      },
    );
    sleep = SleepSessionController(repo: repo, onDataMutated: bumpRevision);
  }

  static const _prefTheme = 'daily_os_theme';
  static const _prefApiUrl = 'daily_os_api_url';
  static const _prefAuthMode = 'daily_os_auth_mode';
  static const _prefDriver = 'daily_os_driver';
  static const _prefShutdownReminder = 'daily_os_shutdown_reminder_enabled';
  static const _prefShutdownHour = 'daily_os_shutdown_reminder_hour';
  static const _prefShutdownMinute = 'daily_os_shutdown_reminder_minute';
  static const _prefFocusDriftEnabled = 'daily_os_focus_drift_enabled';
  static const _prefFocusDriftHour = 'daily_os_focus_drift_hour';
  static const _prefFocusDriftMinute = 'daily_os_focus_drift_minute';
  static const _prefFocusDriftLimit = 'daily_os_focus_drift_limit_mins';
  static const _prefAutoScreenTime = 'daily_os_auto_screen_time';
  static const _prefLastWaterCup = 'daily_os_last_water_cup_ml';

  final DailyOsRepository repo;
  final bool supabaseEnabled;
  late final FocusTimerController focusTimer;
  late final SleepSessionController sleep;
  final DeviceSignalsBridge signals = DeviceSignalsBridge();

  bool _shutdownReminderEnabled = false;
  int _shutdownReminderHour = 21;
  int _shutdownReminderMinute = 30;
  bool _focusDriftEnabled = false;
  int _focusDriftHour = 15;
  int _focusDriftMinute = 0;
  int _focusDriftLimitMins = 120;
  bool _autoScreenTimeEnabled = true;
  bool _hasUsageAccess = false;
  int _quickWaterCupMl = 250;
  int _shutdownPromptTick = 0;
  int _focusDriftPromptTick = 0;
  int _voiceRitualTick = 0;
  String? _pendingVoiceRitual;
  String? _pendingCoachPrompt;
  int _coachPromptTick = 0;

  bool get shutdownReminderEnabled => _shutdownReminderEnabled;
  int get shutdownReminderHour => _shutdownReminderHour;
  int get shutdownReminderMinute => _shutdownReminderMinute;
  bool get focusDriftEnabled => _focusDriftEnabled;
  int get focusDriftHour => _focusDriftHour;
  int get focusDriftMinute => _focusDriftMinute;
  int get focusDriftLimitMins => _focusDriftLimitMins;
  bool get autoScreenTimeEnabled => _autoScreenTimeEnabled;
  bool get hasUsageAccess => _hasUsageAccess;
  int get quickWaterCupMl => _quickWaterCupMl;
  int get shutdownPromptTick => _shutdownPromptTick;
  int get focusDriftPromptTick => _focusDriftPromptTick;
  int get voiceRitualTick => _voiceRitualTick;
  String? get pendingVoiceRitual => _pendingVoiceRitual;
  int get coachPromptTick => _coachPromptTick;
  String? get pendingCoachPrompt => _pendingCoachPrompt;

  void requestCoachPrompt(String prompt) {
    _pendingCoachPrompt = prompt;
    _coachPromptTick++;
    notifyListeners();
  }

  String? consumePendingCoachPrompt() {
    final p = _pendingCoachPrompt;
    _pendingCoachPrompt = null;
    return p;
  }

  void requestVoiceRitual(String mode) {
    _pendingVoiceRitual = mode;
    _voiceRitualTick++;
    notifyListeners();
  }

  String? consumePendingVoiceRitualMode() {
    final m = _pendingVoiceRitual;
    _pendingVoiceRitual = null;
    return m;
  }

  /// Narrow notifier for MaterialApp root (theme / boot / sign-in gate only).
  final ValueNotifier<({bool initialized, ThemeMode themeMode, bool requiresSignIn})> appShellState =
      ValueNotifier((initialized: false, themeMode: ThemeMode.dark, requiresSignIn: false));

  ThemeMode _themeMode = ThemeMode.dark;
  ThemeMode get themeMode => _themeMode;

  String _currentDate = DailyOsDate.logicalDate(DateTime.now());
  String _lastLogicalToday = DailyOsDate.logicalDate(DateTime.now());
  String get currentDate => _currentDate;

  int _revision = 0;
  int get revision => _revision;

  String _healthDriver = 'postgres';
  String _authMode = 'supabase';
  bool _isConnected = false;
  bool _initialized = false;
  int _pendingOutboxCount = 0;

  String get healthDriver => _healthDriver;
  String get authMode => _authMode;
  bool get isConnected => _isConnected;
  bool get initialized => _initialized;
  int get pendingOutboxCount => _pendingOutboxCount;

  Session? _session;
  String? _lastUserId;
  StreamSubscription<AuthState>? _authSub;

  Session? get session => _session;
  String? get userEmail => _session?.user.email;
  bool get isAuthenticated => _session != null;

  bool get requiresSignIn {
    if (!supabaseEnabled) return false;
    if (_authMode == 'dev-bypass') return false;
    return !isAuthenticated;
  }

  // Convenience delegators for existing callers
  bool get focusActive => focusTimer.active;
  bool get focusRunning => focusTimer.running;
  String get focusMode => focusTimer.mode;
  int get focusTargetSec => focusTimer.targetSec;
  String get focusLabel => focusTimer.label;
  bool get focusLogging => focusTimer.logging;
  int get focusElapsedSec => focusTimer.elapsedSec;
  int get focusDisplaySec => focusTimer.displaySec;
  double get focusProgress => focusTimer.progress;

  void _syncAppShellState() {
    final next = (
      initialized: _initialized,
      themeMode: _themeMode,
      requiresSignIn: requiresSignIn,
    );
    if (appShellState.value != next) {
      appShellState.value = next;
    }
  }

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    final savedTheme = prefs.getString(_prefTheme);
    if (savedTheme == 'light') {
      _themeMode = ThemeMode.light;
    }
    final savedUrl = prefs.getString(_prefApiUrl);
    if (savedUrl != null && savedUrl.trim().isNotEmpty) {
      repo.client.setBaseUrl(savedUrl);
    }
    final savedAuthMode = prefs.getString(_prefAuthMode);
    if (savedAuthMode != null && savedAuthMode.isNotEmpty) {
      _authMode = savedAuthMode;
    } else {
      final url = repo.client.baseUrl;
      final isLocal =
          url.contains('localhost') || url.contains('127.0.0.1') || url.contains('10.0.2.2');
      _authMode = isLocal ? 'dev-bypass' : 'supabase';
    }
    final savedDriver = prefs.getString(_prefDriver);
    if (savedDriver != null && savedDriver.isNotEmpty) {
      _healthDriver = savedDriver;
    }
    _shutdownReminderEnabled = prefs.getBool(_prefShutdownReminder) ?? false;
    _shutdownReminderHour = prefs.getInt(_prefShutdownHour) ?? 21;
    _shutdownReminderMinute = prefs.getInt(_prefShutdownMinute) ?? 30;
    _focusDriftEnabled = prefs.getBool(_prefFocusDriftEnabled) ?? false;
    _focusDriftHour = prefs.getInt(_prefFocusDriftHour) ?? 15;
    _focusDriftMinute = prefs.getInt(_prefFocusDriftMinute) ?? 0;
    _focusDriftLimitMins = (prefs.getInt(_prefFocusDriftLimit) ?? 120).clamp(30, 600);
    _autoScreenTimeEnabled = prefs.getBool(_prefAutoScreenTime) ?? true;
    _quickWaterCupMl = (prefs.getInt(_prefLastWaterCup) ?? 250).clamp(50, 1500);

    signals.setSignalTapHandlers(
      onShutdownTap: () {
        _shutdownPromptTick++;
        notifyListeners();
      },
      onFocusDriftTap: () {
        _focusDriftPromptTick++;
        notifyListeners();
      },
      onVoiceRitualTap: (mode) {
        _pendingVoiceRitual = mode;
        _voiceRitualTick++;
        notifyListeners();
      },
    );
    _hasUsageAccess = await signals.hasUsageAccess();
    if (await signals.consumePendingOpenShutdown()) {
      _shutdownPromptTick++;
    }
    if (await signals.consumePendingOpenFocusZen()) {
      _focusDriftPromptTick++;
    }
    final pendingRitual = await signals.consumePendingVoiceRitual();
    if (pendingRitual != null && pendingRitual.isNotEmpty) {
      _pendingVoiceRitual = pendingRitual;
      _voiceRitualTick++;
    }
    // Re-arm daily evening Shutdown & Focus Drift alarms on app start so reboots never drop them
    if (_shutdownReminderEnabled) {
      unawaited(
        signals.scheduleShutdownReminder(
          enabled: true,
          hour: _shutdownReminderHour,
          minute: _shutdownReminderMinute,
        ),
      );
    }
    if (_focusDriftEnabled) {
      unawaited(
        signals.scheduleFocusDriftReminder(
          enabled: true,
          hour: _focusDriftHour,
          minute: _focusDriftMinute,
          limitMins: _focusDriftLimitMins,
        ),
      );
    }

    if (supabaseEnabled) {
      final auth = Supabase.instance.client.auth;
      _session = auth.currentSession;
      _lastUserId = _session?.user.id;
      _authSub = auth.onAuthStateChange.listen((data) {
        _session = data.session;
        final nextUserId = _session?.user.id;
        final userChanged = nextUserId != _lastUserId;
        _lastUserId = nextUserId;
        _syncAppShellState();
        // Only invalidate screen data when the authenticated user actually changes
        if (userChanged || data.event == AuthChangeEvent.signedOut) {
          _revision++;
          notifyListeners();
        }
        if (_session != null) {
          unawaited(flushOutboxIfNeeded());
        }
      });
    }

    await sleep.init();

    // Boot immediately from local prefs/session without blocking on network /health
    _pendingOutboxCount = await repo.getPendingOutboxCount();
    _initialized = true;
    _syncAppShellState();
    notifyListeners();

    // Refresh server health & flush any pending offline mutations silently in the background
    unawaited(checkHealth());
  }

  Future<void> flushOutboxIfNeeded() async {
    final res = await repo.flushOfflineOutbox();
    final changed = res.remaining != _pendingOutboxCount || res.synced > 0;
    _pendingOutboxCount = res.remaining;
    if (res.synced > 0) {
      _revision++;
    }
    if (changed) notifyListeners();
  }

  Future<void> onAppResumed() async {
    syncLogicalTodayIfStale();
    unawaited(refreshUsageAccess());
    await checkHealth();
  }

  Future<void> checkHealth() async {
    try {
      final h = await repo.getHealth();
      _isConnected = h.ok && h.dbReachable;
      _healthDriver = h.driver;
      _authMode = h.authMode;
      final prefs = await SharedPreferences.getInstance();
      unawaited(prefs.setString(_prefAuthMode, _authMode));
      unawaited(prefs.setString(_prefDriver, _healthDriver));
      if (_isConnected && !requiresSignIn) {
        final flushed = await repo.flushOfflineOutbox();
        _pendingOutboxCount = flushed.remaining;
        if (flushed.synced > 0) {
          _revision++;
        }
      } else {
        _pendingOutboxCount = await repo.getPendingOutboxCount();
      }
    } catch (_) {
      _isConnected = false;
      _pendingOutboxCount = await repo.getPendingOutboxCount();
      final url = repo.client.baseUrl;
      final isLocal =
          url.contains('localhost') || url.contains('127.0.0.1') || url.contains('10.0.2.2');
      _authMode = isLocal ? 'dev-bypass' : 'supabase';
    }
    _syncAppShellState();
    notifyListeners();
  }

  Future<void> signInWithEmail(String email, String password) async {
    if (!supabaseEnabled) throw Exception('Supabase is not configured.');
    final res = await Supabase.instance.client.auth.signInWithPassword(
      email: email.trim(),
      password: password,
    );
    _session = res.session;
    _lastUserId = _session?.user.id;
    _syncAppShellState();
    unawaited(flushOutboxIfNeeded());
    bumpRevision();
  }

  Future<bool> signUpWithEmail(String email, String password) async {
    if (!supabaseEnabled) throw Exception('Supabase is not configured.');
    final res = await Supabase.instance.client.auth.signUp(
      email: email.trim(),
      password: password,
      emailRedirectTo: kIsWeb ? null : SupabaseConfig.oauthRedirectUrl,
    );
    _session = res.session;
    _lastUserId = _session?.user.id;
    _syncAppShellState();
    if (_session != null) bumpRevision();
    return _session != null;
  }

  Future<void> signOut() async {
    if (!supabaseEnabled) return;
    await Supabase.instance.client.auth.signOut();
    _session = null;
    _lastUserId = null;
    _pendingOutboxCount = 0;
    await repo.clearLocalCache(includeOutbox: true);
    await sleep.clearLocalOnly();
    _syncAppShellState();
    bumpRevision();
  }

  Future<void> setApiBaseUrl(String url) async {
    repo.client.setBaseUrl(url);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefApiUrl, repo.client.baseUrl);
    await repo.clearLocalCache();
    await checkHealth();
    bumpRevision();
  }

  Future<void> setThemeMode(ThemeMode mode) async {
    _themeMode = mode;
    _syncAppShellState();
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefTheme, mode == ThemeMode.light ? 'light' : 'dark');
  }

  void toggleTheme() {
    unawaited(setThemeMode(_themeMode == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark));
  }

  Future<void> setQuickWaterCupMl(int ml) async {
    final clamped = ml.clamp(50, 1500);
    if (_quickWaterCupMl == clamped) return;
    _quickWaterCupMl = clamped;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_prefLastWaterCup, clamped);
  }

  Future<void> setShutdownReminder({
    required bool enabled,
    int? hour,
    int? minute,
    int dayResetHour = 4,
  }) async {
    _shutdownReminderEnabled = enabled;
    if (hour != null) _shutdownReminderHour = hour.clamp(0, 23);
    if (minute != null) _shutdownReminderMinute = minute.clamp(0, 59);
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_prefShutdownReminder, _shutdownReminderEnabled);
    await prefs.setInt(_prefShutdownHour, _shutdownReminderHour);
    await prefs.setInt(_prefShutdownMinute, _shutdownReminderMinute);
    await signals.scheduleShutdownReminder(
      enabled: _shutdownReminderEnabled,
      hour: _shutdownReminderHour,
      minute: _shutdownReminderMinute,
      dayResetHour: dayResetHour,
    );
  }

  Future<void> setFocusDriftReminder({
    required bool enabled,
    int? hour,
    int? minute,
    int? limitMins,
    int dayResetHour = 4,
  }) async {
    _focusDriftEnabled = enabled;
    if (hour != null) _focusDriftHour = hour.clamp(0, 23);
    if (minute != null) _focusDriftMinute = minute.clamp(0, 59);
    if (limitMins != null) _focusDriftLimitMins = limitMins.clamp(30, 600);
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_prefFocusDriftEnabled, _focusDriftEnabled);
    await prefs.setInt(_prefFocusDriftHour, _focusDriftHour);
    await prefs.setInt(_prefFocusDriftMinute, _focusDriftMinute);
    await prefs.setInt(_prefFocusDriftLimit, _focusDriftLimitMins);
    await signals.scheduleFocusDriftReminder(
      enabled: _focusDriftEnabled,
      hour: _focusDriftHour,
      minute: _focusDriftMinute,
      limitMins: _focusDriftLimitMins,
      dayResetHour: dayResetHour,
    );
  }

  Future<void> setAutoScreenTimeEnabled(bool enabled) async {
    _autoScreenTimeEnabled = enabled;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_prefAutoScreenTime, enabled);
  }

  Future<bool> refreshUsageAccess() async {
    final granted = await signals.hasUsageAccess();
    if (granted != _hasUsageAccess) {
      _hasUsageAccess = granted;
      notifyListeners();
    }
    return granted;
  }

  /// Queries Android UsageStatsManager for today's screen time when granted & enabled.
  /// Returns the synced minutes if updated, or null if skipped/unavailable.
  Future<int?> syncNativeScreenTime({
    required String date,
    required int? currentLoggedMins,
    int dayResetHour = 4,
  }) async {
    if (!signals.isAndroid || !_autoScreenTimeEnabled) return null;
    final granted = await refreshUsageAccess();
    if (!granted) return null;
    final mins = await signals.getTodayScreenTimeMins(dayResetHour: dayResetHour);
    if (mins == null || mins <= 0) return null;
    if (currentLoggedMins != null && mins <= currentLoggedMins) return currentLoggedMins;
    try {
      await repo.upsertDailyLog(date, {'phoneMinsManual': mins});
      return mins;
    } catch (_) {
      return null;
    }
  }

  void setDate(String nextDate) {
    if (_currentDate == nextDate) return;
    _currentDate = nextDate;
    notifyListeners();
  }

  /// Advances [currentDate] automatically when the logical calendar day rolls over
  /// overnight while the app was viewing "today".
  void syncLogicalTodayIfStale({int dayResetHour = 4}) {
    final nowLogical = DailyOsDate.logicalDate(DateTime.now(), resetHour: dayResetHour);
    if (nowLogical != _lastLogicalToday) {
      final wasViewingPreviousToday = _currentDate == _lastLogicalToday;
      _lastLogicalToday = nowLogical;
      if (wasViewingPreviousToday) {
        _currentDate = nowLogical;
        notifyListeners();
      }
    }
  }

  void bumpRevision() {
    _revision++;
    notifyListeners();
  }

  void startFocus({
    String? taskId,
    String? projectId,
    String? label,
    int pomodoroMins = 25,
  }) =>
      focusTimer.start(
        taskId: taskId,
        projectId: projectId,
        label: label,
        pomodoroMins: pomodoroMins,
      );

  void toggleFocusPause() => focusTimer.togglePause();
  void toggleFocusMode() => focusTimer.toggleMode();
  Future<void> logFocusSession({bool markTaskDone = false}) =>
      focusTimer.logSession(markTaskDone: markTaskDone);
  void discardFocus() => focusTimer.discard();

  @override
  void dispose() {
    signals.setShutdownTapHandler(null);
    _authSub?.cancel();
    focusTimer.dispose();
    sleep.dispose();
    repo.client.close();
    appShellState.dispose();
    super.dispose();
  }
}

String formatTimerClock(int sec) {
  final m = sec ~/ 60;
  final s = sec % 60;
  return '${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
}
