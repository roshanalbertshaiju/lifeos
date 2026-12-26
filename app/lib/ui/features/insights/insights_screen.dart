import 'dart:async';
import 'package:flutter/material.dart';
import '../../../data/models/daily_os_models.dart';
import '../../../data/repositories/daily_os_repository.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import 'day_dossier_sheet.dart';
import 'life_calendar_card.dart';
import 'monochrome_charts.dart';
import '../weekly/weekly_reset_sheet.dart';

class InsightsScreen extends StatefulWidget {
  const InsightsScreen({super.key, required this.controller});

  final AppController controller;

  @override
  State<InsightsScreen> createState() => _InsightsScreenState();
}

class _InsightsScreenState extends State<InsightsScreen> {
  String _range = '30d';
  String _sleepMode = 'window'; // window | duration
  String? _exerciseId;
  InsightsPayload? _data;
  bool _loading = true;
  int _loadedRev = -1;

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_onControllerChange);
    unawaited(_load());
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onControllerChange);
    super.dispose();
  }

  void _onControllerChange() {
    if (widget.controller.revision != _loadedRev) {
      unawaited(_load(silent: true));
    }
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent) setState(() => _loading = true);
    try {
      final res = await widget.controller.repo.getInsights(_range, exerciseId: _exerciseId);
      if (!mounted) return;
      _loadedRev = widget.controller.revision;
      setState(() {
        _data = res;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);

    if (_loading && _data == null) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 1.8));
    }

    final data = _data;
    if (data == null) {
      return Center(child: PrimarySilverButton(label: 'Retry', compact: true, onPressed: _load));
    }

    final wr = data.weeklyReview;
    final phoneDays = data.phoneVsFocus.where((e) => e.phoneHours != null).toList();
    final avgPhone = phoneDays.isNotEmpty
        ? phoneDays.map((e) => e.phoneHours!).reduce((a, b) => a + b) / phoneDays.length
        : null;
    final avgFocus = data.phoneVsFocus.isNotEmpty
        ? data.phoneVsFocus.map((e) => e.deepWorkHours).reduce((a, b) => a + b) / data.phoneVsFocus.length
        : null;

    final validSleep = data.sleepSeries.where((s) => s.bedtimeHour != null && s.hours != null).toList();
    final avgBed = validSleep.isNotEmpty
        ? validSleep.map((s) => s.bedtimeHour!).reduce((a, b) => a + b) / validSleep.length
        : null;
    final avgWake = validSleep.isNotEmpty
        ? validSleep.map((s) => s.bedtimeHour! + s.hours!).reduce((a, b) => a + b) / validSleep.length
        : null;

    return RefreshIndicator(
      color: p.signal,
      backgroundColor: p.tileRaisedBottom,
      onRefresh: () => _load(silent: true),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 110),
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SectionMonoLabel('${data.fromDate} → ${data.toDate}'),
                  const SizedBox(height: 2),
                  Text('Insights', style: OsTheme.display(context, size: 20)),
                ],
              ),
              CarvedWell(
                padding: const EdgeInsets.all(3),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: const ['7d', '30d', '90d'].map((r) {
                    final active = _range == r;
                    return GestureDetector(
                      onTap: () {
                        setState(() => _range = r);
                        unawaited(_load(silent: true));
                      },
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                        decoration: BoxDecoration(
                          color: active ? p.chromeTop : Colors.transparent,
                          borderRadius: BorderRadius.circular(7),
                        ),
                        child: Text(
                          r.toUpperCase(),
                          style: OsTheme.mono(
                            context,
                            size: 11,
                            weight: active ? FontWeight.w600 : FontWeight.w400,
                            color: active ? p.chromeInk : p.inkMuted,
                          ),
                        ),
                      ),
                    );
                  }).toList(),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),

          // HERO: Interactive Monthly Life Ledger Calendar
          LifeCalendarCard(
            controller: widget.controller,
            onSelectDate: (date) => unawaited(
              showDayDossierSheet(context, controller: widget.controller, date: date),
            ),
          ),
          const SizedBox(height: 14),

          // 1. Dual-Mode Sleep Window & Consistency Card
          ObsidianCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const SectionMonoLabel('Sleep Window & Consistency'),
                        const SizedBox(height: 4),
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.baseline,
                          textBaseline: TextBaseline.alphabetic,
                          children: [
                            Text(
                              data.sleepAvgHours != null ? '${data.sleepAvgHours!.toStringAsFixed(1)}h' : '—',
                              style: OsTheme.mono(context, size: 22, weight: FontWeight.w600),
                            ),
                            const SizedBox(width: 6),
                            if (avgBed != null && avgWake != null)
                              Text(
                                '${formatWrappedClock(avgBed)} → ${formatWrappedClock(avgWake)}',
                                style: OsTheme.mono(context, size: 11, color: p.inkMuted),
                              ),
                          ],
                        ),
                      ],
                    ),
                    CarvedWell(
                      padding: const EdgeInsets.all(2),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: const [('window', 'Window'), ('duration', 'Duration')].map((m) {
                          final active = _sleepMode == m.$1;
                          return GestureDetector(
                            onTap: () => setState(() => _sleepMode = m.$1),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                              decoration: BoxDecoration(
                                color: active ? p.insetActive : Colors.transparent,
                                borderRadius: BorderRadius.circular(7),
                              ),
                              child: Text(
                                m.$2,
                                style: OsTheme.mono(context, size: 10.5, color: active ? p.ink : p.inkMuted),
                              ),
                            ),
                          );
                        }).toList(),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                CarvedWell(
                  padding: const EdgeInsets.all(10),
                  child: SizedBox(
                    height: 185,
                    child: _sleepMode == 'window'
                        ? SleepWindowChart(series: data.sleepSeries)
                        : SleepDurationSplineChart(series: data.sleepSeries),
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      _sleepMode == 'window' ? 'Top = bed · Bottom = wake' : 'Zoomed 4h–10h · 7.5h target',
                      style: OsTheme.mono(context, size: 10, color: p.inkDim),
                    ),
                    if (data.bedtimeDriftMins != null)
                      Text('±${data.bedtimeDriftMins}m drift', style: OsTheme.mono(context, size: 10.5, color: p.inkSecondary)),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),

          // 2. Automated Weekly Review Rollup (Raised)
          ObsidianCard(
            variant: ObsidianSurfaceVariant.raised,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Weekly Review', style: OsTheme.display(context, size: 15.5)),
                        Text('${wr.weekKey} · ${wr.fromDate} → ${wr.toDate}', style: OsTheme.mono(context, size: 10.5, color: p.inkDim)),
                      ],
                    ),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        PrimarySilverButton(
                          label: 'Seal Week',
                          compact: true,
                          onPressed: () => unawaited(
                            showWeeklyResetSheet(context, controller: widget.controller),
                          ),
                        ),
                        const SizedBox(width: 6),
                        CarvedWell(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                          borderColor: p.borderStrong,
                          child: Text('${wr.habitCompletionPct}% habits', style: OsTheme.mono(context, size: 11)),
                        ),
                      ],
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(child: _kpiTile(context, 'Deep Work', '${wr.deepWorkHours}h')),
                    const SizedBox(width: 8),
                    Expanded(child: _kpiTile(context, 'Workouts', '${wr.workoutsCompleted}${wr.prsHit > 0 ? ' · ${wr.prsHit} PR' : ''}')),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(child: _kpiTile(context, 'Tasks Done', '${wr.tasksCompleted}')),
                    const SizedBox(width: 8),
                    Expanded(child: _kpiTile(context, 'Rolled Over', '${wr.tasksRolledOver}')),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),

          // 3. Phone vs Deep Work
          ObsidianCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SectionMonoLabel('Phone vs. Deep Work (hrs)'),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 14,
                  children: [
                    Text(
                      '▪ Phone ${avgPhone != null ? '(${avgPhone.toStringAsFixed(1)}h avg)' : ''}',
                      style: OsTheme.mono(context, size: 11, color: p.inkMuted),
                    ),
                    Text(
                      '▪ Deep Work ${avgFocus != null ? '(${avgFocus.toStringAsFixed(1)}h avg)' : ''}',
                      style: OsTheme.mono(context, size: 11, color: p.ink),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                CarvedWell(
                  padding: const EdgeInsets.all(10),
                  child: SizedBox(height: 165, child: PhoneVsFocusChart(series: data.phoneVsFocus)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),

          // 4. Strength 1RM Progression
          ObsidianCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const SectionMonoLabel('Strength · Est. 1RM'),
                          const SizedBox(height: 4),
                          Text(
                            data.strengthSeries.isNotEmpty ? '${data.strengthSeries.last.est1RmKg} kg' : 'No sets',
                            style: OsTheme.mono(context, size: 18, weight: FontWeight.w600),
                          ),
                        ],
                      ),
                    ),
                    if (data.strengthExercises.isNotEmpty) ...[
                      const SizedBox(width: 8),
                      Flexible(
                        child: ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 170),
                          child: CarvedWell(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
                            child: DropdownButton<String>(
                              value: (() {
                                final preferred = _exerciseId ?? data.selectedExerciseId;
                                final validIds = data.strengthExercises.map((e) => e.id).toSet();
                                return (preferred != null && validIds.contains(preferred))
                                    ? preferred
                                    : data.strengthExercises.first.id;
                              })(),
                              isExpanded: true,
                              underline: const SizedBox.shrink(),
                              style: OsTheme.mono(context, size: 11),
                              dropdownColor: p.tileRaisedBottom,
                              items: data.strengthExercises
                                  .map((e) => DropdownMenuItem(
                                        value: e.id,
                                        child: Text('${e.name}${e.hasData ? ' ●' : ''}', overflow: TextOverflow.ellipsis),
                                      ))
                                  .toList(),
                              onChanged: (v) {
                                setState(() => _exerciseId = v);
                                unawaited(_load(silent: true));
                              },
                            ),
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 10),
                CarvedWell(
                  padding: const EdgeInsets.all(10),
                  child: SizedBox(
                    height: 155,
                    child: data.strengthSeries.isEmpty
                        ? Center(
                            child: Text(
                              'Log working sets to plot 1RM progression.',
                              style: TextStyle(fontSize: 12, color: p.inkDim),
                            ),
                          )
                        : MonochromeTrendChart(
                            primaryValues: data.strengthSeries.map((e) => e.est1RmKg).toList(),
                            highlightIndices: {
                              for (var i = 0; i < data.strengthSeries.length; i++)
                                if (data.strengthSeries[i].isPr) i,
                            },
                          ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),

          // 5. Bodyweight + 7D Rolling Avg
          ObsidianCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const SectionMonoLabel('Bodyweight · 7D Rolling Avg'),
                    Text(
                      () {
                        final last = data.bodyweightSeries.reversed.where((e) => e.rollingAvg != null).firstOrNull;
                        return last != null ? '${last.rollingAvg} kg' : '—';
                      }(),
                      style: OsTheme.mono(context, size: 14, weight: FontWeight.w600),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                CarvedWell(
                  padding: const EdgeInsets.all(10),
                  child: SizedBox(
                    height: 145,
                    child: MonochromeTrendChart(
                      primaryValues: data.bodyweightSeries.map((e) => e.rollingAvg).toList(),
                      secondaryValues: data.bodyweightSeries.map((e) => e.value).toList(),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),

          // 6. Monochrome Habit Consistency Heatmap
          ObsidianCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SectionMonoLabel('Habit Consistency Heatmap (${_range.toUpperCase()})'),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 5,
                  runSpacing: 5,
                  children: data.heatmap.map((cell) {
                    final opacity = switch (cell.level) {
                      0 => 0.0,
                      1 => 0.20,
                      2 => 0.42,
                      3 => 0.68,
                      _ => 0.94,
                    };
                    return Tooltip(
                      message: '${cell.date}: ${cell.completed}/${cell.total} (${cell.pct}%)',
                      child: GestureDetector(
                        onTap: () => unawaited(
                          showDayDossierSheet(context, controller: widget.controller, date: cell.date),
                        ),
                        child: Container(
                          width: 18,
                          height: 18,
                          decoration: BoxDecoration(
                            color: cell.level == 0 ? p.wellBg : p.signal.withValues(alpha: opacity),
                            borderRadius: BorderRadius.circular(4),
                            border: Border.all(color: p.border),
                          ),
                        ),
                      ),
                    );
                  }).toList(),
                ),
                if (data.habitBreakdown.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  Divider(color: p.borderSubtle, height: 1),
                  const SizedBox(height: 10),
                  for (final h in data.habitBreakdown)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: CarvedWell(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(h.name, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: p.inkSecondary)),
                            ),
                            Text(
                              '7d ${h.pct7d}% · 30d ${h.pct30d}%',
                              style: OsTheme.mono(context, size: 11, color: p.inkMuted),
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ],
            ),
          ),

          if (data.hydration != null) ...[
            const SizedBox(height: 14),
            ObsidianCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      SectionMonoLabel(
                        'Hydration · ${DailyOsDate.formatWater(data.hydration!.targetMl)} Goal',
                      ),
                      Text(
                        data.hydration!.avgMl != null
                            ? '${DailyOsDate.formatWater(data.hydration!.avgMl)} avg · ${data.hydration!.goalHitDays}d hit'
                            : '—',
                        style: OsTheme.mono(context, size: 11.5, color: p.inkSecondary),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  CarvedWell(
                    padding: const EdgeInsets.all(10),
                    child: SizedBox(
                      height: 125,
                      child: MonochromeTrendChart(
                        primaryValues: data.hydration!.series
                            .map((e) => e.waterMl != null ? e.waterMl! / 1000.0 : null)
                            .toList(),
                        highlightIndices: {
                          for (var i = 0; i < data.hydration!.series.length; i++)
                            if ((data.hydration!.series[i].waterMl ?? 0) >=
                                data.hydration!.targetMl)
                              i,
                        },
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _kpiTile(BuildContext context, String label, String value) {
    return CarvedWell(
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SectionMonoLabel(label),
          const SizedBox(height: 6),
          Text(value, style: OsTheme.mono(context, size: 18, weight: FontWeight.w600)),
        ],
      ),
    );
  }
}
