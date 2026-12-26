import 'package:daily_os_app/data/models/daily_os_models.dart';
import 'package:daily_os_app/data/repositories/daily_os_repository.dart';
import 'package:daily_os_app/data/services/api_client.dart';
import 'package:daily_os_app/data/services/offline_outbox.dart';
import 'package:daily_os_app/ui/core/app_controller.dart';
import 'package:daily_os_app/ui/core/theme.dart';
import 'package:daily_os_app/ui/core/widgets.dart';
import 'package:daily_os_app/ui/features/insights/monochrome_charts.dart';
import 'package:daily_os_app/ui/features/sleep/sleep_sheets.dart';
import 'package:daily_os_app/ui/features/today/focus_zen_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  group('Daily OS domain & serialization', () {
    test('parseQuickTask extracts list, tomorrow date, and top3 flag', () {
      final parsed = parseQuickTask('Ship Flutter app #work @tomorrow !top3', '2026-12-25');
      expect(parsed.title, 'Ship Flutter app');
      expect(parsed.listName, 'Work');
      expect(parsed.scheduledDate, '2026-12-26');
      expect(parsed.isTop3, isTrue);
    });

    test('sleep clock and duration helpers format accurately', () {
      final mins = DailyOsDate.sleepMinutes('2026-12-24T23:35:00.000Z', '2026-12-25T07:15:00.000Z');
      expect(mins, 460);
      expect(DailyOsDate.formatHm(mins), '7h 40m');
      expect(formatWrappedClock(23.5), '23:30');
      expect(formatWrappedClock(25.25), '01:15');
    });

    test('bedtime target date, wall-clock encoding, and morning prompt trigger work accurately', () {
      final bedEvening = DateTime(2026, 12, 25, 23, 15);
      expect(DailyOsDate.toWallClockUtcIso(bedEvening), '2026-12-25T23:15:00.000Z');
      expect(DailyOsDate.sleepTargetDate(bedEvening), '2026-12-26');

      final bedLate = DateTime(2026, 12, 26, 1, 20);
      expect(DailyOsDate.sleepTargetDate(bedLate), '2026-12-26');

      final pickedAfterMidnight = DailyOsDate.resolveBedtimeLocal(
        DateTime(2026, 12, 25, 23, 15),
        0,
        30,
      );
      expect(pickedAfterMidnight, DateTime(2026, 12, 26, 0, 30));

      final wake = DailyOsDate.resolveWakeTimeLocal(
        bedEvening,
        7,
        10,
        anchor: DateTime(2026, 12, 26, 7, 15),
      );
      expect(DailyOsDate.toWallClockUtcIso(wake), '2026-12-26T07:10:00.000Z');

      expect(
        DailyOsDate.shouldPromptMorningCheckin(
          bedEvening,
          '2026-12-26',
          now: DateTime(2026, 12, 25, 23, 25),
        ),
        isFalse,
      );
      expect(
        DailyOsDate.shouldPromptMorningCheckin(
          bedEvening,
          '2026-12-26',
          now: DateTime(2026, 12, 26, 6, 45),
        ),
        isTrue,
      );

      expect(DailyOsDate.isBedtimeWindow(DateTime(2026, 12, 26, 10, 30)), isFalse);
      expect(DailyOsDate.isBedtimeWindow(DateTime(2026, 12, 26, 19, 59)), isFalse);
      expect(DailyOsDate.isBedtimeWindow(DateTime(2026, 12, 26, 20, 0)), isTrue);
      expect(DailyOsDate.isBedtimeWindow(DateTime(2026, 12, 26, 1, 30)), isTrue);
      expect(DailyOsDate.isBedtimeWindow(DateTime(2026, 12, 26, 4, 0)), isFalse);

      expect(DailyOsDate.formatWater(0), '0 ml');
      expect(DailyOsDate.formatWater(750), '750 ml');
      expect(DailyOsDate.formatWater(1000), '1L');
      expect(DailyOsDate.formatWater(1250), '1.25L');
      expect(DailyOsDate.formatWater(2500), '2.5L');
    });

    test('TodayPayload parses activeSleep session cleanly', () {
      final payload = TodayPayload.fromJson({
        'date': '2026-12-26',
        'tomorrowDate': '2026-12-27',
        'settings': <String, dynamic>{},
        'dailyLog': {'date': '2026-12-26'},
        'activeSleep': {
          'date': '2026-12-26',
          'sleepStart': '2026-12-25T23:15:00.000Z',
        },
        'screenTime': {'source': 'manual'},
      });

      expect(payload.activeSleep, isNotNull);
      expect(payload.activeSleep!.targetDate, '2026-12-26');
      expect(payload.activeSleep!.sleepStartIso, '2026-12-25T23:15:00.000Z');
    });

    test('InsightsPayload parses sleep window fields cleanly', () {
      final payload = InsightsPayload.fromJson({
        'range': '30d',
        'fromDate': '2026-11-26',
        'toDate': '2026-12-25',
        'sleep': {
          'avgHours': 7.6,
          'bedtimeDriftMins': 18,
          'series': [
            {
              'date': '2026-12-25',
              'hours': 7.67,
              'quality': 4,
              'bedtimeHour': 23.58,
              'wakeHour': 7.25,
            },
          ],
        },
        'phoneVsFocus': {'source': 'manual', 'series': <dynamic>[]},
        'habits': {'heatmap': <dynamic>[], 'breakdown': <dynamic>[]},
        'strength': {'exercises': <dynamic>[], 'series': <dynamic>[]},
        'bodyweight': {'series': <dynamic>[]},
        'weeklyReview': {
          'weekKey': '2026-W52',
          'fromDate': '2026-12-21',
          'toDate': '2026-12-27',
          'habitCompletionPct': 80,
          'deepWorkHours': 12.5,
          'workoutsCompleted': 4,
          'prsHit': 2,
          'tasksCompleted': 18,
          'tasksRolledOver': 1,
        },
      });

      expect(payload.sleepAvgHours, 7.6);
      expect(payload.bedtimeDriftMins, 18);
      expect(payload.sleepSeries.single.bedtimeHour, 23.58);
      expect(payload.weeklyReview.prsHit, 2);
    });

    test('computes unified daily score, anti-guilt tiers, day period, and parses Calendar/Dossier payloads', () {
      final score = DailyOsDate.computeDailyScore(
        top3Done: 3,
        top3Total: 3,
        habitsDone: 4,
        habitsTotal: 4,
        sleepLogged: true,
        waterMl: 2500,
        waterTargetMl: 2500,
        shutdownDone: true,
      );
      expect(score, 100);
      expect(
        DailyOsDate.computeDayTier(
          score: score,
          top3Done: 3,
          habitsDone: 4,
          habitsTotal: 4,
          shutdownDone: true,
        ),
        'full_sweep',
      );
      expect(DailyOsDate.formatCompactHm(0), '0m');
      expect(DailyOsDate.formatCompactHm(45), '45m');
      expect(DailyOsDate.formatCompactHm(90), '1h 30m');
      expect(DailyOsDate.dayPeriod(DateTime(2026, 12, 26, 9, 0)), 'morning');
      expect(DailyOsDate.dayPeriod(DateTime(2026, 12, 26, 14, 0)), 'midday');
      expect(DailyOsDate.dayPeriod(DateTime(2026, 12, 26, 20, 0)), 'evening');

      final cal = CalendarPayload.fromJson({
        'month': '2026-12',
        'today': '2026-12-26',
        'yesterday': '2026-12-25',
        'days': [
          {
            'date': '2026-12-25',
            'score': 96,
            'tier': 'full_sweep',
            'top3Done': 3,
            'top3Total': 3,
            'habitsDone': 5,
            'habitsTotal': 5,
            'waterHit': true,
            'shutdownDone': true,
            'isGraceEditable': true,
          },
        ],
        'summary': {
          'activeStreak': 7,
          'momentum14dPct': 86,
          'fullSweepCount': 4,
          'monthAvgScore': 84,
        },
      });
      expect(cal.summary.activeStreak, 7);
      expect(cal.days.single.isGraceEditable, isTrue);

      final dossier = DayDossierPayload.fromJson({
        'date': '2026-12-25',
        'logicalToday': '2026-12-26',
        'isToday': false,
        'canGraceEdit': true,
        'score': 96,
        'tier': 'full_sweep',
        'settings': {'weightUnit': 'kg', 'waterTargetMl': 2500},
        'dailyLog': {'date': '2026-12-25', 'reflectionWin': 'Shipped Flutter parity'},
        'focusMins': 95,
      });
      expect(dossier.canGraceEdit, isTrue);
      expect(dossier.dailyLog.reflectionWin, 'Shipped Flutter parity');
    });

    test('TodayPayload and WeeklyResetPayload parse proactive signals, brief, and weekly reset', () {
      final today = TodayPayload.fromJson({
        'date': '2026-12-27',
        'tomorrowDate': '2026-12-28',
        'settings': {'userId': 'u1', 'dayResetHour': 4, 'weightUnit': 'kg'},
        'dailyLog': {'date': '2026-12-27', 'shutdownDone': false},
        'sleepTrend': {
          'avg3dHours': 5.6,
          'recentSleepDays': 3,
          'bedtimeDriftMins': 72,
          'bedtimeSampleCount': 4,
        },
        'morningBrief': {
          'date': '2026-12-27',
          'headline': '5.6h sleep avg — keep Top 3 lean.',
          'advice': 'Start with one 25m focus block.',
          'source': 'ai',
          'suggestedTop3': [
            {'title': 'Ship API update', 'taskId': 't1'},
          ],
        },
        'signals': [
          {
            'id': 'stuck_task:t2',
            'kind': 'stuck_task',
            'priority': 40,
            'label': 'Stuck Task · Rolled 4×',
            'headline': 'Write memo',
            'taskId': 't2',
            'taskTitle': 'Write memo',
            'rolloverCount': 4,
          },
        ],
      });

      expect(today.sleepTrend?.avg3dHours, 5.6);
      expect(today.sleepTrend?.bedtimeDriftMins, 72);
      expect(today.morningBrief?.source, 'ai');
      expect(today.morningBrief?.suggestedTop3.first.taskId, 't1');
      expect(today.signals.length, 1);
      expect(today.signals.first.kind, 'stuck_task');
      expect(today.signals.first.rolloverCount, 4);

      final weekly = WeeklyResetPayload.fromJson({
        'weekKey': '2026-W52',
        'nextWeekKey': '2026-W53',
        'fromDate': '2026-12-21',
        'toDate': '2026-12-27',
        'windowActive': true,
        'sealed': false,
        'aiSummary': 'Strong deep work week.',
        'topWin': 'Shipped proactive OS',
        'topBlocker': 'Late sleep',
        'stats': {
          'habitCompletionPct': 82,
          'deepWorkHours': 14.5,
          'tasksCompleted': 18,
          'workoutsCompleted': 4,
          'prsHit': 2,
        },
        'habitDropoffs': [
          {'id': 'h1', 'name': 'Read 20m', 'pct': 43},
        ],
        'stuckTasks': [
          {'id': 't2', 'title': 'Write memo', 'rolloverCount': 4},
        ],
        'nextWeekTargets': [
          {'id': 'tg1', 'title': 'Release v2'},
        ],
      });

      expect(weekly.weekKey, '2026-W52');
      expect(weekly.habitCompletionPct, 82);
      expect(weekly.habitDropoffs.first.name, 'Read 20m');
      expect(weekly.stuckTasks.first.rolloverCount, 4);
      expect(weekly.nextWeekTargets.first.title, 'Release v2');
    });
  });

  testWidgets('Shadow Monarch widgets and SleepWindowChart render without error', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: OsTheme.build(OsPalette.dark),
        home: const Scaffold(
          body: Padding(
            padding: EdgeInsets.all(16),
            child: ObsidianCard(
              variant: ObsidianSurfaceVariant.raised,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  MonochromeProgressBar(value: 0.65),
                  SizedBox(height: 12),
                  HydrationRingGauge(progress: 0.5),
                  SizedBox(height: 12),
                  SizedBox(
                    height: 140,
                    width: 300,
                    child: SleepWindowChart(
                      series: [
                        SleepPoint(
                          date: '2026-12-25',
                          hours: 7.5,
                          quality: 4,
                          bedtimeHour: 23.5,
                          wakeHour: 7.0,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );

    expect(find.byType(ObsidianCard), findsOneWidget);
    expect(find.byType(SleepWindowChart), findsOneWidget);
  });

  testWidgets('Going to Sleep and Wake Check-in sheets render and allow quality selection', (tester) async {
    final controller = AppController(repo: DailyOsRepository(apiClient: ApiClient()));
    addTearDown(controller.dispose);

    await tester.pumpWidget(
      MaterialApp(
        theme: OsTheme.build(OsPalette.dark),
        home: Scaffold(
          body: Builder(
            builder: (ctx) => Column(
              children: [
                TextButton(
                  onPressed: () => showGoingToSleepSheet(ctx, controller: controller),
                  child: const Text('Open Bedtime'),
                ),
                TextButton(
                  onPressed: () => showWakeCheckinSheet(
                    ctx,
                    controller: controller,
                    session: ActiveSleepSession(
                      targetDate: '2026-12-26',
                      sleepStartIso: '2026-12-25T23:15:00.000Z',
                      detectedWakeAt: DateTime(2026, 12, 26, 7, 0),
                    ),
                  ),
                  child: const Text('Open Wake'),
                ),
              ],
            ),
          ),
        ),
      ),
    );

    // Open Going to Sleep sheet
    await tester.tap(find.text('Open Bedtime'));
    await tester.pumpAndSettle();
    expect(find.text('Going to Sleep'), findsOneWidget);
    expect(find.text('Now'), findsOneWidget);
    expect(find.text('Pick time'), findsOneWidget);

    await tester.tap(find.text('Close'));
    await tester.pumpAndSettle();

    // Open Good Morning Wake Check-in sheet
    await tester.tap(find.text('Open Wake'));
    await tester.pumpAndSettle();
    expect(find.text('How was your sleep?'), findsOneWidget);
    expect(find.text('Phone pickup detected at 07:00'), findsOneWidget);
    expect(find.text('Select quality to save'), findsOneWidget);

    // Tap rating 4 ("Good") -> save CTA unlocks
    await tester.tap(find.text('Good'));
    await tester.pump();
    expect(find.text('Log Sleep ✓'), findsOneWidget);
  });

  testWidgets('FocusZenScreen renders active focus session with Log & Mark Done', (tester) async {
    final controller = AppController(repo: DailyOsRepository(apiClient: ApiClient()));
    addTearDown(controller.dispose);
    controller.startFocus(taskId: 't-1', label: 'Deep Architecture', pomodoroMins: 25);

    await tester.pumpWidget(
      MaterialApp(
        theme: OsTheme.build(OsPalette.dark),
        home: FocusZenScreen(controller: controller),
      ),
    );

    expect(find.text('Deep Architecture'), findsOneWidget);
    expect(find.text('Log & Mark Done'), findsOneWidget);
    expect(find.text('Pause'), findsOneWidget);
    controller.discardFocus();
  });

  group('API client & offline outbox resilience', () {
    test('validateAndNormalizeBaseUrl normalizes scheme and /api suffix', () {
      final prod = ApiClient.validateAndNormalizeBaseUrl('lifeos-six-gules-58.vercel.app/');
      expect(prod.error, isNull);
      expect(prod.url, 'https://lifeos-six-gules-58.vercel.app/api');

      final local = ApiClient.validateAndNormalizeBaseUrl('10.0.2.2:3001');
      expect(local.error, isNull);
      expect(local.url, 'http://10.0.2.2:3001/api');

      final empty = ApiClient.validateAndNormalizeBaseUrl('   ');
      expect(empty.url, isNull);
      expect(empty.error, isNotNull);
    });

    test('ApiClient retries once with refreshed JWT on 401', () async {
      var calls = 0;
      final mock = MockClient((req) async {
        calls++;
        if (req.headers['Authorization'] == 'Bearer stale-token') {
          return http.Response('{"error":"Invalid or expired session token"}', 401);
        }
        return http.Response('{"ok":true}', 200);
      });

      final api = ApiClient(
        httpClient: mock,
        baseUrl: 'https://example.com/api',
        tokenProvider: () async => 'stale-token',
        tokenRefresher: () async => 'fresh-token',
      );

      final res = await api.getJson('/today');
      expect(res['ok'], isTrue);
      expect(calls, 2);
    });

    test('OfflineOutbox preserves queued writes on 401 and flushes once authorized', () async {
      SharedPreferences.setMockInitialValues({});
      final outbox = OfflineOutbox();
      await outbox.enqueue(
        method: 'PUT',
        path: '/daily-logs/2026-12-26',
        body: {'waterMl': 500},
      );
      expect(await outbox.pendingCount(), 1);

      var allow = false;
      final mock = MockClient((req) async {
        if (!allow) return http.Response('{"error":"Unauthorized"}', 401);
        return http.Response('{"ok":true}', 200);
      });
      final api = ApiClient(httpClient: mock, baseUrl: 'https://example.com/api');

      // 401 must NOT discard queued user data
      final first = await outbox.flush(api);
      expect(first.synced, 0);
      expect(first.remaining, 1);

      // Once authorized, queued write flushes cleanly
      allow = true;
      final second = await outbox.flush(api);
      expect(second.synced, 1);
      expect(second.remaining, 0);
    });
  });
}
