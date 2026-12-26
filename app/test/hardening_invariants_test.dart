import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:daily_os_app/data/models/daily_os_models.dart';
import 'package:daily_os_app/data/repositories/daily_os_repository.dart';
import 'package:daily_os_app/data/services/api_client.dart';
import 'package:daily_os_app/data/services/offline_outbox.dart';
import 'package:daily_os_app/ui/core/app_controller.dart';
import 'package:daily_os_app/ui/core/theme.dart';
import 'package:daily_os_app/ui/core/widgets.dart';
import 'package:daily_os_app/ui/features/auth/auth_screen.dart';
import 'package:daily_os_app/ui/features/insights/monochrome_charts.dart';
import 'package:daily_os_app/ui/features/settings/settings_screen.dart';

void main() {
  setUpAll(() {
    GoogleFonts.config.allowRuntimeFetching = false;
  });

  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  group('Contract parsing & null/edge safety', () {
    test('models safely handle nulls, numeric strings, and non-finite values', () {
      final settings = UserSettings.fromJson({});
      expect(settings.preferTelemetryOverManual, isTrue);
      expect(settings.dayResetHour, 4);
      expect(settings.waterTargetMl, 2500);

      final log = DailyLog.fromJson({
        'date': null,
        'bodyweightKg': 'NaN',
        'waterMl': '2500',
        'shutdownDone': 'true',
      });
      expect(log.date, '');
      expect(log.bodyweightKg, isNull);
      expect(log.waterMl, 2500);
      expect(log.shutdownDone, isTrue);

      final overview = WorkoutsOverview.fromJson({
        'ghosts': {'ex1': 'invalid-not-a-list'},
        'exercises': <dynamic>[],
      });
      expect(overview.ghosts['ex1'], isEmpty);
    });

    test('parseQuickTask aligns with shared @tmrw, @YYYY-MM-DD, !top, and tag-only fallback', () {
      final p1 = parseQuickTask('Ship API #work @tmrw !top', '2026-12-26');
      expect(p1.title, 'Ship API');
      expect(p1.listName, 'Work');
      expect(p1.scheduledDate, '2026-12-27');
      expect(p1.isTop3, isTrue);

      final p2 = parseQuickTask('Review PR @2027-01-05', '2026-12-26');
      expect(p2.title, 'Review PR');
      expect(p2.scheduledDate, '2027-01-05');

      final p3 = parseQuickTask('#work !top3', '2026-12-26');
      expect(p3.title, isNotEmpty);
      expect(p3.isTop3, isTrue);
    });
  });

  group('ApiClient & OfflineOutbox resilience', () {
    test('decodes UTF-8 punctuation accurately without charset header', () async {
      final bytes = utf8.encode(jsonEncode({'headline': '3d avg · 6h — don’t drift ×2'}));
      final mock = MockClient((_) async => http.Response.bytes(bytes, 200));
      final client = ApiClient(httpClient: mock, baseUrl: 'http://localhost:3001/api');
      final res = await client.getJson('/today');
      expect(res['headline'], '3d avg · 6h — don’t drift ×2');
    });

    test('throws ApiException on invalid JSON in 200 response and preserves 401 when refresher throws', () async {
      final badJsonClient = ApiClient(
        httpClient: MockClient((_) async => http.Response('<html>error</html>', 200)),
        baseUrl: 'http://localhost:3001/api',
      );
      expect(
        () => badJsonClient.getJson('/today'),
        throwsA(isA<ApiException>().having((e) => e.message, 'message', contains('Invalid JSON'))),
      );

      final authErrClient = ApiClient(
        httpClient: MockClient((_) async => http.Response('{"error":"Expired"}', 401)),
        baseUrl: 'http://localhost:3001/api',
        tokenProvider: () async => 'stale-token',
        tokenRefresher: () async => throw Exception('offline refresh failed'),
      );
      expect(
        () => authErrClient.getJson('/today'),
        throwsA(isA<ApiException>().having((e) => e.isAuthError, 'isAuthError', isTrue)),
      );
    });

    test('OfflineOutbox preserves mutations enqueued during an in-flight flush', () async {
      final outbox = OfflineOutbox();
      await outbox.enqueue(method: 'PUT', path: '/daily-logs/2026-12-26', body: {'waterMl': 250});

      final gate = Completer<void>();
      final mock = MockClient((req) async {
        await gate.future;
        return http.Response('{"ok":true}', 200);
      });
      final api = ApiClient(httpClient: mock, baseUrl: 'http://localhost:3001/api');

      final flushFuture = outbox.flush(api);
      await outbox.enqueue(method: 'PUT', path: '/daily-logs/2026-12-26', body: {'waterMl': 500});
      gate.complete();

      final result = await flushFuture;
      expect(result.synced, 1);
      expect(result.remaining, 1);
    });
  });

  group('Controller async lifecycle & timer invariants', () {
    test('FocusTimerController.keepGoing preserves elapsed time', () {
      final mock = MockClient((_) async => http.Response('{"session":{}}', 201));
      final repo = DailyOsRepository(apiClient: ApiClient(httpClient: mock, baseUrl: 'http://localhost:3001/api'));
      final timer = FocusTimerController(repo: repo, onSessionLogged: () {});
      timer.start(label: 'Deep Work', pomodoroMins: 25);
      timer.keepGoing();
      expect(timer.mode, 'stopwatch');
      expect(timer.running, isTrue);
      timer.dispose();
    });

    test('AppController.dispose prevents post-dispose notifyListeners crash', () {
      final mock = MockClient((_) async => http.Response('{"ok":true}', 200));
      final controller = AppController(
        repo: DailyOsRepository(apiClient: ApiClient(httpClient: mock, baseUrl: 'http://localhost:3001/api')),
      );
      controller.dispose();
      // Calling bumpRevision after dispose must be a safe no-op
      expect(() => controller.bumpRevision(), returnsNormally);
    });
  });

  group('Small-screen (320x568) & scaled text (1.5x) layout invariants', () {
    Widget wrapCompact(Widget child) {
      return MaterialApp(
        theme: OsTheme.darkTheme,
        home: MediaQuery(
          data: const MediaQueryData(
            size: Size(320, 568),
            textScaler: TextScaler.linear(1.5),
          ),
          child: Scaffold(body: child),
        ),
      );
    }

    testWidgets('MonochromeProgressBar & SleepWindowChart handle NaN and tiny sizes without crashing', (tester) async {
      await tester.pumpWidget(
        wrapCompact(
          const Column(
            children: [
              MonochromeProgressBar(value: double.nan),
              SizedBox(
                width: 240,
                height: 120,
                child: SleepWindowChart(
                  series: [
                    SleepPoint(
                      date: '12',
                      hours: double.nan,
                      quality: 4,
                      bedtimeHour: double.infinity,
                      wakeHour: null,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      );
      expect(tester.takeException(), isNull);
    });

    testWidgets('AuthScreen renders on 320x568 at 1.5x text scale without overflow', (tester) async {
      final mock = MockClient((_) async => http.Response('{"ok":true}', 200));
      final controller = AppController(
        repo: DailyOsRepository(apiClient: ApiClient(httpClient: mock, baseUrl: 'http://localhost:3001/api')),
        supabaseEnabled: true,
      );
      tester.view.physicalSize = const Size(320, 568);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(controller.dispose);

      await tester.pumpWidget(wrapCompact(AuthScreen(controller: controller)));
      await tester.pump();
      expect(tester.takeException(), isNull);
    });

    testWidgets('SettingsScreen renders on 320x568 at 1.5x text scale without overflow', (tester) async {
      final mock = MockClient((req) async {
        if (req.url.path.endsWith('/settings')) {
          return http.Response(
            jsonEncode({
              'settings': {
                'userId': 'u1',
                'dayResetHour': 99,
                'weightUnit': 'kg',
                'defaultRestSec': 90,
                'pomodoroMins': 25,
                'waterTargetMl': 2500,
                'theme': 'dark',
                'preferTelemetryOverManual': true,
              },
            }),
            200,
          );
        }
        return http.Response('{"ok":true}', 200);
      });
      final controller = AppController(
        repo: DailyOsRepository(apiClient: ApiClient(httpClient: mock, baseUrl: 'http://localhost:3001/api')),
      );
      tester.view.physicalSize = const Size(320, 568);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(controller.dispose);

      await tester.pumpWidget(wrapCompact(SettingsScreen(controller: controller)));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });
  });
}
