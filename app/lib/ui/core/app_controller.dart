import 'dart:async';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../data/repositories/daily_os_repository.dart';

/// Global app state: theme mode, configurable API base URL, active logical date,
/// global Focus Timer, and cross-tab refresh trigger.
class AppController extends ChangeNotifier {
  AppController({required this.repo});

  static const _prefTheme = 'daily_os_theme';
  static const _prefApiUrl = 'daily_os_api_url';

  final DailyOsRepository repo;

  ThemeMode _themeMode = ThemeMode.dark;
  ThemeMode get themeMode => _themeMode;

  String _currentDate = DailyOsDate.logicalDate(DateTime.now());
  String get currentDate => _currentDate;

  int _revision = 0;
  int get revision => _revision;

  String _healthDriver = 'pglite';
  bool _isConnected = false;
  String get healthDriver => _healthDriver;
  bool get isConnected => _isConnected;

  // Global Focus Timer state
  bool _focusActive = false;
  bool _focusRunning = false;
  String _focusMode = 'pomodoro'; // pomodoro | stopwatch
  int _focusTargetSec = 25 * 60;
  int _focusAccumulatedSec = 0;
  DateTime? _focusStartedAt;
  String _focusLabel = 'Deep Work';
  String? _focusTaskId;
  String? _focusProjectId;
  bool _focusLogging = false;
  Timer? _ticker;

  bool get focusActive => _focusActive;
  bool get focusRunning => _focusRunning;
  String get focusMode => _focusMode;
  int get focusTargetSec => _focusTargetSec;
  String get focusLabel => _focusLabel;
  bool get focusLogging => _focusLogging;

  int get focusElapsedSec {
    final runningDelta = (_focusRunning && _focusStartedAt != null)
        ? DateTime.now().difference(_focusStartedAt!).inSeconds.clamp(0, 86400)
        : 0;
    return _focusAccumulatedSec + runningDelta;
  }

  int get focusDisplaySec {
    if (_focusMode == 'pomodoro') {
      final rem = _focusTargetSec - focusElapsedSec;
      return rem > 0 ? rem : 0;
    }
    return focusElapsedSec;
  }

  double get focusProgress {
    if (!_focusActive || _focusMode != 'pomodoro' || _focusTargetSec <= 0) return 0;
    return (focusElapsedSec / _focusTargetSec).clamp(0.0, 1.0);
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
    notifyListeners();
    await checkHealth();
  }

  Future<void> checkHealth() async {
    try {
      final h = await repo.getHealth();
      _isConnected = h.ok;
      _healthDriver = h.driver;
    } catch (_) {
      _isConnected = false;
    }
    notifyListeners();
  }

  Future<void> setApiBaseUrl(String url) async {
    repo.client.setBaseUrl(url);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefApiUrl, repo.client.baseUrl);
    await checkHealth();
    bumpRevision();
  }

  Future<void> setThemeMode(ThemeMode mode) async {
    _themeMode = mode;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefTheme, mode == ThemeMode.light ? 'light' : 'dark');
  }

  void toggleTheme() {
    unawaited(setThemeMode(_themeMode == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark));
  }

  void setDate(String nextDate) {
    _currentDate = nextDate;
    notifyListeners();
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
  }) {
    _focusActive = true;
    _focusRunning = true;
    _focusTargetSec = pomodoroMins * 60;
    _focusAccumulatedSec = 0;
    _focusStartedAt = DateTime.now();
    _focusTaskId = taskId;
    _focusProjectId = projectId;
    _focusLabel = (label != null && label.trim().isNotEmpty) ? label.trim() : 'Deep Work';
    _ensureTicker();
    notifyListeners();
  }

  void toggleFocusPause() {
    if (!_focusActive) {
      startFocus();
      return;
    }
    if (_focusRunning && _focusStartedAt != null) {
      _focusAccumulatedSec += DateTime.now().difference(_focusStartedAt!).inSeconds.clamp(0, 86400);
      _focusStartedAt = null;
      _focusRunning = false;
      _ticker?.cancel();
    } else {
      _focusRunning = true;
      _focusStartedAt = DateTime.now();
      _ensureTicker();
    }
    notifyListeners();
  }

  void toggleFocusMode() {
    _focusMode = _focusMode == 'pomodoro' ? 'stopwatch' : 'pomodoro';
    notifyListeners();
  }

  Future<void> logFocusSession() async {
    if (_focusLogging) return;
    final mins = (focusElapsedSec / 60).round().clamp(1, 600);
    _focusLogging = true;
    notifyListeners();
    try {
      await repo.createFocusSession({
        'taskId': _focusTaskId,
        'projectId': _focusProjectId,
        'durationMins': mins,
        'mode': _focusMode,
        'note': _focusLabel,
      });
      discardFocus();
      bumpRevision();
    } finally {
      _focusLogging = false;
      notifyListeners();
    }
  }

  void discardFocus() {
    _ticker?.cancel();
    _focusActive = false;
    _focusRunning = false;
    _focusAccumulatedSec = 0;
    _focusStartedAt = null;
    _focusTaskId = null;
    _focusProjectId = null;
    _focusLabel = 'Deep Work';
    notifyListeners();
  }

  void _ensureTicker() {
    _ticker?.cancel();
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (_focusRunning) notifyListeners();
    });
  }

  @override
  void dispose() {
    _ticker?.cancel();
    super.dispose();
  }
}

String formatTimerClock(int sec) {
  final m = sec ~/ 60;
  final s = sec % 60;
  return '${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
}
