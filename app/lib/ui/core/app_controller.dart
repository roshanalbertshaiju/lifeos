import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../../data/models/daily_os_models.dart';
import '../../data/repositories/daily_os_repository.dart';
import '../../data/services/device_signals_bridge.dart';
import '../../data/services/supabase_config.dart';
import 'sleep_controller.dart';

/// Isolated Focus Timer notifier so 1-second timer ticks ONLY rebuild
/// compact focus timer UI leaves — never MaterialApp or full screens.
class FocusTimerController extends ChangeNotifier {
  FocusTimerController({
    required this.repo,
    required this.onSessionLogged,
    this.onNotificationSync,
  });

  final DailyOsRepository repo;
  final VoidCallback onSessionLogged;
  final void Function({
    required bool active,
    required bool running,
    required String mode,
    required String label,
    String? taskId,
    required int targetSec,
    required int elapsedSec,
  })? onNotificationSync;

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
    _syncNotif();
    notifyListeners();
  }

  void _syncNotif() {
    onNotificationSync?.call(
      active: _active,
      running: _running,
      mode: _mode,
      label: _label,
      taskId: _taskId,
      targetSec: _targetSec,
      elapsedSec: elapsedSec,
    );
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
    _syncNotif();
    notifyListeners();
  }

  void toggleMode() {
    _mode = _mode == 'pomodoro' ? 'stopwatch' : 'pomodoro';
    _syncNotif();
    notifyListeners();
  }

  void startBreak5m() {
    _active = true;
    _running = true;
    _mode = 'pomodoro';
    _targetSec = 5 * 60;
    _accumulatedSec = 0;
    _startedAt = DateTime.now();
    _label = '5m Recovery Break';
    _taskId = null;
    _projectId = null;
    _ensureTicker();
    _syncNotif();
    notifyListeners();
  }

  void keepGoing() {
    if (!_active) return;
    if (_running && _startedAt != null) {
      _accumulatedSec += DateTime.now().difference(_startedAt!).inSeconds.clamp(0, 86400);
    }
    _mode = 'stopwatch';
    _running = true;
    _startedAt = DateTime.now();
    _ensureTicker();
    _syncNotif();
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
      // Reset timer right after session creation so a partial task-update error never double-logs
      discard();
      if (markTaskDone && linkedTaskId != null) {
        try {
          await repo.updateTask(linkedTaskId, {'status': 'done'});
        } catch (_) {
          // Session is already safely logged
        }
      }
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
    _syncNotif();
    notifyListeners();
  }

  void _ensureTicker() {
    _ticker?.cancel();
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (_running) notifyListeners();
    });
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
      onNotificationSync: ({
        required active,
        required running,
        required mode,
        required label,
        taskId,
        required targetSec,
        required elapsedSec,
      }) {
        unawaited(
          signals.updateFocusTimerNotification(
            active: active,
            running: running,
            mode: mode,
            label: label,
            taskId: taskId,
            targetSec: targetSec,
            elapsedSec: elapsedSec,
          ),
        );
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
  static const _prefLateNightDriftEnabled = 'daily_os_late_night_drift_enabled';
  static const _prefLateNightDriftHour = 'daily_os_late_night_drift_hour';
  static const _prefLateNightDriftMinute = 'daily_os_late_night_drift_minute';
  static const _prefBedtimeCueEnabled = 'daily_os_bedtime_cue_enabled';
  static const _prefBedtimeCueHour = 'daily_os_bedtime_cue_hour';
  static const _prefBedtimeCueMinute = 'daily_os_bedtime_cue_minute';
  static const _prefBedtimeCueLeadMins = 'daily_os_bedtime_cue_lead_mins';
  static const _prefMorningTop3Enabled = 'daily_os_morning_top3_enabled';
  static const _prefMorningTop3Hour = 'daily_os_morning_top3_hour';
  static const _prefMorningTop3Minute = 'daily_os_morning_top3_minute';
  static const _prefTaskReminderEnabled = 'daily_os_task_reminder_enabled';
  static const _prefTaskReminderHour = 'daily_os_task_reminder_hour';
  static const _prefTaskReminderMinute = 'daily_os_task_reminder_minute';
  static const _prefWorkoutCueEnabled = 'daily_os_workout_cue_enabled';
  static const _prefWorkoutCueHour = 'daily_os_workout_cue_hour';
  static const _prefWorkoutCueMinute = 'daily_os_workout_cue_minute';
  static const _prefWeeklyReviewEnabled = 'daily_os_weekly_review_enabled';
  static const _prefWeeklyReviewHour = 'daily_os_weekly_review_hour';
  static const _prefWeeklyReviewMinute = 'daily_os_weekly_review_minute';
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
  bool _lateNightDriftEnabled = false;
  int _lateNightDriftHour = 22;
  int _lateNightDriftMinute = 30;
  bool _bedtimeCueEnabled = false;
  int _bedtimeCueHour = 23;
  int _bedtimeCueMinute = 0;
  int _bedtimeCueLeadMins = 30;
  bool _morningTop3Enabled = false;
  int _morningTop3Hour = 8;
  int _morningTop3Minute = 30;
  bool _taskReminderEnabled = false;
  int _taskReminderHour = 17;
  int _taskReminderMinute = 0;
  bool _workoutCueEnabled = false;
  int _workoutCueHour = 18;
  int _workoutCueMinute = 0;
  bool _weeklyReviewEnabled = false;
  int _weeklyReviewHour = 19;
  int _weeklyReviewMinute = 0;
  bool _autoScreenTimeEnabled = true;
  bool _hasUsageAccess = false;
  int _quickWaterCupMl = 250;
  int _shutdownPromptTick = 0;
  int _focusDriftPromptTick = 0;
  int _bedtimePromptTick = 0;
  int _workoutPromptTick = 0;
  int _weeklyPromptTick = 0;
  String? _pendingFocusTaskId;
  String? _pendingFocusTaskTitle;
  String? _workoutLoggedDate;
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
  bool get lateNightDriftEnabled => _lateNightDriftEnabled;
  int get lateNightDriftHour => _lateNightDriftHour;
  int get lateNightDriftMinute => _lateNightDriftMinute;
  bool get bedtimeCueEnabled => _bedtimeCueEnabled;
  int get bedtimeCueHour => _bedtimeCueHour;
  int get bedtimeCueMinute => _bedtimeCueMinute;
  int get bedtimeCueLeadMins => _bedtimeCueLeadMins;
  bool get morningTop3Enabled => _morningTop3Enabled;
  int get morningTop3Hour => _morningTop3Hour;
  int get morningTop3Minute => _morningTop3Minute;
  bool get taskReminderEnabled => _taskReminderEnabled;
  int get taskReminderHour => _taskReminderHour;
  int get taskReminderMinute => _taskReminderMinute;
  bool get workoutCueEnabled => _workoutCueEnabled;
  int get workoutCueHour => _workoutCueHour;
  int get workoutCueMinute => _workoutCueMinute;
  bool get weeklyReviewEnabled => _weeklyReviewEnabled;
  int get weeklyReviewHour => _weeklyReviewHour;
  int get weeklyReviewMinute => _weeklyReviewMinute;
  bool get autoScreenTimeEnabled => _autoScreenTimeEnabled;
  bool get hasUsageAccess => _hasUsageAccess;
  int get quickWaterCupMl => _quickWaterCupMl;
  int get shutdownPromptTick => _shutdownPromptTick;
  int get focusDriftPromptTick => _focusDriftPromptTick;
  int get bedtimePromptTick => _bedtimePromptTick;
  int get workoutPromptTick => _workoutPromptTick;
  int get weeklyPromptTick => _weeklyPromptTick;
  int get voiceRitualTick => _voiceRitualTick;
  String? get pendingVoiceRitual => _pendingVoiceRitual;
  int get coachPromptTick => _coachPromptTick;
  String? get pendingCoachPrompt => _pendingCoachPrompt;

  ({String? taskId, String? taskTitle}) consumePendingFocusTask() {
    final res = (taskId: _pendingFocusTaskId, taskTitle: _pendingFocusTaskTitle);
    _pendingFocusTaskId = null;
    _pendingFocusTaskTitle = null;
    return res;
  }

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
    _lateNightDriftEnabled = prefs.getBool(_prefLateNightDriftEnabled) ?? false;
    _lateNightDriftHour = prefs.getInt(_prefLateNightDriftHour) ?? 22;
    _lateNightDriftMinute = prefs.getInt(_prefLateNightDriftMinute) ?? 30;
    _bedtimeCueEnabled = prefs.getBool(_prefBedtimeCueEnabled) ?? false;
    _bedtimeCueHour = prefs.getInt(_prefBedtimeCueHour) ?? 23;
    _bedtimeCueMinute = prefs.getInt(_prefBedtimeCueMinute) ?? 0;
    _bedtimeCueLeadMins = (prefs.getInt(_prefBedtimeCueLeadMins) ?? 30).clamp(10, 120);
    _morningTop3Enabled = prefs.getBool(_prefMorningTop3Enabled) ?? false;
    _morningTop3Hour = prefs.getInt(_prefMorningTop3Hour) ?? 8;
    _morningTop3Minute = prefs.getInt(_prefMorningTop3Minute) ?? 30;
    _taskReminderEnabled = prefs.getBool(_prefTaskReminderEnabled) ?? false;
    _taskReminderHour = prefs.getInt(_prefTaskReminderHour) ?? 17;
    _taskReminderMinute = prefs.getInt(_prefTaskReminderMinute) ?? 0;
    _workoutCueEnabled = prefs.getBool(_prefWorkoutCueEnabled) ?? false;
    _workoutCueHour = prefs.getInt(_prefWorkoutCueHour) ?? 18;
    _workoutCueMinute = prefs.getInt(_prefWorkoutCueMinute) ?? 0;
    _weeklyReviewEnabled = prefs.getBool(_prefWeeklyReviewEnabled) ?? false;
    _weeklyReviewHour = prefs.getInt(_prefWeeklyReviewHour) ?? 19;
    _weeklyReviewMinute = prefs.getInt(_prefWeeklyReviewMinute) ?? 0;
    _autoScreenTimeEnabled = prefs.getBool(_prefAutoScreenTime) ?? true;
    _quickWaterCupMl = (prefs.getInt(_prefLastWaterCup) ?? 250).clamp(50, 1500);

    signals.setSignalTapHandlers(
      onShutdownTap: () {
        _shutdownPromptTick++;
        notifyListeners();
      },
      onFocusDriftTap: ({taskId, taskTitle}) {
        _pendingFocusTaskId = taskId;
        _pendingFocusTaskTitle = taskTitle;
        _focusDriftPromptTick++;
        notifyListeners();
      },
      onVoiceRitualTap: (mode) {
        _pendingVoiceRitual = mode;
        _voiceRitualTick++;
        notifyListeners();
      },
      onBedtimeCueTap: () {
        _bedtimePromptTick++;
        notifyListeners();
      },
      onWorkoutTap: () {
        _workoutPromptTick++;
        notifyListeners();
      },
      onWeeklyReviewTap: () {
        _weeklyPromptTick++;
        notifyListeners();
      },
      onFocusNotificationAction: (action) => unawaited(_handleFocusNotificationAction(action)),
      onTaskMarkDoneFromNotif: (taskId) => unawaited(_markTaskDoneFromNotif(taskId)),
      onSleepWatchStartedFromNotif: ({required bedtimeIso, required targetDate}) {
        unawaited(_syncSleepStartedFromNotif(bedtimeIso: bedtimeIso, targetDate: targetDate));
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
    final pendingFocusAction = await signals.consumePendingFocusAction();
    if (pendingFocusAction != null && pendingFocusAction.isNotEmpty) {
      unawaited(_handleFocusNotificationAction(pendingFocusAction));
    }
    final nav = await signals.consumePendingProactiveNav();
    if (nav['openWorkout'] == true) _workoutPromptTick++;
    if (nav['openWeekly'] == true) _weeklyPromptTick++;
    if (nav['openBedtime'] == true) _bedtimePromptTick++;
    if (nav['focusTaskId'] is String && (nav['focusTaskId'] as String).isNotEmpty) {
      _pendingFocusTaskId = nav['focusTaskId'] as String;
    }
    if (nav['focusTaskTitle'] is String && (nav['focusTaskTitle'] as String).isNotEmpty) {
      _pendingFocusTaskTitle = nav['focusTaskTitle'] as String;
    }
    final doneTaskId = nav['doneTaskId'] as String?;
    if (doneTaskId != null && doneTaskId.isNotEmpty) {
      unawaited(_markTaskDoneFromNotif(doneTaskId));
    }
    final startedSleepIso = nav['startedSleepIso'] as String?;
    final startedSleepTarget = nav['startedSleepTargetDate'] as String?;
    if (startedSleepIso != null &&
        startedSleepIso.isNotEmpty &&
        startedSleepTarget != null &&
        startedSleepTarget.isNotEmpty) {
      unawaited(_syncSleepStartedFromNotif(bedtimeIso: startedSleepIso, targetDate: startedSleepTarget));
    }
    // Re-arm daily alarms on app start so reboots never drop them
    if (_shutdownReminderEnabled) {
      unawaited(
        signals.scheduleShutdownReminder(
          enabled: true,
          hour: _shutdownReminderHour,
          minute: _shutdownReminderMinute,
        ),
      );
    }
    if (_focusDriftEnabled || _lateNightDriftEnabled) {
      unawaited(
        signals.scheduleFocusDriftReminder(
          enabled: _focusDriftEnabled,
          hour: _focusDriftHour,
          minute: _focusDriftMinute,
          limitMins: _focusDriftLimitMins,
          lateNightEnabled: _lateNightDriftEnabled,
          lateNightHour: _lateNightDriftHour,
          lateNightMinute: _lateNightDriftMinute,
        ),
      );
    }
    if (_bedtimeCueEnabled) {
      unawaited(
        signals.scheduleBedtimeCue(
          enabled: true,
          bedtimeHour: _bedtimeCueHour,
          bedtimeMinute: _bedtimeCueMinute,
          leadMins: _bedtimeCueLeadMins,
        ),
      );
    }
    if (_morningTop3Enabled) {
      unawaited(
        signals.scheduleMorningTop3(
          enabled: true,
          hour: _morningTop3Hour,
          minute: _morningTop3Minute,
        ),
      );
    }
    if (_taskReminderEnabled) {
      unawaited(
        signals.scheduleTaskReminder(
          enabled: true,
          hour: _taskReminderHour,
          minute: _taskReminderMinute,
        ),
      );
    }
    if (_workoutCueEnabled) {
      unawaited(
        signals.scheduleWorkoutCue(
          enabled: true,
          hour: _workoutCueHour,
          minute: _workoutCueMinute,
        ),
      );
    }
    if (_weeklyReviewEnabled) {
      unawaited(
        signals.scheduleWeeklyReview(
          enabled: true,
          hour: _weeklyReviewHour,
          minute: _weeklyReviewMinute,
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
    bool? lateNightEnabled,
    int? lateNightHour,
    int? lateNightMinute,
    int dayResetHour = 4,
  }) async {
    _focusDriftEnabled = enabled;
    if (hour != null) _focusDriftHour = hour.clamp(0, 23);
    if (minute != null) _focusDriftMinute = minute.clamp(0, 59);
    if (limitMins != null) _focusDriftLimitMins = limitMins.clamp(30, 600);
    if (lateNightEnabled != null) _lateNightDriftEnabled = lateNightEnabled;
    if (lateNightHour != null) _lateNightDriftHour = lateNightHour.clamp(0, 23);
    if (lateNightMinute != null) _lateNightDriftMinute = lateNightMinute.clamp(0, 59);
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_prefFocusDriftEnabled, _focusDriftEnabled);
    await prefs.setInt(_prefFocusDriftHour, _focusDriftHour);
    await prefs.setInt(_prefFocusDriftMinute, _focusDriftMinute);
    await prefs.setInt(_prefFocusDriftLimit, _focusDriftLimitMins);
    await prefs.setBool(_prefLateNightDriftEnabled, _lateNightDriftEnabled);
    await prefs.setInt(_prefLateNightDriftHour, _lateNightDriftHour);
    await prefs.setInt(_prefLateNightDriftMinute, _lateNightDriftMinute);
    await signals.scheduleFocusDriftReminder(
      enabled: _focusDriftEnabled,
      hour: _focusDriftHour,
      minute: _focusDriftMinute,
      limitMins: _focusDriftLimitMins,
      dayResetHour: dayResetHour,
      lateNightEnabled: _lateNightDriftEnabled,
      lateNightHour: _lateNightDriftHour,
      lateNightMinute: _lateNightDriftMinute,
    );
  }

  Future<void> setBedtimeCue({
    required bool enabled,
    int? bedtimeHour,
    int? bedtimeMinute,
    int? leadMins,
    int dayResetHour = 4,
  }) async {
    _bedtimeCueEnabled = enabled;
    if (bedtimeHour != null) _bedtimeCueHour = bedtimeHour.clamp(0, 23);
    if (bedtimeMinute != null) _bedtimeCueMinute = bedtimeMinute.clamp(0, 59);
    if (leadMins != null) _bedtimeCueLeadMins = leadMins.clamp(10, 120);
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_prefBedtimeCueEnabled, _bedtimeCueEnabled);
    await prefs.setInt(_prefBedtimeCueHour, _bedtimeCueHour);
    await prefs.setInt(_prefBedtimeCueMinute, _bedtimeCueMinute);
    await prefs.setInt(_prefBedtimeCueLeadMins, _bedtimeCueLeadMins);
    await signals.scheduleBedtimeCue(
      enabled: _bedtimeCueEnabled,
      bedtimeHour: _bedtimeCueHour,
      bedtimeMinute: _bedtimeCueMinute,
      leadMins: _bedtimeCueLeadMins,
      dayResetHour: dayResetHour,
    );
  }

  Future<void> setMorningTop3Reminder({
    required bool enabled,
    int? hour,
    int? minute,
    int dayResetHour = 4,
  }) async {
    _morningTop3Enabled = enabled;
    if (hour != null) _morningTop3Hour = hour.clamp(0, 23);
    if (minute != null) _morningTop3Minute = minute.clamp(0, 59);
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_prefMorningTop3Enabled, _morningTop3Enabled);
    await prefs.setInt(_prefMorningTop3Hour, _morningTop3Hour);
    await prefs.setInt(_prefMorningTop3Minute, _morningTop3Minute);
    await signals.scheduleMorningTop3(
      enabled: _morningTop3Enabled,
      hour: _morningTop3Hour,
      minute: _morningTop3Minute,
      dayResetHour: dayResetHour,
    );
  }

  Future<void> setTaskReminder({
    required bool enabled,
    int? hour,
    int? minute,
    int dayResetHour = 4,
  }) async {
    _taskReminderEnabled = enabled;
    if (hour != null) _taskReminderHour = hour.clamp(0, 23);
    if (minute != null) _taskReminderMinute = minute.clamp(0, 59);
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_prefTaskReminderEnabled, _taskReminderEnabled);
    await prefs.setInt(_prefTaskReminderHour, _taskReminderHour);
    await prefs.setInt(_prefTaskReminderMinute, _taskReminderMinute);
    await signals.scheduleTaskReminder(
      enabled: _taskReminderEnabled,
      hour: _taskReminderHour,
      minute: _taskReminderMinute,
      dayResetHour: dayResetHour,
    );
  }

  Future<void> setWorkoutCue({
    required bool enabled,
    int? hour,
    int? minute,
    int dayResetHour = 4,
  }) async {
    _workoutCueEnabled = enabled;
    if (hour != null) _workoutCueHour = hour.clamp(0, 23);
    if (minute != null) _workoutCueMinute = minute.clamp(0, 59);
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_prefWorkoutCueEnabled, _workoutCueEnabled);
    await prefs.setInt(_prefWorkoutCueHour, _workoutCueHour);
    await prefs.setInt(_prefWorkoutCueMinute, _workoutCueMinute);
    await signals.scheduleWorkoutCue(
      enabled: _workoutCueEnabled,
      hour: _workoutCueHour,
      minute: _workoutCueMinute,
      dayResetHour: dayResetHour,
    );
  }

  Future<void> setWeeklyReviewReminder({
    required bool enabled,
    int? hour,
    int? minute,
  }) async {
    _weeklyReviewEnabled = enabled;
    if (hour != null) _weeklyReviewHour = hour.clamp(0, 23);
    if (minute != null) _weeklyReviewMinute = minute.clamp(0, 59);
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_prefWeeklyReviewEnabled, _weeklyReviewEnabled);
    await prefs.setInt(_prefWeeklyReviewHour, _weeklyReviewHour);
    await prefs.setInt(_prefWeeklyReviewMinute, _weeklyReviewMinute);
    await signals.scheduleWeeklyReview(
      enabled: _weeklyReviewEnabled,
      hour: _weeklyReviewHour,
      minute: _weeklyReviewMinute,
    );
  }

  Future<void> _handleFocusNotificationAction(String action) async {
    try {
      switch (action) {
        case 'toggle_pause':
          focusTimer.togglePause();
          break;
        case 'finish_log':
          if (focusTimer.active) {
            await focusTimer.logSession(markTaskDone: false);
          }
          break;
        case 'log_and_done':
          if (focusTimer.active) {
            await focusTimer.logSession(markTaskDone: true);
          }
          break;
        case 'break_5m':
          focusTimer.startBreak5m();
          break;
        case 'keep_going':
          focusTimer.keepGoing();
          break;
      }
    } catch (_) {
      // Never throw unhandled rejections from notification callbacks
    }
  }

  Future<void> _markTaskDoneFromNotif(String taskId) async {
    try {
      await repo.updateTask(taskId, {'status': 'done'});
      bumpRevision();
    } catch (_) {
      // Offline queue or auth expired
    }
  }

  Future<void> _syncSleepStartedFromNotif({
    required String bedtimeIso,
    required String targetDate,
  }) async {
    try {
      await repo.upsertDailyLog(targetDate, {
        'sleepStart': bedtimeIso,
        'sleepEnd': null,
        'sleepQuality': null,
      });
      bumpRevision();
    } catch (_) {
      // Native SleepWatchService already runs locally
    }
  }

  /// Records that a workout was logged today so the Workout Cue stays silent
  /// without overwriting Top 3 or due-task reminder context.
  void markWorkoutLoggedToday(String isoDate) {
    _workoutLoggedDate = isoDate;
    unawaited(signals.markWorkoutLoggedToday(isoDate));
  }

  /// Pushes today's state into Android receivers so passive nudges stay quiet once handled.
  void syncTodayNudgeContext(TodayPayload payload) {
    if (!signals.isAndroid) return;
    final openTop3 = payload.top3.where((t) => t.status != 'done').toList();
    final anyTop3Done = payload.top3.any((t) => t.status == 'done');
    final top3StartedOrDone = anyTop3Done || payload.todayFocusMins > 0;
    final firstTop3 = openTop3.isNotEmpty ? openTop3.first : null;
    final openDueTasks = [...payload.top3, ...payload.todayTasks]
        .where((t) => t.status != 'done' && (t.dueDate == payload.date || t.scheduledDate == payload.date))
        .toList();
    final firstDue = openDueTasks.isNotEmpty ? openDueTasks.first : null;
    unawaited(
      signals.syncTodayNudgeContext(
        isoDate: payload.date,
        top3Title: firstTop3?.title,
        top3TaskId: firstTop3?.id,
        top3StartedOrDone: top3StartedOrDone,
        dueTaskId: firstDue?.id,
        dueTaskTitle: firstDue?.title,
        dueTaskCount: openDueTasks.length,
        workoutLogged: _workoutLoggedDate == payload.date,
      ),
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

  bool _disposed = false;

  @override
  void notifyListeners() {
    if (_disposed) return;
    super.notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    signals.clearSignalTapHandlers();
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
