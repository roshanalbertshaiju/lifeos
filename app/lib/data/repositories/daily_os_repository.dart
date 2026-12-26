import 'dart:async';
import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';
import '../models/daily_os_models.dart';
import '../services/api_client.dart';
import '../services/offline_outbox.dart';

/// Shared date/formatting helpers matching `@daily-os/shared`.
class DailyOsDate {
  static String logicalDate(DateTime now, {int resetHour = 4}) {
    final adjusted = now.hour < resetHour ? now.subtract(const Duration(days: 1)) : now;
    return formatIso(adjusted);
  }

  static String formatIso(DateTime dt) {
    final y = dt.year.toString().padLeft(4, '0');
    final m = dt.month.toString().padLeft(2, '0');
    final d = dt.day.toString().padLeft(2, '0');
    return '$y-$m-$d';
  }

  static String addDays(String isoDate, int delta) {
    final dt = DateTime.parse('${isoDate}T00:00:00Z').add(Duration(days: delta));
    return formatIso(dt);
  }

  static String readable(String isoDate) {
    final dt = DateTime.parse('${isoDate}T00:00:00Z');
    const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return '${weekdays[dt.weekday - 1]}, ${months[dt.month - 1]} ${dt.day}';
  }

  static int? sleepMinutes(String? startIso, String? endIso) {
    if (startIso == null || endIso == null) return null;
    final s = DateTime.tryParse(startIso);
    final e = DateTime.tryParse(endIso);
    if (s == null || e == null) return null;
    final mins = e.difference(s).inMinutes;
    return mins > 0 ? mins : null;
  }

  static String formatHm(int? mins) {
    if (mins == null || mins <= 0) return '—';
    final h = mins ~/ 60;
    final m = mins % 60;
    return '${h}h ${m.toString().padLeft(2, '0')}m';
  }

  /// Compact hours/minutes label for zero-math screen time & focus readouts (e.g., 0m, 45m, 1h 30m).
  static String formatCompactHm(int? mins) {
    if (mins == null || mins <= 0) return '0m';
    final h = mins ~/ 60;
    final m = mins % 60;
    if (h == 0) return '${m}m';
    return m == 0 ? '${h}h' : '${h}h ${m}m';
  }

  /// Unified Daily Signal score (0..100) mirroring `@daily-os/shared`.
  static int computeDailyScore({
    required int top3Done,
    required int top3Total,
    required int habitsDone,
    required int habitsTotal,
    required bool sleepLogged,
    required int waterMl,
    required int waterTargetMl,
    required bool shutdownDone,
  }) {
    final hasTop3 = top3Total > 0;
    final hasHabits = habitsTotal > 0;
    final target = waterTargetMl > 0 ? waterTargetMl : 2500;
    final waterRatio = (waterMl / target).clamp(0.0, 1.0);
    final vitalsRatio = ((sleepLogged ? 1.0 : 0.0) + waterRatio) / 2.0;
    final top3Ratio = hasTop3 ? (top3Done / top3Total).clamp(0.0, 1.0) : 0.0;
    final habitsRatio = hasHabits ? (habitsDone / habitsTotal).clamp(0.0, 1.0) : 0.0;
    final shutdownRatio = shutdownDone ? 1.0 : 0.0;

    var wTop3 = 40.0;
    var wHabits = 35.0;
    var wVitals = 15.0;
    var wShutdown = 10.0;

    if (!hasTop3 && hasHabits) {
      wTop3 = 0;
      wHabits = 60;
      wVitals = 25;
      wShutdown = 15;
    } else if (hasTop3 && !hasHabits) {
      wTop3 = 60;
      wHabits = 0;
      wVitals = 25;
      wShutdown = 15;
    } else if (!hasTop3 && !hasHabits) {
      wTop3 = 0;
      wHabits = 0;
      wVitals = 70;
      wShutdown = 30;
    }

    final raw =
        top3Ratio * wTop3 + habitsRatio * wHabits + vitalsRatio * wVitals + shutdownRatio * wShutdown;
    return raw.round().clamp(0, 100);
  }

  static String computeDayTier({
    required int score,
    required int top3Done,
    required int habitsDone,
    required int habitsTotal,
    required bool shutdownDone,
    int focusMins = 0,
  }) {
    if (score >= 95 && shutdownDone) return 'full_sweep';
    if (score >= 75) return 'strong';
    final showedUp = top3Done >= 1 ||
        (habitsTotal > 0 && habitsDone / habitsTotal >= 0.5) ||
        shutdownDone ||
        focusMins >= 15;
    return showedUp ? 'showed_up' : 'empty';
  }

  static String dayPeriod(DateTime now, {int dayResetHour = 4}) {
    if (now.hour >= 18 || now.hour < dayResetHour) return 'evening';
    if (now.hour >= 12) return 'midday';
    return 'morning';
  }

  static int remainingDayMinutes(DateTime now, {int dayResetHour = 4}) {
    var reset = DateTime(now.year, now.month, now.day, dayResetHour);
    if (now.hour >= dayResetHour) {
      reset = reset.add(const Duration(days: 1));
    }
    return reset.difference(now).inMinutes.clamp(0, 1440);
  }

  /// Formats water volume cleanly (e.g., 0 -> "0 ml", 750 -> "750 ml", 1250 -> "1.25L", 2500 -> "2.5L").
  static String formatWater(int? ml) {
    if (ml == null || ml <= 0) return '0 ml';
    if (ml < 1000) return '$ml ml';
    final liters = ml / 1000.0;
    final s = liters.toStringAsFixed(2).replaceFirst(RegExp(r'\.?0+$'), '');
    return '${s}L';
  }

  static String formatClockUtc(String? iso) {
    if (iso == null) return '--:--';
    final d = DateTime.tryParse(iso)?.toUtc();
    if (d == null) return '--:--';
    return '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  }

  static String formatLocalClock(DateTime dt) {
    return '${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';
  }

  /// Encodes local wall-clock fields as UTC ISO so server analytics & all clients stay aligned.
  static String toWallClockUtcIso(DateTime local) {
    final y = local.year.toString().padLeft(4, '0');
    final m = local.month.toString().padLeft(2, '0');
    final d = local.day.toString().padLeft(2, '0');
    final hh = local.hour.toString().padLeft(2, '0');
    final mm = local.minute.toString().padLeft(2, '0');
    return '$y-$m-${d}T$hh:$mm:00.000Z';
  }

  /// Parses a wall-clock UTC ISO timestamp back into a local DateTime with identical clock fields.
  static DateTime? parseWallClockUtcToLocal(String? iso) {
    if (iso == null || iso.isEmpty) return null;
    final d = DateTime.tryParse(iso)?.toUtc();
    if (d == null) return null;
    return DateTime(d.year, d.month, d.day, d.hour, d.minute);
  }

  /// Computes which wake-up `daily_logs.date` (YYYY-MM-DD) a bedtime belongs to.
  static String sleepTargetDate(DateTime bedtimeLocal) {
    final calDate = formatIso(bedtimeLocal);
    return bedtimeLocal.hour >= 12 ? addDays(calDate, 1) : calDate;
  }

  /// Resolves a picked bedtime clock (HH:mm) to the closest DateTime within ±12h of [now].
  static DateTime resolveBedtimeLocal(DateTime now, int hour, int minute) {
    var candidate = DateTime(now.year, now.month, now.day, hour, minute);
    final diff = candidate.difference(now);
    if (diff < const Duration(hours: -12)) {
      candidate = candidate.add(const Duration(days: 1));
    } else if (diff > const Duration(hours: 12)) {
      candidate = candidate.subtract(const Duration(days: 1));
    }
    return candidate;
  }

  /// Resolves a picked wake clock (HH:mm) strictly after [bedtimeLocal] within 24h.
  static DateTime resolveWakeTimeLocal(
    DateTime bedtimeLocal,
    int hour,
    int minute, {
    DateTime? anchor,
  }) {
    final base = anchor ?? DateTime.now();
    var candidate = DateTime(base.year, base.month, base.day, hour, minute);
    while (!candidate.isAfter(bedtimeLocal)) {
      candidate = candidate.add(const Duration(days: 1));
    }
    while (candidate.difference(bedtimeLocal) >= const Duration(hours: 24)) {
      candidate = candidate.subtract(const Duration(days: 1));
    }
    return candidate;
  }

  /// Whether an active sleep session is ready to auto-prompt the morning wake-up check-in.
  static bool shouldPromptMorningCheckin(
    DateTime bedtimeLocal,
    String targetDate, {
    DateTime? now,
    int dayResetHour = 4,
    int minSleepMins = 180,
  }) {
    final current = now ?? DateTime.now();
    final elapsedMins = current.difference(bedtimeLocal).inMinutes;
    if (elapsedMins < 30) return false;
    if (elapsedMins >= minSleepMins) return true;
    final logicalToday = logicalDate(current, resetHour: dayResetHour);
    return logicalToday.compareTo(targetDate) >= 0 && current.hour >= dayResetHour;
  }

  /// True during evening/late-night hours (default 20:00 until [dayResetHour]),
  /// keeping the "Going to Sleep" button hidden during the daytime.
  static bool isBedtimeWindow(
    DateTime now, {
    int dayResetHour = 4,
    int bedtimeStartHour = 20,
  }) {
    return now.hour >= bedtimeStartHour || now.hour < dayResetHour;
  }

  static String isoWeekKey(String isoDate) {
    final d = DateTime.parse('${isoDate}T00:00:00Z');
    final thursday = d.add(Duration(days: 4 - d.weekday));
    final firstJan = DateTime.utc(thursday.year, 1, 1);
    final weekNo = ((thursday.difference(firstJan).inDays + 1) / 7).ceil();
    return '${thursday.year}-W${weekNo.toString().padLeft(2, '0')}';
  }

  static String monthKey(String isoDate) => isoDate.substring(0, 7);

  static int diffDays(String fromIso, String toIso) {
    final a = DateTime.parse('${fromIso}T00:00:00Z');
    final b = DateTime.parse('${toIso}T00:00:00Z');
    return b.difference(a).inDays;
  }
}

class ParsedQuickTask {
  const ParsedQuickTask({
    required this.title,
    required this.listName,
    required this.scheduledDate,
    required this.isTop3,
  });

  final String title;
  final String listName;
  final String? scheduledDate;
  final bool isTop3;
}

ParsedQuickTask parseQuickTask(String raw, String currentDate) {
  var listName = 'Inbox';
  String? scheduledDate;
  var isTop3 = false;

  final tokens = raw.trim().split(RegExp(r'\s+')).where((t) => t.isNotEmpty);
  final kept = <String>[];
  for (final tok in tokens) {
    final lower = tok.toLowerCase();
    if (lower == '!top3' || lower == '!top') {
      isTop3 = true;
      scheduledDate ??= currentDate;
    } else if (RegExp(r'^#[a-zA-Z0-9_-]+$').hasMatch(tok)) {
      final tag = tok.substring(1);
      listName = '${tag[0].toUpperCase()}${tag.substring(1)}';
    } else if (lower == '@today') {
      scheduledDate = currentDate;
    } else if (lower == '@tomorrow' || lower == '@tmrw') {
      scheduledDate = DailyOsDate.addDays(currentDate, 1);
    } else if (RegExp(r'^@\d{4}-\d{2}-\d{2}$').hasMatch(tok)) {
      scheduledDate = tok.substring(1);
    } else {
      kept.add(tok);
    }
  }
  final resolvedTitle = kept.join(' ').trim();
  return ParsedQuickTask(
    title: resolvedTitle.isNotEmpty ? resolvedTitle : raw.trim(),
    listName: listName,
    scheduledDate: scheduledDate,
    isTop3: isTop3,
  );
}

/// Repository isolating API endpoints into typed domain methods with
/// in-memory + disk caching for instant mobile cold start & tab switches.
class DailyOsRepository {
  DailyOsRepository({
    required ApiClient apiClient,
    OfflineOutbox? outbox,
  })  : _api = apiClient,
        _outbox = outbox ?? OfflineOutbox();

  static const _todayCachePrefix = 'daily_os_today_cache_v1_';
  static const _maxCachedTodayDays = 7;

  final ApiClient _api;
  final OfflineOutbox _outbox;
  final Map<String, TodayPayload> _todayMemoryCache = {};

  ApiClient get client => _api;
  OfflineOutbox get outbox => _outbox;

  Future<int> getPendingOutboxCount() => _outbox.pendingCount();

  Future<({int synced, int remaining})> flushOfflineOutbox() => _outbox.flush(_api);

  Future<void> _sendOrQueue(
    String method,
    String path, {
    Map<String, dynamic>? body,
  }) async {
    try {
      await _api.sendMutation(method, path, body: body);
    } catch (err) {
      if (ApiClient.isNetworkException(err)) {
        await _outbox.enqueue(method: method, path: path, body: body);
        return;
      }
      rethrow;
    }
  }

  TodayPayload? getMemoryToday(String date) => _todayMemoryCache[date];

  void putMemoryToday(TodayPayload payload) {
    _todayMemoryCache[payload.date] = payload;
  }

  Future<TodayPayload?> getCachedToday(String date) async {
    final mem = _todayMemoryCache[date];
    if (mem != null) return mem;
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString('$_todayCachePrefix$date');
      if (raw == null || raw.isEmpty) return null;
      final decoded = jsonDecode(raw);
      if (decoded is Map<String, dynamic>) {
        final payload = TodayPayload.fromJson(decoded);
        _todayMemoryCache[date] = payload;
        return payload;
      }
    } catch (_) {
      // Ignore corrupted cache entries
    }
    return null;
  }

  Future<void> clearLocalCache({bool includeOutbox = false}) async {
    _todayMemoryCache.clear();
    if (includeOutbox) {
      await _outbox.clear();
    }
    try {
      final prefs = await SharedPreferences.getInstance();
      final keys = prefs.getKeys().where((k) => k.startsWith(_todayCachePrefix)).toList();
      for (final k in keys) {
        await prefs.remove(k);
      }
    } catch (_) {
      // Ignore storage errors
    }
  }

  Future<({bool ok, String driver, String authMode, bool dbReachable, bool aiConfigured})>
      getHealth() async {
    final json = await _api.getJson('/health');
    final ok = json['ok'] == true;
    return (
      ok: ok,
      driver: (json['driver'] ?? 'pglite').toString(),
      authMode: (json['authMode'] ?? 'dev-bypass').toString(),
      dbReachable: json['dbReachable'] is bool ? json['dbReachable'] as bool : ok,
      aiConfigured: json['aiConfigured'] == true,
    );
  }

  Future<UserSettings> getSettings() async {
    final json = await _api.getJson('/settings');
    return UserSettings.fromJson((json['settings'] as Map<String, dynamic>?) ?? const {});
  }

  Future<UserSettings> updateSettings(Map<String, dynamic> patch) async {
    final json = await _api.patchJson('/settings', patch);
    return UserSettings.fromJson((json['settings'] as Map<String, dynamic>?) ?? const {});
  }

  Future<TodayPayload> getToday(String date) async {
    final hour = DateTime.now().hour;
    final json = await _api.getJson('/today?date=${Uri.encodeQueryComponent(date)}&hour=$hour');
    final payload = TodayPayload.fromJson(json);
    _todayMemoryCache[date] = payload;
    unawaited(_persistTodayJson(date, json));
    return payload;
  }

  Future<void> _persistTodayJson(String date, Map<String, dynamic> json) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('$_todayCachePrefix$date', jsonEncode(json));
      // Prune old daily caches beyond the last 7 days so SharedPreferences stays lean
      final cacheKeys = prefs
          .getKeys()
          .where((k) => k.startsWith(_todayCachePrefix))
          .toList()
        ..sort();
      if (cacheKeys.length > _maxCachedTodayDays) {
        final toDelete = cacheKeys.sublist(0, cacheKeys.length - _maxCachedTodayDays);
        for (final k in toDelete) {
          await prefs.remove(k);
        }
      }
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  Future<void> upsertDailyLog(String date, Map<String, dynamic> patch) async {
    await _sendOrQueue('PUT', '/daily-logs/$date', body: patch);
  }

  Future<void> logHabit(String habitId, Map<String, dynamic> payload) async {
    await _sendOrQueue('PUT', '/habits/$habitId/log', body: payload);
  }

  Future<void> createHabit(Map<String, dynamic> payload) async {
    await _api.postJson('/habits', payload);
  }

  Future<void> deleteHabit(String habitId) async {
    await _sendOrQueue('DELETE', '/habits/$habitId');
  }

  Future<({List<TaskItem> tasks, List<String> lists})> getTasks() async {
    final json = await _api.getJson('/tasks');
    return (
      tasks: ((json['tasks'] as List<dynamic>?) ?? const [])
          .map((e) => TaskItem.fromJson(e as Map<String, dynamic>))
          .toList(),
      lists: ((json['lists'] as List<dynamic>?) ?? const ['Inbox', 'Work', 'Studies', 'Personal'])
          .map((e) => e.toString())
          .toList(),
    );
  }

  Future<void> createTask(Map<String, dynamic> payload) async {
    await _api.postJson('/tasks', payload);
  }

  Future<void> updateTask(String taskId, Map<String, dynamic> patch) async {
    await _api.patchJson('/tasks/$taskId', patch);
  }

  Future<void> deleteTask(String taskId) async {
    await _sendOrQueue('DELETE', '/tasks/$taskId');
  }

  Future<List<ProjectItem>> getProjects() async {
    final json = await _api.getJson('/projects');
    return ((json['projects'] as List<dynamic>?) ?? const [])
        .map((e) => ProjectItem.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<void> createProject(Map<String, dynamic> payload) async {
    await _api.postJson('/projects', payload);
  }

  Future<void> updateProject(String id, Map<String, dynamic> patch) async {
    await _api.patchJson('/projects/$id', patch);
  }

  Future<void> deleteProject(String id) async {
    await _api.deleteJson('/projects/$id');
  }

  Future<({List<TargetItem> weekly, List<TargetItem> monthly})> getTargets(
    String weekKey,
    String monthKey,
  ) async {
    final json = await _api.getJson(
      '/targets?weekKey=${Uri.encodeQueryComponent(weekKey)}&monthKey=${Uri.encodeQueryComponent(monthKey)}',
    );
    return (
      weekly: ((json['weekly'] as List<dynamic>?) ?? const [])
          .map((e) => TargetItem.fromJson(e as Map<String, dynamic>))
          .toList(),
      monthly: ((json['monthly'] as List<dynamic>?) ?? const [])
          .map((e) => TargetItem.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }

  Future<void> createTarget(Map<String, dynamic> payload) async {
    await _api.postJson('/targets', payload);
  }

  Future<void> updateTarget(String id, bool completed) async {
    await _api.patchJson('/targets/$id', {'completed': completed});
  }

  Future<void> deleteTarget(String id) async {
    await _api.deleteJson('/targets/$id');
  }

  Future<void> commitShutdown(Map<String, dynamic> payload) async {
    await _sendOrQueue('POST', '/shutdown', body: payload);
  }

  Future<void> createFocusSession(Map<String, dynamic> payload) async {
    await _sendOrQueue('POST', '/focus-sessions', body: payload);
  }

  Future<WorkoutsOverview> getWorkoutsOverview() async {
    final json = await _api.getJson('/workouts/overview');
    return WorkoutsOverview.fromJson(json);
  }

  Future<void> startWorkout({required String date, String? templateId}) async {
    await _api.postJson('/workouts/start', {'date': date, 'templateId': templateId});
  }

  Future<void> createExercise(Map<String, dynamic> payload) async {
    await _api.postJson('/exercises', payload);
  }

  Future<void> updateWorkout(String id, Map<String, dynamic> patch) async {
    await _sendOrQueue('PATCH', '/workouts/$id', body: patch);
  }

  Future<void> upsertWorkoutSet(String workoutId, Map<String, dynamic> payload) async {
    await _sendOrQueue('PUT', '/workouts/$workoutId/sets', body: payload);
  }

  Future<void> deleteWorkoutSet(String workoutId, String setId) async {
    await _sendOrQueue('DELETE', '/workouts/$workoutId/sets/$setId');
  }

  Future<WorkoutFinishSummary> finishWorkout(String id, Map<String, dynamic> payload) async {
    final json = await _api.postJson('/workouts/$id/finish', payload);
    return WorkoutFinishSummary.fromJson((json['summary'] as Map<String, dynamic>?) ?? const {});
  }

  Future<void> deleteWorkout(String id) async {
    await _api.deleteJson('/workouts/$id');
  }

  Future<List<LibraryItem>> getLibrary({String status = 'all', String type = 'all'}) async {
    final params = <String>[];
    if (status != 'all') params.add('status=${Uri.encodeQueryComponent(status)}');
    if (type != 'all') params.add('type=${Uri.encodeQueryComponent(type)}');
    final qs = params.isEmpty ? '' : '?${params.join('&')}';
    final json = await _api.getJson('/library$qs');
    return ((json['items'] as List<dynamic>?) ?? const [])
        .map((e) => LibraryItem.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<void> createLibraryItem(Map<String, dynamic> payload) async {
    await _api.postJson('/library', payload);
  }

  Future<void> updateLibraryItem(String id, Map<String, dynamic> patch) async {
    await _api.patchJson('/library/$id', patch);
  }

  Future<void> updateLibraryProgress(String id, Map<String, dynamic> payload) async {
    await _api.postJson('/library/$id/progress', payload);
  }

  Future<void> deleteLibraryItem(String id) async {
    await _api.deleteJson('/library/$id');
  }

  Future<({List<VaultNote> notes, List<ScratchpadArchiveEntry> scratchpads, List<String> allTags})> getVault({
    String? query,
    String? tag,
  }) async {
    final params = <String>[];
    if (query != null && query.trim().isNotEmpty) {
      params.add('q=${Uri.encodeQueryComponent(query.trim())}');
    }
    if (tag != null && tag.isNotEmpty) {
      params.add('tag=${Uri.encodeQueryComponent(tag)}');
    }
    final qs = params.isEmpty ? '' : '?${params.join('&')}';
    final json = await _api.getJson('/vault$qs');
    return (
      notes: ((json['notes'] as List<dynamic>?) ?? const [])
          .map((e) => VaultNote.fromJson(e as Map<String, dynamic>))
          .toList(),
      scratchpads: ((json['scratchpads'] as List<dynamic>?) ?? const [])
          .map((e) => ScratchpadArchiveEntry.fromJson(e as Map<String, dynamic>))
          .toList(),
      allTags: ((json['allTags'] as List<dynamic>?) ?? const []).map((e) => e.toString()).toList(),
    );
  }

  Future<void> createVaultNote(Map<String, dynamic> payload) async {
    await _api.postJson('/vault', payload);
  }

  Future<void> updateVaultNote(String id, Map<String, dynamic> patch) async {
    await _api.patchJson('/vault/$id', patch);
  }

  Future<void> deleteVaultNote(String id) async {
    await _api.deleteJson('/vault/$id');
  }

  Future<InsightsPayload> getInsights(String range, {String? exerciseId}) async {
    final encodedRange = Uri.encodeQueryComponent(range);
    final qs = exerciseId != null && exerciseId.isNotEmpty
        ? '?range=$encodedRange&exerciseId=${Uri.encodeQueryComponent(exerciseId)}'
        : '?range=$encodedRange';
    final json = await _api.getJson('/insights$qs');
    return InsightsPayload.fromJson(json);
  }

  Future<CalendarPayload> getCalendar({String? month}) async {
    final qs = month != null && month.isNotEmpty
        ? '?month=${Uri.encodeQueryComponent(month)}'
        : '';
    final json = await _api.getJson('/calendar$qs');
    return CalendarPayload.fromJson(json);
  }

  Future<DayDossierPayload> getDayDossier(String date) async {
    final json = await _api.getJson('/day/${Uri.encodeComponent(date)}');
    return DayDossierPayload.fromJson(json);
  }

  Future<CoachStatus> getCoachStatus({String? date, bool warm = false}) async {
    final params = <String>[];
    if (date != null && date.isNotEmpty) {
      params.add('date=${Uri.encodeQueryComponent(date)}');
    }
    if (warm) params.add('warm=1');
    final qs = params.isEmpty ? '' : '?${params.join('&')}';
    final json = await _api.getJson('/coach/status$qs');
    return CoachStatus.fromJson(json);
  }

  Future<CoachChatReply> sendCoachMessage({
    required String message,
    String? date,
    List<Map<String, String>> history = const [],
    String? previousInteractionId,
  }) async {
    final json = await _api.postJson(
      '/coach/chat',
      {
        'message': message,
        'date': ?date,
        if (history.isNotEmpty) 'history': history,
        'previousInteractionId': ?previousInteractionId,
      },
      timeout: const Duration(seconds: 90),
    );
    return CoachChatReply.fromJson(json);
  }

  Future<MorningBriefData> getMorningBrief({String? date, bool refresh = false}) async {
    final params = <String>[];
    if (date != null && date.isNotEmpty) {
      params.add('date=${Uri.encodeQueryComponent(date)}');
    }
    if (refresh) params.add('refresh=1');
    final qs = params.isEmpty ? '' : '?${params.join('&')}';
    final json = await _api.getJson('/coach/brief$qs');
    return MorningBriefData.fromJson((json['brief'] as Map<String, dynamic>?) ?? const {});
  }

  Future<WeeklyResetPayload> getWeeklyReset({String? date}) async {
    final hour = DateTime.now().hour;
    final qs = date != null && date.isNotEmpty
        ? '?date=${Uri.encodeQueryComponent(date)}&hour=$hour'
        : '?hour=$hour';
    final json = await _api.getJson('/weekly-reset$qs');
    return WeeklyResetPayload.fromJson(json);
  }

  Future<void> commitWeeklyReset(Map<String, dynamic> payload) async {
    await _api.postJson('/weekly-reset/commit', payload);
  }

  Future<CoachLiveToken> createCoachLiveToken({
    String? date,
    String voice = 'Kore',
    String ritualMode = 'freeform',
    List<Map<String, String>> history = const [],
  }) async {
    final json = await _api.postJson(
      '/coach/live/token',
      {
        'date': ?date,
        'voice': voice,
        'ritualMode': ritualMode,
        if (history.isNotEmpty) 'history': history,
      },
      timeout: const Duration(seconds: 20),
    );
    return CoachLiveToken.fromJson(json);
  }

  Future<CoachToolResult> executeCoachTool({
    required String name,
    Map<String, dynamic> args = const {},
    String? date,
  }) async {
    final json = await _api.postJson(
      '/coach/tools/execute',
      {
        'name': name,
        'args': args,
        'date': ?date,
      },
      timeout: const Duration(seconds: 15),
    );
    return CoachToolResult.fromJson(json);
  }
}
