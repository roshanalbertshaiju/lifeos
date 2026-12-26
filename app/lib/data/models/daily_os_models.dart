// Strongly typed immutable domain models mirroring the Daily OS REST API.

double? _asDouble(Object? v) {
  if (v == null) return null;
  if (v is num) return v.isFinite ? v.toDouble() : null;
  final parsed = double.tryParse(v.toString());
  return parsed != null && parsed.isFinite ? parsed : null;
}

int? _asInt(Object? v) {
  if (v == null) return null;
  if (v is int) return v;
  if (v is num) return v.isFinite ? v.toInt() : null;
  return int.tryParse(v.toString());
}

String _asString(Object? v, [String fallback = '']) {
  if (v == null) return fallback;
  return v.toString();
}

String? _asNullableString(Object? v) {
  if (v == null) return null;
  return v.toString();
}

bool _asBool(Object? v, [bool fallback = false]) {
  if (v is bool) return v;
  if (v is String) {
    final lower = v.toLowerCase();
    if (lower == 'true') return true;
    if (lower == 'false') return false;
  }
  return fallback;
}

Map<String, dynamic> _asMap(Object? v) {
  if (v is Map<String, dynamic>) return v;
  if (v is Map) return Map<String, dynamic>.from(v);
  return const <String, dynamic>{};
}

List<dynamic> _asList(Object? v) => v is List<dynamic> ? v : const <dynamic>[];

class UserSettings {
  const UserSettings({
    required this.userId,
    required this.dayResetHour,
    required this.weightUnit,
    required this.defaultRestSec,
    required this.pomodoroMins,
    this.waterTargetMl = 2500,
    required this.theme,
    required this.preferTelemetryOverManual,
  });

  final String userId;
  final int dayResetHour;
  final String weightUnit; // 'kg' | 'lb'
  final int defaultRestSec;
  final int pomodoroMins;
  final int waterTargetMl;
  final String theme; // 'dark' | 'light'
  final bool preferTelemetryOverManual;

  UserSettings copyWith({
    int? dayResetHour,
    String? weightUnit,
    int? defaultRestSec,
    int? pomodoroMins,
    int? waterTargetMl,
    String? theme,
    bool? preferTelemetryOverManual,
  }) {
    return UserSettings(
      userId: userId,
      dayResetHour: dayResetHour ?? this.dayResetHour,
      weightUnit: weightUnit ?? this.weightUnit,
      defaultRestSec: defaultRestSec ?? this.defaultRestSec,
      pomodoroMins: pomodoroMins ?? this.pomodoroMins,
      waterTargetMl: waterTargetMl ?? this.waterTargetMl,
      theme: theme ?? this.theme,
      preferTelemetryOverManual: preferTelemetryOverManual ?? this.preferTelemetryOverManual,
    );
  }

  factory UserSettings.fromJson(Map<String, dynamic> json) {
    return UserSettings(
      userId: _asString(json['userId']),
      dayResetHour: _asInt(json['dayResetHour']) ?? 4,
      weightUnit: _asString(json['weightUnit'], 'kg'),
      defaultRestSec: _asInt(json['defaultRestSec']) ?? 90,
      pomodoroMins: _asInt(json['pomodoroMins']) ?? 25,
      waterTargetMl: _asInt(json['waterTargetMl']) ?? 2500,
      theme: _asString(json['theme'], 'dark'),
      preferTelemetryOverManual: _asBool(json['preferTelemetryOverManual'], true),
    );
  }
}

class DailyLog {
  const DailyLog({
    required this.date,
    required this.sleepStart,
    required this.sleepEnd,
    required this.sleepQuality,
    required this.phoneMinsManual,
    required this.energyScore,
    this.waterMl,
    required this.bodyweightKg,
    required this.scratchpadMd,
    required this.reflectionWin,
    required this.reflectionBlocker,
    required this.reflectionNext,
    required this.shutdownDone,
  });

  final String date;
  final String? sleepStart;
  final String? sleepEnd;
  final int? sleepQuality;
  final int? phoneMinsManual;
  final int? energyScore;
  final int? waterMl;
  final double? bodyweightKg;
  final String scratchpadMd;
  final String reflectionWin;
  final String reflectionBlocker;
  final String reflectionNext;
  final bool shutdownDone;

  DailyLog copyWith({
    String? sleepStart,
    bool clearSleepStart = false,
    String? sleepEnd,
    bool clearSleepEnd = false,
    int? sleepQuality,
    bool clearSleepQuality = false,
    int? phoneMinsManual,
    bool clearPhoneMins = false,
    int? energyScore,
    bool clearEnergyScore = false,
    int? waterMl,
    bool clearWaterMl = false,
    double? bodyweightKg,
    bool clearBodyweight = false,
    String? scratchpadMd,
    String? reflectionWin,
    String? reflectionBlocker,
    String? reflectionNext,
    bool? shutdownDone,
  }) {
    return DailyLog(
      date: date,
      sleepStart: clearSleepStart ? null : (sleepStart ?? this.sleepStart),
      sleepEnd: clearSleepEnd ? null : (sleepEnd ?? this.sleepEnd),
      sleepQuality: clearSleepQuality ? null : (sleepQuality ?? this.sleepQuality),
      phoneMinsManual: clearPhoneMins ? null : (phoneMinsManual ?? this.phoneMinsManual),
      energyScore: clearEnergyScore ? null : (energyScore ?? this.energyScore),
      waterMl: clearWaterMl ? null : (waterMl ?? this.waterMl),
      bodyweightKg: clearBodyweight ? null : (bodyweightKg ?? this.bodyweightKg),
      scratchpadMd: scratchpadMd ?? this.scratchpadMd,
      reflectionWin: reflectionWin ?? this.reflectionWin,
      reflectionBlocker: reflectionBlocker ?? this.reflectionBlocker,
      reflectionNext: reflectionNext ?? this.reflectionNext,
      shutdownDone: shutdownDone ?? this.shutdownDone,
    );
  }

  factory DailyLog.fromJson(Map<String, dynamic> json) {
    return DailyLog(
      date: _asString(json['date']),
      sleepStart: _asNullableString(json['sleepStart']),
      sleepEnd: _asNullableString(json['sleepEnd']),
      sleepQuality: _asInt(json['sleepQuality']),
      phoneMinsManual: _asInt(json['phoneMinsManual']),
      energyScore: _asInt(json['energyScore']),
      waterMl: _asInt(json['waterMl']),
      bodyweightKg: _asDouble(json['bodyweightKg']),
      scratchpadMd: _asString(json['scratchpadMd']),
      reflectionWin: _asString(json['reflectionWin']),
      reflectionBlocker: _asString(json['reflectionBlocker']),
      reflectionNext: _asString(json['reflectionNext']),
      shutdownDone: _asBool(json['shutdownDone']),
    );
  }
}

class HabitLogEntry {
  const HabitLogEntry({
    required this.id,
    required this.value,
    required this.completed,
    required this.targetSnapshot,
  });

  final String id;
  final double value;
  final bool completed;
  final double? targetSnapshot;

  factory HabitLogEntry.fromJson(Map<String, dynamic> json) {
    return HabitLogEntry(
      id: (json['id'] ?? '') as String,
      value: _asDouble(json['value']) ?? 0,
      completed: (json['completed'] ?? false) as bool,
      targetSnapshot: _asDouble(json['targetSnapshot']),
    );
  }
}

class HabitWithLog {
  const HabitWithLog({
    required this.id,
    required this.name,
    required this.groupName,
    required this.type,
    required this.targetValue,
    required this.unit,
    required this.autoSource,
    required this.isScheduledToday,
    this.streak = 0,
    required this.log,
  });

  final String id;
  final String name;
  final String groupName;
  final String type; // 'binary' | 'numeric'
  final double targetValue;
  final String unit;
  final String autoSource;
  final bool isScheduledToday;
  final int streak;
  final HabitLogEntry? log;

  HabitWithLog copyWith({HabitLogEntry? log, int? streak}) {
    return HabitWithLog(
      id: id,
      name: name,
      groupName: groupName,
      type: type,
      targetValue: targetValue,
      unit: unit,
      autoSource: autoSource,
      isScheduledToday: isScheduledToday,
      streak: streak ?? this.streak,
      log: log ?? this.log,
    );
  }

  factory HabitWithLog.fromJson(Map<String, dynamic> json) {
    return HabitWithLog(
      id: (json['id'] ?? '') as String,
      name: (json['name'] ?? '') as String,
      groupName: (json['groupName'] ?? 'Daily') as String,
      type: (json['type'] ?? 'binary') as String,
      targetValue: _asDouble(json['targetValue']) ?? 1,
      unit: (json['unit'] ?? '') as String,
      autoSource: (json['autoSource'] ?? 'manual') as String,
      isScheduledToday: (json['isScheduledToday'] ?? true) as bool,
      streak: _asInt(json['streak']) ?? 0,
      log: json['log'] is Map<String, dynamic>
          ? HabitLogEntry.fromJson(json['log'] as Map<String, dynamic>)
          : null,
    );
  }
}

class TaskItem {
  const TaskItem({
    required this.id,
    required this.title,
    required this.listName,
    required this.projectId,
    required this.projectTitle,
    required this.parentId,
    required this.scheduledDate,
    required this.dueDate,
    required this.isTop3,
    required this.rolloverCount,
    required this.recurrenceRule,
    required this.status,
    required this.notesMd,
    required this.position,
  });

  final String id;
  final String title;
  final String listName;
  final String? projectId;
  final String? projectTitle;
  final String? parentId;
  final String? scheduledDate;
  final String? dueDate;
  final bool isTop3;
  final int rolloverCount;
  final String? recurrenceRule;
  final String status; // 'todo' | 'done' | 'dropped'
  final String notesMd;
  final int position;

  bool get isDone => status == 'done';

  TaskItem copyWith({
    String? title,
    String? listName,
    String? scheduledDate,
    bool clearScheduledDate = false,
    bool? isTop3,
    String? status,
    int? position,
  }) {
    return TaskItem(
      id: id,
      title: title ?? this.title,
      listName: listName ?? this.listName,
      projectId: projectId,
      projectTitle: projectTitle,
      parentId: parentId,
      scheduledDate: clearScheduledDate ? null : (scheduledDate ?? this.scheduledDate),
      dueDate: dueDate,
      isTop3: isTop3 ?? this.isTop3,
      rolloverCount: rolloverCount,
      recurrenceRule: recurrenceRule,
      status: status ?? this.status,
      notesMd: notesMd,
      position: position ?? this.position,
    );
  }

  factory TaskItem.fromJson(Map<String, dynamic> json) {
    return TaskItem(
      id: _asString(json['id']),
      title: _asString(json['title']),
      listName: _asString(json['listName'], 'Inbox'),
      projectId: _asNullableString(json['projectId']),
      projectTitle: _asNullableString(json['projectTitle']),
      parentId: _asNullableString(json['parentId']),
      scheduledDate: _asNullableString(json['scheduledDate']),
      dueDate: _asNullableString(json['dueDate']),
      isTop3: _asBool(json['isTop3']),
      rolloverCount: _asInt(json['rolloverCount']) ?? 0,
      recurrenceRule: _asNullableString(json['recurrenceRule']),
      status: _asString(json['status'], 'todo'),
      notesMd: _asString(json['notesMd']),
      position: _asInt(json['position']) ?? 0,
    );
  }
}

class DeadlinePill {
  const DeadlinePill({
    required this.id,
    required this.kind,
    required this.title,
    required this.dueDate,
    required this.daysLeft,
  });

  final String id;
  final String kind;
  final String title;
  final String dueDate;
  final int daysLeft;

  factory DeadlinePill.fromJson(Map<String, dynamic> json) {
    return DeadlinePill(
      id: (json['id'] ?? '') as String,
      kind: (json['kind'] ?? 'task') as String,
      title: (json['title'] ?? '') as String,
      dueDate: (json['dueDate'] ?? '') as String,
      daysLeft: _asInt(json['daysLeft']) ?? 0,
    );
  }
}

class ActiveSleepSession {
  const ActiveSleepSession({
    required this.targetDate,
    required this.sleepStartIso,
    this.detectedWakeAt,
  });

  final String targetDate;
  final String sleepStartIso;
  final DateTime? detectedWakeAt;

  ActiveSleepSession copyWith({
    String? targetDate,
    String? sleepStartIso,
    DateTime? detectedWakeAt,
    bool clearDetectedWake = false,
  }) {
    return ActiveSleepSession(
      targetDate: targetDate ?? this.targetDate,
      sleepStartIso: sleepStartIso ?? this.sleepStartIso,
      detectedWakeAt: clearDetectedWake ? null : (detectedWakeAt ?? this.detectedWakeAt),
    );
  }

  Map<String, dynamic> toJson() => {
        'date': targetDate,
        'sleepStart': sleepStartIso,
        if (detectedWakeAt != null) 'detectedWakeEpochMs': detectedWakeAt!.millisecondsSinceEpoch,
      };

  factory ActiveSleepSession.fromJson(Map<String, dynamic> json) {
    final wakeMs = _asInt(json['detectedWakeEpochMs']);
    return ActiveSleepSession(
      targetDate: (json['date'] ?? '') as String,
      sleepStartIso: (json['sleepStart'] ?? '') as String,
      detectedWakeAt: wakeMs != null && wakeMs > 0
          ? DateTime.fromMillisecondsSinceEpoch(wakeMs)
          : null,
    );
  }
}

class DailyMomentum {
  const DailyMomentum({
    required this.activeStreak,
    required this.momentum14dPct,
    required this.missedYesterday,
    required this.yesterdayShutdownDone,
  });

  final int activeStreak;
  final int momentum14dPct;
  final bool missedYesterday;
  final bool yesterdayShutdownDone;

  factory DailyMomentum.fromJson(Map<String, dynamic> json) {
    return DailyMomentum(
      activeStreak: _asInt(json['activeStreak']) ?? 0,
      momentum14dPct: _asInt(json['momentum14dPct']) ?? 0,
      missedYesterday: (json['missedYesterday'] ?? false) as bool,
      yesterdayShutdownDone: (json['yesterdayShutdownDone'] ?? false) as bool,
    );
  }
}

class MorningBriefSuggestion {
  const MorningBriefSuggestion({required this.title, this.taskId});
  final String title;
  final String? taskId;

  factory MorningBriefSuggestion.fromJson(Map<String, dynamic> json) {
    return MorningBriefSuggestion(
      title: (json['title'] ?? '').toString(),
      taskId: json['taskId']?.toString(),
    );
  }
}

class MorningBriefData {
  const MorningBriefData({
    required this.date,
    required this.headline,
    required this.advice,
    required this.suggestedTop3,
    this.source = 'heuristic',
  });

  final String date;
  final String headline;
  final String advice;
  final List<MorningBriefSuggestion> suggestedTop3;
  final String source;

  factory MorningBriefData.fromJson(Map<String, dynamic> json) {
    return MorningBriefData(
      date: (json['date'] ?? '').toString(),
      headline: (json['headline'] ?? '').toString(),
      advice: (json['advice'] ?? '').toString(),
      suggestedTop3: ((json['suggestedTop3'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(MorningBriefSuggestion.fromJson)
          .toList(),
      source: (json['source'] ?? 'heuristic').toString(),
    );
  }
}

class SleepTrendStats {
  const SleepTrendStats({
    this.avg3dHours,
    this.recentSleepDays = 0,
    this.bedtimeDriftMins,
    this.bedtimeSampleCount = 0,
  });

  final double? avg3dHours;
  final int recentSleepDays;
  final int? bedtimeDriftMins;
  final int bedtimeSampleCount;

  factory SleepTrendStats.fromJson(Map<String, dynamic> json) {
    return SleepTrendStats(
      avg3dHours: _asDouble(json['avg3dHours']),
      recentSleepDays: _asInt(json['recentSleepDays']) ?? 0,
      bedtimeDriftMins: _asInt(json['bedtimeDriftMins']),
      bedtimeSampleCount: _asInt(json['bedtimeSampleCount']) ?? 0,
    );
  }
}

class DailySignalItem {
  const DailySignalItem({
    required this.id,
    required this.kind,
    required this.priority,
    required this.label,
    required this.headline,
    this.detail,
    this.taskId,
    this.taskTitle,
    this.rolloverCount,
    this.phoneMins,
    this.avgSleepHours,
    this.bedtimeDriftMins,
    this.weekKey,
    this.nextWeekKey,
    this.yesterdayDate,
    this.yesterdayNext,
    this.suggestedTop3 = const [],
  });

  final String id;
  final String kind;
  final int priority;
  final String label;
  final String headline;
  final String? detail;
  final String? taskId;
  final String? taskTitle;
  final int? rolloverCount;
  final int? phoneMins;
  final double? avgSleepHours;
  final int? bedtimeDriftMins;
  final String? weekKey;
  final String? nextWeekKey;
  final String? yesterdayDate;
  final String? yesterdayNext;
  final List<MorningBriefSuggestion> suggestedTop3;

  factory DailySignalItem.fromJson(Map<String, dynamic> json) {
    return DailySignalItem(
      id: (json['id'] ?? '').toString(),
      kind: (json['kind'] ?? '').toString(),
      priority: _asInt(json['priority']) ?? 50,
      label: (json['label'] ?? '').toString(),
      headline: (json['headline'] ?? '').toString(),
      detail: json['detail']?.toString(),
      taskId: json['taskId']?.toString(),
      taskTitle: json['taskTitle']?.toString(),
      rolloverCount: _asInt(json['rolloverCount']),
      phoneMins: _asInt(json['phoneMins']),
      avgSleepHours: _asDouble(json['avgSleepHours']),
      bedtimeDriftMins: _asInt(json['bedtimeDriftMins']),
      weekKey: json['weekKey']?.toString(),
      nextWeekKey: json['nextWeekKey']?.toString(),
      yesterdayDate: json['yesterdayDate']?.toString(),
      yesterdayNext: json['yesterdayNext']?.toString(),
      suggestedTop3: ((json['suggestedTop3'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(MorningBriefSuggestion.fromJson)
          .toList(),
    );
  }
}

class WeeklyResetPayload {
  const WeeklyResetPayload({
    required this.weekKey,
    required this.nextWeekKey,
    required this.fromDate,
    required this.toDate,
    required this.windowActive,
    required this.sealed,
    required this.aiSummary,
    required this.topWin,
    required this.topBlocker,
    required this.habitCompletionPct,
    required this.deepWorkHours,
    required this.tasksCompleted,
    required this.workoutsCompleted,
    required this.prsHit,
    required this.habitDropoffs,
    required this.stuckTasks,
    required this.nextWeekTargets,
  });

  final String weekKey;
  final String nextWeekKey;
  final String fromDate;
  final String toDate;
  final bool windowActive;
  final bool sealed;
  final String aiSummary;
  final String topWin;
  final String topBlocker;
  final int habitCompletionPct;
  final double deepWorkHours;
  final int tasksCompleted;
  final int workoutsCompleted;
  final int prsHit;
  final List<({String id, String name, int pct})> habitDropoffs;
  final List<({String id, String title, int rolloverCount})> stuckTasks;
  final List<({String id, String title})> nextWeekTargets;

  factory WeeklyResetPayload.fromJson(Map<String, dynamic> json) {
    final stats = (json['stats'] as Map<String, dynamic>?) ?? const {};
    return WeeklyResetPayload(
      weekKey: (json['weekKey'] ?? '').toString(),
      nextWeekKey: (json['nextWeekKey'] ?? '').toString(),
      fromDate: (json['fromDate'] ?? '').toString(),
      toDate: (json['toDate'] ?? '').toString(),
      windowActive: (json['windowActive'] ?? false) as bool,
      sealed: (json['sealed'] ?? false) as bool,
      aiSummary: (json['aiSummary'] ?? '').toString(),
      topWin: (json['topWin'] ?? '').toString(),
      topBlocker: (json['topBlocker'] ?? '').toString(),
      habitCompletionPct: _asInt(stats['habitCompletionPct']) ?? 0,
      deepWorkHours: _asDouble(stats['deepWorkHours']) ?? 0,
      tasksCompleted: _asInt(stats['tasksCompleted']) ?? 0,
      workoutsCompleted: _asInt(stats['workoutsCompleted']) ?? 0,
      prsHit: _asInt(stats['prsHit']) ?? 0,
      habitDropoffs: ((json['habitDropoffs'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map((e) => (
                id: (e['id'] ?? '').toString(),
                name: (e['name'] ?? '').toString(),
                pct: _asInt(e['pct']) ?? 0,
              ))
          .toList(),
      stuckTasks: ((json['stuckTasks'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map((e) => (
                id: (e['id'] ?? '').toString(),
                title: (e['title'] ?? '').toString(),
                rolloverCount: _asInt(e['rolloverCount']) ?? 0,
              ))
          .toList(),
      nextWeekTargets: ((json['nextWeekTargets'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map((e) => (
                id: (e['id'] ?? '').toString(),
                title: (e['title'] ?? '').toString(),
              ))
          .toList(),
    );
  }
}

class TodayPayload {
  const TodayPayload({
    required this.date,
    required this.tomorrowDate,
    this.yesterdayDate = '',
    required this.settings,
    required this.dailyLog,
    this.activeSleep,
    required this.screenTimeSource,
    required this.latestBodyweightKg,
    this.bodyweight7dAvg,
    required this.habits,
    required this.top3,
    required this.todayTasks,
    required this.tomorrowTop3,
    required this.backlogCandidates,
    required this.deadlines,
    required this.todayFocusMins,
    this.dailyScore = 0,
    this.dailyTier = 'empty',
    this.momentum,
    this.yesterdayNext = '',
    this.sleepTrend,
    this.morningBrief,
    this.signals = const [],
  });

  final String date;
  final String tomorrowDate;
  final String yesterdayDate;
  final UserSettings settings;
  final DailyLog dailyLog;
  final ActiveSleepSession? activeSleep;
  final String screenTimeSource;
  final double? latestBodyweightKg;
  final double? bodyweight7dAvg;
  final List<HabitWithLog> habits;
  final List<TaskItem> top3;
  final List<TaskItem> todayTasks;
  final List<TaskItem> tomorrowTop3;
  final List<TaskItem> backlogCandidates;
  final List<DeadlinePill> deadlines;
  final int todayFocusMins;
  final int dailyScore;
  final String dailyTier;
  final DailyMomentum? momentum;
  final String yesterdayNext;
  final SleepTrendStats? sleepTrend;
  final MorningBriefData? morningBrief;
  final List<DailySignalItem> signals;

  TodayPayload copyWith({
    UserSettings? settings,
    DailyLog? dailyLog,
    ActiveSleepSession? activeSleep,
    bool clearActiveSleep = false,
    double? latestBodyweightKg,
    double? bodyweight7dAvg,
    List<HabitWithLog>? habits,
    List<TaskItem>? top3,
    List<TaskItem>? todayTasks,
    int? todayFocusMins,
    int? dailyScore,
    String? dailyTier,
    DailyMomentum? momentum,
    String? yesterdayNext,
    SleepTrendStats? sleepTrend,
    MorningBriefData? morningBrief,
    List<DailySignalItem>? signals,
  }) {
    return TodayPayload(
      date: date,
      tomorrowDate: tomorrowDate,
      yesterdayDate: yesterdayDate,
      settings: settings ?? this.settings,
      dailyLog: dailyLog ?? this.dailyLog,
      activeSleep: clearActiveSleep ? null : (activeSleep ?? this.activeSleep),
      screenTimeSource: screenTimeSource,
      latestBodyweightKg: latestBodyweightKg ?? this.latestBodyweightKg,
      bodyweight7dAvg: bodyweight7dAvg ?? this.bodyweight7dAvg,
      habits: habits ?? this.habits,
      top3: top3 ?? this.top3,
      todayTasks: todayTasks ?? this.todayTasks,
      tomorrowTop3: tomorrowTop3,
      backlogCandidates: backlogCandidates,
      deadlines: deadlines,
      todayFocusMins: todayFocusMins ?? this.todayFocusMins,
      dailyScore: dailyScore ?? this.dailyScore,
      dailyTier: dailyTier ?? this.dailyTier,
      momentum: momentum ?? this.momentum,
      yesterdayNext: yesterdayNext ?? this.yesterdayNext,
      sleepTrend: sleepTrend ?? this.sleepTrend,
      morningBrief: morningBrief ?? this.morningBrief,
      signals: signals ?? this.signals,
    );
  }

  factory TodayPayload.fromJson(Map<String, dynamic> json) {
    final screen = (json['screenTime'] as Map<String, dynamic>?) ?? const {};
    final scoreObj = (json['dailyScore'] as Map<String, dynamic>?) ?? const {};
    return TodayPayload(
      date: (json['date'] ?? '') as String,
      tomorrowDate: (json['tomorrowDate'] ?? '') as String,
      yesterdayDate: (json['yesterdayDate'] ?? '') as String,
      settings: UserSettings.fromJson((json['settings'] as Map<String, dynamic>?) ?? const {}),
      dailyLog: DailyLog.fromJson((json['dailyLog'] as Map<String, dynamic>?) ?? const {}),
      activeSleep: json['activeSleep'] is Map<String, dynamic>
          ? ActiveSleepSession.fromJson(json['activeSleep'] as Map<String, dynamic>)
          : null,
      screenTimeSource: (screen['source'] ?? 'manual') as String,
      latestBodyweightKg: _asDouble(json['latestBodyweightKg']),
      bodyweight7dAvg: _asDouble(json['bodyweight7dAvg']),
      habits: ((json['habits'] as List<dynamic>?) ?? const [])
          .map((e) => HabitWithLog.fromJson(e as Map<String, dynamic>))
          .toList(),
      top3: ((json['top3'] as List<dynamic>?) ?? const [])
          .map((e) => TaskItem.fromJson(e as Map<String, dynamic>))
          .toList(),
      todayTasks: ((json['todayTasks'] as List<dynamic>?) ?? const [])
          .map((e) => TaskItem.fromJson(e as Map<String, dynamic>))
          .toList(),
      tomorrowTop3: ((json['tomorrowTop3'] as List<dynamic>?) ?? const [])
          .map((e) => TaskItem.fromJson(e as Map<String, dynamic>))
          .toList(),
      backlogCandidates: ((json['backlogCandidates'] as List<dynamic>?) ?? const [])
          .map((e) => TaskItem.fromJson(e as Map<String, dynamic>))
          .toList(),
      deadlines: ((json['deadlines'] as List<dynamic>?) ?? const [])
          .map((e) => DeadlinePill.fromJson(e as Map<String, dynamic>))
          .toList(),
      todayFocusMins: _asInt(json['todayFocusMins']) ?? 0,
      dailyScore: _asInt(scoreObj['score']) ?? 0,
      dailyTier: (scoreObj['tier'] ?? 'empty') as String,
      momentum: json['momentum'] is Map<String, dynamic>
          ? DailyMomentum.fromJson(json['momentum'] as Map<String, dynamic>)
          : null,
      yesterdayNext: (json['yesterdayNext'] ?? '') as String,
      sleepTrend: json['sleepTrend'] is Map<String, dynamic>
          ? SleepTrendStats.fromJson(json['sleepTrend'] as Map<String, dynamic>)
          : null,
      morningBrief: json['morningBrief'] is Map<String, dynamic>
          ? MorningBriefData.fromJson(json['morningBrief'] as Map<String, dynamic>)
          : null,
      signals: ((json['signals'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(DailySignalItem.fromJson)
          .toList(),
    );
  }
}

class CalendarDayCell {
  const CalendarDayCell({
    required this.date,
    required this.score,
    required this.tier,
    required this.top3Done,
    required this.top3Total,
    required this.habitsDone,
    required this.habitsTotal,
    required this.waterMl,
    required this.waterTargetMl,
    required this.waterHit,
    required this.sleepMins,
    required this.sleepQuality,
    required this.focusMins,
    required this.phoneMins,
    required this.workoutCount,
    required this.prCount,
    required this.shutdownDone,
    required this.isFuture,
    required this.isToday,
    required this.isGraceEditable,
  });

  final String date;
  final int score;
  final String tier;
  final int top3Done;
  final int top3Total;
  final int habitsDone;
  final int habitsTotal;
  final int? waterMl;
  final int waterTargetMl;
  final bool waterHit;
  final int? sleepMins;
  final int? sleepQuality;
  final int focusMins;
  final int? phoneMins;
  final int workoutCount;
  final int prCount;
  final bool shutdownDone;
  final bool isFuture;
  final bool isToday;
  final bool isGraceEditable;

  factory CalendarDayCell.fromJson(Map<String, dynamic> json) {
    return CalendarDayCell(
      date: (json['date'] ?? '') as String,
      score: _asInt(json['score']) ?? 0,
      tier: (json['tier'] ?? 'empty') as String,
      top3Done: _asInt(json['top3Done']) ?? 0,
      top3Total: _asInt(json['top3Total']) ?? 0,
      habitsDone: _asInt(json['habitsDone']) ?? 0,
      habitsTotal: _asInt(json['habitsTotal']) ?? 0,
      waterMl: _asInt(json['waterMl']),
      waterTargetMl: _asInt(json['waterTargetMl']) ?? 2500,
      waterHit: (json['waterHit'] ?? false) as bool,
      sleepMins: _asInt(json['sleepMins']),
      sleepQuality: _asInt(json['sleepQuality']),
      focusMins: _asInt(json['focusMins']) ?? 0,
      phoneMins: _asInt(json['phoneMins']),
      workoutCount: _asInt(json['workoutCount']) ?? 0,
      prCount: _asInt(json['prCount']) ?? 0,
      shutdownDone: (json['shutdownDone'] ?? false) as bool,
      isFuture: (json['isFuture'] ?? false) as bool,
      isToday: (json['isToday'] ?? false) as bool,
      isGraceEditable: (json['isGraceEditable'] ?? false) as bool,
    );
  }
}

class CalendarSummary {
  const CalendarSummary({
    required this.activeStreak,
    required this.momentum14dPct,
    required this.missedYesterday,
    required this.fullSweepCount,
    required this.showedUpCount,
    required this.monthAvgScore,
    required this.totalFocusMins,
    required this.totalWorkouts,
    required this.totalPrs,
  });

  final int activeStreak;
  final int momentum14dPct;
  final bool missedYesterday;
  final int fullSweepCount;
  final int showedUpCount;
  final int monthAvgScore;
  final int totalFocusMins;
  final int totalWorkouts;
  final int totalPrs;

  factory CalendarSummary.fromJson(Map<String, dynamic> json) {
    return CalendarSummary(
      activeStreak: _asInt(json['activeStreak']) ?? 0,
      momentum14dPct: _asInt(json['momentum14dPct']) ?? 0,
      missedYesterday: (json['missedYesterday'] ?? false) as bool,
      fullSweepCount: _asInt(json['fullSweepCount']) ?? 0,
      showedUpCount: _asInt(json['showedUpCount']) ?? 0,
      monthAvgScore: _asInt(json['monthAvgScore']) ?? 0,
      totalFocusMins: _asInt(json['totalFocusMins']) ?? 0,
      totalWorkouts: _asInt(json['totalWorkouts']) ?? 0,
      totalPrs: _asInt(json['totalPrs']) ?? 0,
    );
  }
}

class CalendarPayload {
  const CalendarPayload({
    required this.month,
    required this.today,
    required this.yesterday,
    required this.days,
    required this.summary,
  });

  final String month;
  final String today;
  final String yesterday;
  final List<CalendarDayCell> days;
  final CalendarSummary summary;

  factory CalendarPayload.fromJson(Map<String, dynamic> json) {
    return CalendarPayload(
      month: (json['month'] ?? '') as String,
      today: (json['today'] ?? '') as String,
      yesterday: (json['yesterday'] ?? '') as String,
      days: ((json['days'] as List<dynamic>?) ?? const [])
          .map((e) => CalendarDayCell.fromJson(e as Map<String, dynamic>))
          .toList(),
      summary: CalendarSummary.fromJson((json['summary'] as Map<String, dynamic>?) ?? const {}),
    );
  }
}

class DayDossierPr {
  const DayDossierPr({
    required this.setId,
    required this.exerciseName,
    required this.weightKg,
    required this.reps,
  });

  final String setId;
  final String exerciseName;
  final double? weightKg;
  final int? reps;

  factory DayDossierPr.fromJson(Map<String, dynamic> json) {
    return DayDossierPr(
      setId: (json['setId'] ?? '') as String,
      exerciseName: (json['exerciseName'] ?? '') as String,
      weightKg: _asDouble(json['weightKg']),
      reps: _asInt(json['reps']),
    );
  }
}

class DayDossierWorkout {
  const DayDossierWorkout({
    required this.id,
    required this.templateName,
    required this.durationMins,
    required this.totalSets,
    required this.totalVolumeKg,
    required this.prCount,
    required this.prs,
  });

  final String id;
  final String templateName;
  final int? durationMins;
  final int totalSets;
  final int totalVolumeKg;
  final int prCount;
  final List<DayDossierPr> prs;

  factory DayDossierWorkout.fromJson(Map<String, dynamic> json) {
    return DayDossierWorkout(
      id: (json['id'] ?? '') as String,
      templateName: (json['templateName'] ?? 'Workout') as String,
      durationMins: _asInt(json['durationMins']),
      totalSets: _asInt(json['totalSets']) ?? 0,
      totalVolumeKg: _asInt(json['totalVolumeKg']) ?? 0,
      prCount: _asInt(json['prCount']) ?? 0,
      prs: ((json['prs'] as List<dynamic>?) ?? const [])
          .map((e) => DayDossierPr.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class DayDossierPayload {
  const DayDossierPayload({
    required this.date,
    required this.logicalToday,
    required this.isToday,
    required this.canGraceEdit,
    required this.score,
    required this.tier,
    required this.weightUnit,
    required this.waterTargetMl,
    required this.dailyLog,
    required this.latestBodyweightKg,
    required this.sleepMins,
    required this.focusMins,
    required this.habits,
    required this.top3,
    required this.tasks,
    required this.workouts,
  });

  final String date;
  final String logicalToday;
  final bool isToday;
  final bool canGraceEdit;
  final int score;
  final String tier;
  final String weightUnit;
  final int waterTargetMl;
  final DailyLog dailyLog;
  final double? latestBodyweightKg;
  final int? sleepMins;
  final int focusMins;
  final List<HabitWithLog> habits;
  final List<TaskItem> top3;
  final List<TaskItem> tasks;
  final List<DayDossierWorkout> workouts;

  factory DayDossierPayload.fromJson(Map<String, dynamic> json) {
    final s = (json['settings'] as Map<String, dynamic>?) ?? const {};
    return DayDossierPayload(
      date: (json['date'] ?? '') as String,
      logicalToday: (json['logicalToday'] ?? '') as String,
      isToday: (json['isToday'] ?? false) as bool,
      canGraceEdit: (json['canGraceEdit'] ?? false) as bool,
      score: _asInt(json['score']) ?? 0,
      tier: (json['tier'] ?? 'empty') as String,
      weightUnit: (s['weightUnit'] ?? 'kg') as String,
      waterTargetMl: _asInt(s['waterTargetMl']) ?? 2500,
      dailyLog: DailyLog.fromJson((json['dailyLog'] as Map<String, dynamic>?) ?? const {}),
      latestBodyweightKg: _asDouble(json['latestBodyweightKg']),
      sleepMins: _asInt(json['sleepMins']),
      focusMins: _asInt(json['focusMins']) ?? 0,
      habits: ((json['habits'] as List<dynamic>?) ?? const [])
          .map((e) => HabitWithLog.fromJson(e as Map<String, dynamic>))
          .toList(),
      top3: ((json['top3'] as List<dynamic>?) ?? const [])
          .map((e) => TaskItem.fromJson(e as Map<String, dynamic>))
          .toList(),
      tasks: ((json['tasks'] as List<dynamic>?) ?? const [])
          .map((e) => TaskItem.fromJson(e as Map<String, dynamic>))
          .toList(),
      workouts: ((json['workouts'] as List<dynamic>?) ?? const [])
          .map((e) => DayDossierWorkout.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class ProjectItem {
  const ProjectItem({
    required this.id,
    required this.title,
    required this.category,
    required this.status,
    required this.deadline,
    required this.notesMd,
    required this.totalTasks,
    required this.doneTasks,
    required this.tasks,
  });

  final String id;
  final String title;
  final String category;
  final String status;
  final String? deadline;
  final String notesMd;
  final int totalTasks;
  final int doneTasks;
  final List<TaskItem> tasks;

  ProjectItem copyWith({
    String? status,
    int? totalTasks,
    int? doneTasks,
    List<TaskItem>? tasks,
  }) {
    return ProjectItem(
      id: id,
      title: title,
      category: category,
      status: status ?? this.status,
      deadline: deadline,
      notesMd: notesMd,
      totalTasks: totalTasks ?? this.totalTasks,
      doneTasks: doneTasks ?? this.doneTasks,
      tasks: tasks ?? this.tasks,
    );
  }

  factory ProjectItem.fromJson(Map<String, dynamic> json) {
    return ProjectItem(
      id: (json['id'] ?? '') as String,
      title: (json['title'] ?? '') as String,
      category: (json['category'] ?? 'Work') as String,
      status: (json['status'] ?? 'active') as String,
      deadline: json['deadline'] as String?,
      notesMd: (json['notesMd'] ?? '') as String,
      totalTasks: _asInt(json['totalTasks']) ?? 0,
      doneTasks: _asInt(json['doneTasks']) ?? 0,
      tasks: ((json['tasks'] as List<dynamic>?) ?? const [])
          .map((e) => TaskItem.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class TargetItem {
  const TargetItem({
    required this.id,
    required this.title,
    required this.periodType,
    required this.periodKey,
    required this.completed,
  });

  final String id;
  final String title;
  final String periodType;
  final String periodKey;
  final bool completed;

  TargetItem copyWith({bool? completed}) {
    return TargetItem(
      id: id,
      title: title,
      periodType: periodType,
      periodKey: periodKey,
      completed: completed ?? this.completed,
    );
  }

  factory TargetItem.fromJson(Map<String, dynamic> json) {
    return TargetItem(
      id: (json['id'] ?? '') as String,
      title: (json['title'] ?? '') as String,
      periodType: (json['periodType'] ?? 'weekly') as String,
      periodKey: (json['periodKey'] ?? '') as String,
      completed: (json['completed'] ?? false) as bool,
    );
  }
}

class ExerciseItem {
  const ExerciseItem({
    required this.id,
    required this.name,
    required this.muscleGroup,
    required this.type,
    required this.defaultRestSec,
  });

  final String id;
  final String name;
  final String muscleGroup;
  final String type; // weighted | weighted_bw | bodyweight | timed
  final int defaultRestSec;

  factory ExerciseItem.fromJson(Map<String, dynamic> json) {
    return ExerciseItem(
      id: (json['id'] ?? '') as String,
      name: (json['name'] ?? '') as String,
      muscleGroup: (json['muscleGroup'] ?? 'Other') as String,
      type: (json['type'] ?? 'weighted') as String,
      defaultRestSec: _asInt(json['defaultRestSec']) ?? 90,
    );
  }
}

class TemplateExerciseRef {
  const TemplateExerciseRef({required this.exerciseId, required this.defaultSets});
  final String exerciseId;
  final int defaultSets;

  factory TemplateExerciseRef.fromJson(Map<String, dynamic> json) {
    return TemplateExerciseRef(
      exerciseId: (json['exercise_id'] ?? '') as String,
      defaultSets: _asInt(json['default_sets']) ?? 3,
    );
  }
}

class WorkoutTemplateItem {
  const WorkoutTemplateItem({
    required this.id,
    required this.name,
    required this.exercises,
    required this.lastPerformed,
  });

  final String id;
  final String name;
  final List<TemplateExerciseRef> exercises;
  final String? lastPerformed;

  factory WorkoutTemplateItem.fromJson(Map<String, dynamic> json) {
    return WorkoutTemplateItem(
      id: (json['id'] ?? '') as String,
      name: (json['name'] ?? '') as String,
      exercises: ((json['exercisesJson'] as List<dynamic>?) ?? const [])
          .map((e) => TemplateExerciseRef.fromJson(e as Map<String, dynamic>))
          .toList(),
      lastPerformed: json['lastPerformed'] as String?,
    );
  }
}

class WorkoutSetItem {
  const WorkoutSetItem({
    required this.id,
    required this.workoutId,
    required this.exerciseId,
    required this.exerciseOrder,
    required this.setNo,
    required this.supersetGroup,
    required this.weightKg,
    required this.reps,
    required this.durationSec,
    required this.tag,
    required this.completed,
  });

  final String id;
  final String workoutId;
  final String exerciseId;
  final int exerciseOrder;
  final int setNo;
  final String? supersetGroup;
  final double? weightKg;
  final int? reps;
  final int? durationSec;
  final String tag; // working | warmup | failure
  final bool completed;

  WorkoutSetItem copyWith({
    double? weightKg,
    bool clearWeight = false,
    int? reps,
    bool clearReps = false,
    int? durationSec,
    bool clearDuration = false,
    String? tag,
    bool? completed,
  }) {
    return WorkoutSetItem(
      id: id,
      workoutId: workoutId,
      exerciseId: exerciseId,
      exerciseOrder: exerciseOrder,
      setNo: setNo,
      supersetGroup: supersetGroup,
      weightKg: clearWeight ? null : (weightKg ?? this.weightKg),
      reps: clearReps ? null : (reps ?? this.reps),
      durationSec: clearDuration ? null : (durationSec ?? this.durationSec),
      tag: tag ?? this.tag,
      completed: completed ?? this.completed,
    );
  }

  factory WorkoutSetItem.fromJson(Map<String, dynamic> json) {
    return WorkoutSetItem(
      id: (json['id'] ?? '') as String,
      workoutId: (json['workoutId'] ?? '') as String,
      exerciseId: (json['exerciseId'] ?? '') as String,
      exerciseOrder: _asInt(json['exerciseOrder']) ?? 0,
      setNo: _asInt(json['setNo']) ?? 1,
      supersetGroup: json['supersetGroup'] as String?,
      weightKg: _asDouble(json['weightKg']),
      reps: _asInt(json['reps']),
      durationSec: _asInt(json['durationSec']),
      tag: (json['tag'] ?? 'working') as String,
      completed: (json['completed'] ?? false) as bool,
    );
  }
}

class GhostSet {
  const GhostSet({
    required this.setNo,
    required this.weightKg,
    required this.reps,
    required this.durationSec,
    required this.tag,
  });

  final int setNo;
  final double? weightKg;
  final int? reps;
  final int? durationSec;
  final String tag;

  factory GhostSet.fromJson(Map<String, dynamic> json) {
    return GhostSet(
      setNo: _asInt(json['setNo']) ?? 1,
      weightKg: _asDouble(json['weightKg']),
      reps: _asInt(json['reps']),
      durationSec: _asInt(json['durationSec']),
      tag: (json['tag'] ?? 'working') as String,
    );
  }
}

class ActiveWorkout {
  const ActiveWorkout({
    required this.id,
    required this.date,
    required this.startedAt,
    required this.bodyweightKg,
    required this.notes,
    required this.sets,
  });

  final String id;
  final String date;
  final String startedAt;
  final double? bodyweightKg;
  final String notes;
  final List<WorkoutSetItem> sets;

  factory ActiveWorkout.fromJson(Map<String, dynamic> json) {
    return ActiveWorkout(
      id: (json['id'] ?? '') as String,
      date: (json['date'] ?? '') as String,
      startedAt: (json['startedAt'] ?? '') as String,
      bodyweightKg: _asDouble(json['bodyweightKg']),
      notes: (json['notes'] ?? '') as String,
      sets: ((json['sets'] as List<dynamic>?) ?? const [])
          .map((e) => WorkoutSetItem.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class RecentWorkout {
  const RecentWorkout({
    required this.id,
    required this.date,
    required this.templateName,
    required this.durationMins,
    required this.setCount,
    required this.totalVolumeKg,
    required this.prCount,
  });

  final String id;
  final String date;
  final String templateName;
  final int? durationMins;
  final int setCount;
  final double totalVolumeKg;
  final int prCount;

  factory RecentWorkout.fromJson(Map<String, dynamic> json) {
    return RecentWorkout(
      id: (json['id'] ?? '') as String,
      date: (json['date'] ?? '') as String,
      templateName: (json['templateName'] ?? 'Workout') as String,
      durationMins: _asInt(json['durationMins']),
      setCount: _asInt(json['setCount']) ?? 0,
      totalVolumeKg: _asDouble(json['totalVolumeKg']) ?? 0,
      prCount: _asInt(json['prCount']) ?? 0,
    );
  }
}

class WorkoutsOverview {
  const WorkoutsOverview({
    required this.activeWorkout,
    required this.ghosts,
    required this.exercises,
    required this.templates,
    required this.recentSessions,
  });

  final ActiveWorkout? activeWorkout;
  final Map<String, List<GhostSet>> ghosts;
  final List<ExerciseItem> exercises;
  final List<WorkoutTemplateItem> templates;
  final List<RecentWorkout> recentSessions;

  factory WorkoutsOverview.fromJson(Map<String, dynamic> json) {
    final ghostsRaw = _asMap(json['ghosts']);
    final ghosts = <String, List<GhostSet>>{};
    for (final entry in ghostsRaw.entries) {
      ghosts[entry.key] = _asList(entry.value)
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => GhostSet.fromJson(_asMap(e)))
          .toList();
    }
    return WorkoutsOverview(
      activeWorkout: json['activeWorkout'] is Map
          ? ActiveWorkout.fromJson(_asMap(json['activeWorkout']))
          : null,
      ghosts: ghosts,
      exercises: _asList(json['exercises'])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => ExerciseItem.fromJson(_asMap(e)))
          .toList(),
      templates: _asList(json['templates'])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => WorkoutTemplateItem.fromJson(_asMap(e)))
          .toList(),
      recentSessions: _asList(json['recentSessions'])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => RecentWorkout.fromJson(_asMap(e)))
          .toList(),
    );
  }
}

class WorkoutPrHit {
  const WorkoutPrHit({
    required this.setId,
    required this.exerciseName,
    required this.weightKg,
    required this.reps,
    required this.durationSec,
    required this.prTypes,
  });

  final String setId;
  final String exerciseName;
  final double? weightKg;
  final int? reps;
  final int? durationSec;
  final List<String> prTypes;

  factory WorkoutPrHit.fromJson(Map<String, dynamic> json) {
    return WorkoutPrHit(
      setId: (json['setId'] ?? '') as String,
      exerciseName: (json['exerciseName'] ?? '') as String,
      weightKg: _asDouble(json['weightKg']),
      reps: _asInt(json['reps']),
      durationSec: _asInt(json['durationSec']),
      prTypes: ((json['prTypes'] as List<dynamic>?) ?? const []).map((e) => e.toString()).toList(),
    );
  }
}

class WorkoutFinishSummary {
  const WorkoutFinishSummary({
    required this.durationMins,
    required this.totalSets,
    required this.totalVolumeKg,
    required this.prsHit,
  });

  final int durationMins;
  final int totalSets;
  final double totalVolumeKg;
  final List<WorkoutPrHit> prsHit;

  factory WorkoutFinishSummary.fromJson(Map<String, dynamic> json) {
    return WorkoutFinishSummary(
      durationMins: _asInt(json['durationMins']) ?? 0,
      totalSets: _asInt(json['totalSets']) ?? 0,
      totalVolumeKg: _asDouble(json['totalVolumeKg']) ?? 0,
      prsHit: ((json['prsHit'] as List<dynamic>?) ?? const [])
          .map((e) => WorkoutPrHit.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class LibraryItem {
  const LibraryItem({
    required this.id,
    required this.title,
    required this.author,
    required this.type,
    required this.status,
    required this.progressCurrent,
    required this.progressTotal,
    required this.progressUnit,
    required this.url,
    required this.rating,
    required this.notesMd,
  });

  final String id;
  final String title;
  final String author;
  final String type;
  final String status;
  final int progressCurrent;
  final int? progressTotal;
  final String progressUnit;
  final String? url;
  final int? rating;
  final String notesMd;

  LibraryItem copyWith({
    String? status,
    int? progressCurrent,
    int? rating,
    bool clearRating = false,
  }) {
    return LibraryItem(
      id: id,
      title: title,
      author: author,
      type: type,
      status: status ?? this.status,
      progressCurrent: progressCurrent ?? this.progressCurrent,
      progressTotal: progressTotal,
      progressUnit: progressUnit,
      url: url,
      rating: clearRating ? null : (rating ?? this.rating),
      notesMd: notesMd,
    );
  }

  factory LibraryItem.fromJson(Map<String, dynamic> json) {
    return LibraryItem(
      id: (json['id'] ?? '') as String,
      title: (json['title'] ?? '') as String,
      author: (json['author'] ?? '') as String,
      type: (json['type'] ?? 'book') as String,
      status: (json['status'] ?? 'reading') as String,
      progressCurrent: _asInt(json['progressCurrent']) ?? 0,
      progressTotal: _asInt(json['progressTotal']),
      progressUnit: (json['progressUnit'] ?? 'pages') as String,
      url: json['url'] as String?,
      rating: _asInt(json['rating']),
      notesMd: (json['notesMd'] ?? '') as String,
    );
  }
}

class VaultNote {
  const VaultNote({
    required this.id,
    required this.title,
    required this.contentMd,
    required this.tags,
    required this.url,
    required this.pinned,
  });

  final String id;
  final String title;
  final String contentMd;
  final List<String> tags;
  final String? url;
  final bool pinned;

  VaultNote copyWith({bool? pinned}) {
    return VaultNote(
      id: id,
      title: title,
      contentMd: contentMd,
      tags: tags,
      url: url,
      pinned: pinned ?? this.pinned,
    );
  }

  factory VaultNote.fromJson(Map<String, dynamic> json) {
    return VaultNote(
      id: (json['id'] ?? '') as String,
      title: (json['title'] ?? '') as String,
      contentMd: (json['contentMd'] ?? '') as String,
      tags: ((json['tags'] as List<dynamic>?) ?? const []).map((e) => e.toString()).toList(),
      url: json['url'] as String?,
      pinned: (json['pinned'] ?? false) as bool,
    );
  }
}

class ScratchpadArchiveEntry {
  const ScratchpadArchiveEntry({
    required this.date,
    required this.scratchpadMd,
    required this.reflectionWin,
  });

  final String date;
  final String scratchpadMd;
  final String reflectionWin;

  factory ScratchpadArchiveEntry.fromJson(Map<String, dynamic> json) {
    return ScratchpadArchiveEntry(
      date: (json['date'] ?? '') as String,
      scratchpadMd: (json['scratchpadMd'] ?? '') as String,
      reflectionWin: (json['reflectionWin'] ?? '') as String,
    );
  }
}

class SleepPoint {
  const SleepPoint({
    required this.date,
    required this.hours,
    required this.quality,
    required this.bedtimeHour,
    required this.wakeHour,
  });

  final String date;
  final double? hours;
  final int? quality;
  final double? bedtimeHour;
  final double? wakeHour;

  factory SleepPoint.fromJson(Map<String, dynamic> json) {
    return SleepPoint(
      date: (json['date'] ?? '') as String,
      hours: _asDouble(json['hours']),
      quality: _asInt(json['quality']),
      bedtimeHour: _asDouble(json['bedtimeHour']),
      wakeHour: _asDouble(json['wakeHour']),
    );
  }
}

class PhoneFocusPoint {
  const PhoneFocusPoint({
    required this.date,
    required this.phoneHours,
    required this.deepWorkHours,
  });

  final String date;
  final double? phoneHours;
  final double deepWorkHours;

  factory PhoneFocusPoint.fromJson(Map<String, dynamic> json) {
    return PhoneFocusPoint(
      date: (json['date'] ?? '') as String,
      phoneHours: _asDouble(json['phoneHours']),
      deepWorkHours: _asDouble(json['deepWorkHours']) ?? 0,
    );
  }
}

class HeatmapCell {
  const HeatmapCell({
    required this.date,
    required this.completed,
    required this.total,
    required this.pct,
    required this.level,
  });

  final String date;
  final int completed;
  final int total;
  final int pct;
  final int level;

  factory HeatmapCell.fromJson(Map<String, dynamic> json) {
    return HeatmapCell(
      date: (json['date'] ?? '') as String,
      completed: _asInt(json['completed']) ?? 0,
      total: _asInt(json['total']) ?? 0,
      pct: _asInt(json['pct']) ?? 0,
      level: _asInt(json['level']) ?? 0,
    );
  }
}

class HabitBreakdownItem {
  const HabitBreakdownItem({
    required this.id,
    required this.name,
    required this.pct7d,
    required this.pct30d,
  });

  final String id;
  final String name;
  final int pct7d;
  final int pct30d;

  factory HabitBreakdownItem.fromJson(Map<String, dynamic> json) {
    return HabitBreakdownItem(
      id: (json['id'] ?? '') as String,
      name: (json['name'] ?? '') as String,
      pct7d: _asInt(json['pct7d']) ?? 0,
      pct30d: _asInt(json['pct30d']) ?? 0,
    );
  }
}

class StrengthExerciseOption {
  const StrengthExerciseOption({
    required this.id,
    required this.name,
    required this.hasData,
  });

  final String id;
  final String name;
  final bool hasData;

  factory StrengthExerciseOption.fromJson(Map<String, dynamic> json) {
    return StrengthExerciseOption(
      id: (json['id'] ?? '') as String,
      name: (json['name'] ?? '') as String,
      hasData: (json['hasData'] ?? false) as bool,
    );
  }
}

class StrengthPoint {
  const StrengthPoint({
    required this.date,
    required this.est1RmKg,
    required this.isPr,
  });

  final String date;
  final double est1RmKg;
  final bool isPr;

  factory StrengthPoint.fromJson(Map<String, dynamic> json) {
    return StrengthPoint(
      date: (json['date'] ?? '') as String,
      est1RmKg: _asDouble(json['est1RmKg']) ?? 0,
      isPr: (json['isPr'] ?? false) as bool,
    );
  }
}

class BodyweightPoint {
  const BodyweightPoint({
    required this.date,
    required this.value,
    required this.rollingAvg,
  });

  final String date;
  final double? value;
  final double? rollingAvg;

  factory BodyweightPoint.fromJson(Map<String, dynamic> json) {
    return BodyweightPoint(
      date: (json['date'] ?? '') as String,
      value: _asDouble(json['value']),
      rollingAvg: _asDouble(json['rollingAvg']),
    );
  }
}

class WeeklyReviewData {
  const WeeklyReviewData({
    required this.weekKey,
    required this.fromDate,
    required this.toDate,
    required this.habitCompletionPct,
    required this.deepWorkHours,
    required this.workoutsCompleted,
    required this.prsHit,
    required this.tasksCompleted,
    required this.tasksRolledOver,
  });

  final String weekKey;
  final String fromDate;
  final String toDate;
  final int habitCompletionPct;
  final double deepWorkHours;
  final int workoutsCompleted;
  final int prsHit;
  final int tasksCompleted;
  final int tasksRolledOver;

  factory WeeklyReviewData.fromJson(Map<String, dynamic> json) {
    return WeeklyReviewData(
      weekKey: (json['weekKey'] ?? '') as String,
      fromDate: (json['fromDate'] ?? '') as String,
      toDate: (json['toDate'] ?? '') as String,
      habitCompletionPct: _asInt(json['habitCompletionPct']) ?? 0,
      deepWorkHours: _asDouble(json['deepWorkHours']) ?? 0,
      workoutsCompleted: _asInt(json['workoutsCompleted']) ?? 0,
      prsHit: _asInt(json['prsHit']) ?? 0,
      tasksCompleted: _asInt(json['tasksCompleted']) ?? 0,
      tasksRolledOver: _asInt(json['tasksRolledOver']) ?? 0,
    );
  }
}

class HydrationPoint {
  const HydrationPoint({required this.date, required this.waterMl});
  final String date;
  final int? waterMl;

  factory HydrationPoint.fromJson(Map<String, dynamic> json) {
    return HydrationPoint(
      date: (json['date'] ?? '') as String,
      waterMl: _asInt(json['waterMl']),
    );
  }
}

class HydrationStats {
  const HydrationStats({
    required this.targetMl,
    required this.avgMl,
    required this.goalHitDays,
    required this.series,
  });

  final int targetMl;
  final int? avgMl;
  final int goalHitDays;
  final List<HydrationPoint> series;

  factory HydrationStats.fromJson(Map<String, dynamic> json) {
    return HydrationStats(
      targetMl: _asInt(json['targetMl']) ?? 2500,
      avgMl: _asInt(json['avgMl']),
      goalHitDays: _asInt(json['goalHitDays']) ?? 0,
      series: ((json['series'] as List<dynamic>?) ?? const [])
          .map((e) => HydrationPoint.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class InsightsPayload {
  const InsightsPayload({
    required this.range,
    required this.fromDate,
    required this.toDate,
    required this.sleepAvgHours,
    required this.bedtimeDriftMins,
    required this.sleepSeries,
    required this.phoneSource,
    required this.phoneVsFocus,
    required this.heatmap,
    required this.habitBreakdown,
    required this.selectedExerciseId,
    required this.strengthExercises,
    required this.strengthSeries,
    required this.bodyweightSeries,
    this.hydration,
    required this.weeklyReview,
  });

  final String range;
  final String fromDate;
  final String toDate;
  final double? sleepAvgHours;
  final int? bedtimeDriftMins;
  final List<SleepPoint> sleepSeries;
  final String phoneSource;
  final List<PhoneFocusPoint> phoneVsFocus;
  final List<HeatmapCell> heatmap;
  final List<HabitBreakdownItem> habitBreakdown;
  final String? selectedExerciseId;
  final List<StrengthExerciseOption> strengthExercises;
  final List<StrengthPoint> strengthSeries;
  final List<BodyweightPoint> bodyweightSeries;
  final HydrationStats? hydration;
  final WeeklyReviewData weeklyReview;

  factory InsightsPayload.fromJson(Map<String, dynamic> json) {
    final sleep = (json['sleep'] as Map<String, dynamic>?) ?? const {};
    final pvf = (json['phoneVsFocus'] as Map<String, dynamic>?) ?? const {};
    final habits = (json['habits'] as Map<String, dynamic>?) ?? const {};
    final strength = (json['strength'] as Map<String, dynamic>?) ?? const {};
    final bw = (json['bodyweight'] as Map<String, dynamic>?) ?? const {};
    final hydrationRaw = json['hydration'];

    return InsightsPayload(
      range: (json['range'] ?? '30d') as String,
      fromDate: (json['fromDate'] ?? '') as String,
      toDate: (json['toDate'] ?? '') as String,
      sleepAvgHours: _asDouble(sleep['avgHours']),
      bedtimeDriftMins: _asInt(sleep['bedtimeDriftMins']),
      sleepSeries: ((sleep['series'] as List<dynamic>?) ?? const [])
          .map((e) => SleepPoint.fromJson(e as Map<String, dynamic>))
          .toList(),
      phoneSource: (pvf['source'] ?? 'manual') as String,
      phoneVsFocus: ((pvf['series'] as List<dynamic>?) ?? const [])
          .map((e) => PhoneFocusPoint.fromJson(e as Map<String, dynamic>))
          .toList(),
      heatmap: ((habits['heatmap'] as List<dynamic>?) ?? const [])
          .map((e) => HeatmapCell.fromJson(e as Map<String, dynamic>))
          .toList(),
      habitBreakdown: ((habits['breakdown'] as List<dynamic>?) ?? const [])
          .map((e) => HabitBreakdownItem.fromJson(e as Map<String, dynamic>))
          .toList(),
      selectedExerciseId: strength['selectedExerciseId'] as String?,
      strengthExercises: ((strength['exercises'] as List<dynamic>?) ?? const [])
          .map((e) => StrengthExerciseOption.fromJson(e as Map<String, dynamic>))
          .toList(),
      strengthSeries: ((strength['series'] as List<dynamic>?) ?? const [])
          .map((e) => StrengthPoint.fromJson(e as Map<String, dynamic>))
          .toList(),
      bodyweightSeries: ((bw['series'] as List<dynamic>?) ?? const [])
          .map((e) => BodyweightPoint.fromJson(e as Map<String, dynamic>))
          .toList(),
      hydration: hydrationRaw is Map<String, dynamic>
          ? HydrationStats.fromJson(hydrationRaw)
          : null,
      weeklyReview: WeeklyReviewData.fromJson(
        (json['weeklyReview'] as Map<String, dynamic>?) ?? const {},
      ),
    );
  }
}

class CoachUsage {
  const CoachUsage({
    required this.date,
    required this.requestsUsed,
    required this.requestLimit,
    required this.totalTokens,
    required this.tokenLimit,
    required this.usedPercent,
    required this.remainingPercent,
    required this.status,
    required this.rateLimited,
  });

  final String date;
  final int requestsUsed;
  final int requestLimit;
  final int totalTokens;
  final int tokenLimit;
  final int usedPercent;
  final int remainingPercent;
  final String status; // 'ok' | 'warning' | 'critical' | 'exhausted'
  final bool rateLimited;

  factory CoachUsage.fromJson(Map<String, dynamic> json) {
    final usedPct = (_asInt(json['usedPercent']) ?? 0).clamp(0, 100);
    return CoachUsage(
      date: (json['date'] ?? '').toString(),
      requestsUsed: _asInt(json['requestsUsed']) ?? 0,
      requestLimit: _asInt(json['requestLimit']) ?? 50,
      totalTokens: _asInt(json['totalTokens']) ?? 0,
      tokenLimit: _asInt(json['tokenLimit']) ?? 250000,
      usedPercent: usedPct,
      remainingPercent: (_asInt(json['remainingPercent']) ?? (100 - usedPct)).clamp(0, 100),
      status: (json['status'] ?? 'ok').toString(),
      rateLimited: _asBool(json['rateLimited']),
    );
  }
}

class CoachStatus {
  const CoachStatus({
    required this.configured,
    required this.model,
    required this.liveModel,
    required this.liveVoices,
    required this.mode,
    required this.suggestedPrompts,
    this.usage,
  });

  final bool configured;
  final String model;
  final String liveModel;
  final List<String> liveVoices;
  final String mode;
  final List<String> suggestedPrompts;
  final CoachUsage? usage;

  static const defaultVoices = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede', 'Zephyr'];

  factory CoachStatus.fromJson(Map<String, dynamic> json) {
    final voicesRaw = ((json['liveVoices'] as List<dynamic>?) ?? const [])
        .map((e) => e.toString())
        .where((e) => e.isNotEmpty)
        .toList();
    return CoachStatus(
      configured: (json['configured'] ?? false) as bool,
      model: (json['model'] ?? '') as String,
      liveModel: (json['liveModel'] ?? 'gemini-4-live').toString(),
      liveVoices: voicesRaw.isNotEmpty ? voicesRaw : defaultVoices,
      mode: (json['mode'] ?? 'unconfigured') as String,
      suggestedPrompts: ((json['suggestedPrompts'] as List<dynamic>?) ?? const [])
          .map((e) => e.toString())
          .toList(),
      usage: json['usage'] is Map
          ? CoachUsage.fromJson(_asMap(json['usage']))
          : null,
    );
  }
}

class CoachActionItem {
  const CoachActionItem({
    required this.tool,
    required this.ok,
    required this.summary,
  });

  final String tool;
  final bool ok;
  final String summary;

  factory CoachActionItem.fromJson(Map<String, dynamic> json) {
    return CoachActionItem(
      tool: (json['tool'] ?? '') as String,
      ok: (json['ok'] ?? false) as bool,
      summary: (json['summary'] ?? '') as String,
    );
  }
}

class CoachLiveToken {
  const CoachLiveToken({
    required this.token,
    required this.model,
    required this.voice,
    required this.apiVersion,
    required this.expiresAt,
    required this.contextDate,
    required this.contextSummary,
    this.usage,
  });

  final String token;
  final String model;
  final String voice;
  final String apiVersion;
  final String expiresAt;
  final String contextDate;
  final CoachContextSummary contextSummary;
  final CoachUsage? usage;

  factory CoachLiveToken.fromJson(Map<String, dynamic> json) {
    return CoachLiveToken(
      token: (json['token'] ?? '') as String,
      model: (json['model'] ?? 'gemini-4-live') as String,
      voice: (json['voice'] ?? 'Kore') as String,
      apiVersion: (json['apiVersion'] ?? 'v1beta') as String,
      expiresAt: (json['expiresAt'] ?? '') as String,
      contextDate: (json['contextDate'] ?? '') as String,
      contextSummary: CoachContextSummary.fromJson(
        (json['contextSummary'] as Map<String, dynamic>?) ?? const {},
      ),
      usage: json['usage'] is Map
          ? CoachUsage.fromJson(_asMap(json['usage']))
          : null,
    );
  }
}

class CoachToolResult {
  const CoachToolResult({
    required this.ok,
    required this.mutatedTasks,
    required this.summary,
    required this.result,
  });

  final bool ok;
  final bool mutatedTasks;
  final String summary;
  final Map<String, dynamic> result;

  factory CoachToolResult.fromJson(Map<String, dynamic> json) {
    return CoachToolResult(
      ok: (json['ok'] ?? false) as bool,
      mutatedTasks: (json['mutatedTasks'] ?? false) as bool,
      summary: (json['summary'] ?? '') as String,
      result: (json['result'] as Map<String, dynamic>?) ?? const {},
    );
  }
}

class CoachContextSummary {
  const CoachContextSummary({
    required this.top3Total,
    required this.top3Done,
    required this.habitsScheduled,
    required this.habitsDone,
    required this.todayFocusMins,
    required this.sleepHours,
    required this.recentWorkouts,
    required this.pinnedNotes,
  });

  final int top3Total;
  final int top3Done;
  final int habitsScheduled;
  final int habitsDone;
  final int todayFocusMins;
  final double? sleepHours;
  final int recentWorkouts;
  final int pinnedNotes;

  factory CoachContextSummary.fromJson(Map<String, dynamic> json) {
    return CoachContextSummary(
      top3Total: _asInt(json['top3Total']) ?? 0,
      top3Done: _asInt(json['top3Done']) ?? 0,
      habitsScheduled: _asInt(json['habitsScheduled']) ?? 0,
      habitsDone: _asInt(json['habitsDone']) ?? 0,
      todayFocusMins: _asInt(json['todayFocusMins']) ?? 0,
      sleepHours: _asDouble(json['sleepHours']),
      recentWorkouts: _asInt(json['recentWorkouts']) ?? 0,
      pinnedNotes: _asInt(json['pinnedNotes']) ?? 0,
    );
  }
}

class CoachChatReply {
  const CoachChatReply({
    required this.reply,
    required this.model,
    required this.mode,
    required this.interactionId,
    required this.contextDate,
    required this.contextSummary,
    required this.suggestedFollowUps,
    this.actions = const [],
    this.mutatedTasks = false,
    this.usage,
  });

  final String reply;
  final String model;
  final String mode;
  final String? interactionId;
  final String contextDate;
  final CoachContextSummary contextSummary;
  final List<String> suggestedFollowUps;
  final List<CoachActionItem> actions;
  final bool mutatedTasks;
  final CoachUsage? usage;

  factory CoachChatReply.fromJson(Map<String, dynamic> json) {
    return CoachChatReply(
      reply: (json['reply'] ?? '') as String,
      model: (json['model'] ?? '') as String,
      mode: (json['mode'] ?? 'interactions') as String,
      interactionId: json['interactionId'] as String?,
      contextDate: (json['contextDate'] ?? '') as String,
      contextSummary: CoachContextSummary.fromJson(
        (json['contextSummary'] as Map<String, dynamic>?) ?? const {},
      ),
      suggestedFollowUps: ((json['suggestedFollowUps'] as List<dynamic>?) ?? const [])
          .map((e) => e.toString())
          .toList(),
      actions: ((json['actions'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(CoachActionItem.fromJson)
          .toList(),
      mutatedTasks: (json['mutatedTasks'] ?? false) as bool,
      usage: json['usage'] is Map
          ? CoachUsage.fromJson(_asMap(json['usage']))
          : null,
    );
  }
}
