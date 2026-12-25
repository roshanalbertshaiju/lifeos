import 'package:daily_os_app/data/models/daily_os_models.dart';
import 'package:daily_os_app/data/repositories/daily_os_repository.dart';
import 'package:daily_os_app/ui/core/theme.dart';
import 'package:daily_os_app/ui/core/widgets.dart';
import 'package:daily_os_app/ui/features/insights/monochrome_charts.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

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
}
