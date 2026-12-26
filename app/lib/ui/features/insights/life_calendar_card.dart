import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../data/models/daily_os_models.dart';
import '../../../data/repositories/daily_os_repository.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

class LifeCalendarCard extends StatefulWidget {
  const LifeCalendarCard({
    super.key,
    required this.controller,
    required this.onSelectDate,
  });

  final AppController controller;
  final ValueChanged<String> onSelectDate;

  @override
  State<LifeCalendarCard> createState() => _LifeCalendarCardState();
}

class _LifeCalendarCardState extends State<LifeCalendarCard> {
  late String _month;
  CalendarPayload? _data;
  bool _loading = true;
  int _loadedRev = -1;

  static const _weekdays = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  static const _monthNames = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  @override
  void initState() {
    super.initState();
    _month = DailyOsDate.monthKey(widget.controller.currentDate);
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
      final res = await widget.controller.repo.getCalendar(month: _month);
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

  String _shiftMonth(String monthKey, int delta) {
    final parts = monthKey.split('-');
    final y = int.parse(parts[0]);
    final m = int.parse(parts[1]);
    final dt = DateTime.utc(y, m + delta, 1);
    return '${dt.year.toString().padLeft(4, '0')}-${dt.month.toString().padLeft(2, '0')}';
  }

  String _formatMonthTitle(String monthKey) {
    final parts = monthKey.split('-');
    final y = int.parse(parts[0]);
    final m = int.parse(parts[1]);
    return '${_monthNames[(m - 1).clamp(0, 11)]} $y';
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final data = _data;
    final maxMonth = data != null
        ? DailyOsDate.monthKey(data.today)
        : DailyOsDate.monthKey(widget.controller.currentDate);
    final canNext = _month.compareTo(maxMonth) < 0;
    final blue = p.isDark ? HydrationRingGauge.waterBlue : HydrationRingGauge.waterBlueLightMode;

    final firstDate = (data != null && data.days.isNotEmpty) ? data.days.first.date : '$_month-01';
    final leadingBlanks = (DateTime.parse('${firstDate}T00:00:00Z').weekday - 1).clamp(0, 6);

    return ObsidianCard(
      variant: ObsidianSurfaceVariant.raised,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              CarvedWell(
                padding: const EdgeInsets.all(6),
                onTap: () {
                  HapticFeedback.selectionClick();
                  setState(() => _month = _shiftMonth(_month, -1));
                  unawaited(_load());
                },
                child: Icon(Icons.chevron_left_rounded, size: 17, color: p.inkMuted),
              ),
              const SizedBox(width: 6),
              Opacity(
                opacity: canNext ? 1.0 : 0.3,
                child: CarvedWell(
                  padding: const EdgeInsets.all(6),
                  onTap: canNext
                      ? () {
                          HapticFeedback.selectionClick();
                          setState(() => _month = _shiftMonth(_month, 1));
                          unawaited(_load());
                        }
                      : null,
                  child: Icon(Icons.chevron_right_rounded, size: 17, color: p.inkMuted),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const SectionMonoLabel('Life Ledger · Tap day for stats'),
                    const SizedBox(height: 1),
                    Text(_formatMonthTitle(_month), style: OsTheme.display(context, size: 16)),
                  ],
                ),
              ),
              if (_month != maxMonth)
                CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                  onTap: () {
                    setState(() => _month = maxMonth);
                    unawaited(_load());
                  },
                  child: Text('Now', style: OsTheme.mono(context, size: 10.5, color: p.inkSecondary)),
                ),
            ],
          ),

          if (data != null) ...[
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                  borderColor: p.borderStrong,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.local_fire_department_rounded, size: 12, color: p.signal),
                      const SizedBox(width: 4),
                      Text(
                        '${data.summary.activeStreak}d · ${data.summary.momentum14dPct}% 14d',
                        style: OsTheme.mono(context, size: 10.5, color: p.ink),
                      ),
                    ],
                  ),
                ),
                CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                  child: Text(
                    '${data.summary.monthAvgScore}% avg',
                    style: OsTheme.mono(context, size: 10.5, color: p.inkSecondary),
                  ),
                ),
                CarvedWell(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                  child: Text(
                    '${data.summary.fullSweepCount} sweeps',
                    style: OsTheme.mono(context, size: 10.5, color: p.inkMuted),
                  ),
                ),
              ],
            ),
          ],

          const SizedBox(height: 12),

          // Weekday Header
          Row(
            children: _weekdays
                .map(
                  (w) => Expanded(
                    child: Center(
                      child: Text(w, style: OsTheme.mono(context, size: 10, color: p.inkDim)),
                    ),
                  ),
                )
                .toList(),
          ),
          const SizedBox(height: 6),

          if (_loading && data == null)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 36),
              child: Center(child: CircularProgressIndicator(strokeWidth: 1.8)),
            )
          else if (data != null)
            GridView.builder(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 7,
                crossAxisSpacing: 4,
                mainAxisSpacing: 4,
                childAspectRatio: 0.72,
              ),
              itemCount: leadingBlanks + data.days.length,
              itemBuilder: (context, idx) {
                if (idx < leadingBlanks) return const SizedBox.shrink();
                final cell = data.days[idx - leadingBlanks];
                return _buildDayCell(context, cell, p, blue);
              },
            ),

          const SizedBox(height: 10),
          Divider(color: p.borderSubtle, height: 1),
          const SizedBox(height: 8),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  _legendDot(p.signal, 'Shutdown', context, p),
                  const SizedBox(width: 10),
                  _legendDot(blue, 'Water', context, p),
                  const SizedBox(width: 10),
                  _legendDot(p.inkSecondary, 'Gym', context, p, diamond: true),
                ],
              ),
              Text('1d Grace', style: OsTheme.mono(context, size: 9.5, color: p.inkDim)),
            ],
          ),
        ],
      ),
    );
  }

  Widget _legendDot(
    Color color,
    String label,
    BuildContext context,
    OsPalette p, {
    bool diamond = false,
  }) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Transform.rotate(
          angle: diamond ? math.pi / 4 : 0,
          child: Container(
            width: 5,
            height: 5,
            decoration: BoxDecoration(
              color: color,
              borderRadius: BorderRadius.circular(diamond ? 1 : 99),
            ),
          ),
        ),
        const SizedBox(width: 4),
        Text(label, style: OsTheme.mono(context, size: 9.5, color: p.inkDim)),
      ],
    );
  }

  Widget _buildDayCell(BuildContext context, CalendarDayCell cell, OsPalette p, Color blue) {
    final dayNum = int.tryParse(cell.date.substring(8, 10)) ?? 0;
    final arcColor = cell.tier == 'full_sweep'
        ? p.ink
        : cell.tier == 'strong'
            ? p.signal
            : cell.tier == 'showed_up'
                ? p.inkMuted
                : p.border;

    return Opacity(
      opacity: cell.isFuture ? 0.25 : 1.0,
      child: GestureDetector(
        onTap: cell.isFuture
            ? null
            : () {
                HapticFeedback.selectionClick();
                widget.onSelectDate(cell.date);
              },
        child: Container(
          decoration: BoxDecoration(
            color: cell.isToday ? p.insetActive : p.wellBg,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(
              color: cell.isToday
                  ? p.borderStrong
                  : cell.tier == 'full_sweep'
                      ? p.signal.withValues(alpha: 0.25)
                      : p.border,
            ),
          ),
          child: Stack(
            children: [
              Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Center(
                    child: SizedBox(
                      width: 28,
                      height: 28,
                      child: Stack(
                        alignment: Alignment.center,
                        children: [
                          CustomPaint(
                            size: const Size.square(28),
                            painter: _CalCellRingPainter(
                              progress: cell.isFuture ? 0 : (cell.score / 100.0).clamp(0.0, 1.0),
                              trackColor: p.border,
                              arcColor: arcColor,
                            ),
                          ),
                          Text(
                            '$dayNum',
                            style: OsTheme.mono(
                              context,
                              size: 10.5,
                              weight: cell.isToday ? FontWeight.w600 : FontWeight.w500,
                              color: cell.isToday
                                  ? p.ink
                                  : cell.tier != 'empty'
                                      ? p.inkSecondary
                                      : p.inkDim,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 3),
                  SizedBox(
                    height: 5,
                    child: cell.isFuture
                        ? null
                        : Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              if (cell.shutdownDone)
                                Container(
                                  width: 3.5,
                                  height: 3.5,
                                  margin: const EdgeInsets.symmetric(horizontal: 1.2),
                                  decoration: BoxDecoration(shape: BoxShape.circle, color: p.signal),
                                ),
                              if (cell.waterHit)
                                Container(
                                  width: 3.5,
                                  height: 3.5,
                                  margin: const EdgeInsets.symmetric(horizontal: 1.2),
                                  decoration: BoxDecoration(shape: BoxShape.circle, color: blue),
                                ),
                              if (cell.workoutCount > 0)
                                Transform.rotate(
                                  angle: math.pi / 4,
                                  child: Container(
                                    width: 4,
                                    height: 4,
                                    margin: const EdgeInsets.symmetric(horizontal: 1.2),
                                    decoration: BoxDecoration(
                                      borderRadius: BorderRadius.circular(1),
                                      color: cell.prCount > 0 ? p.ink : p.inkSecondary,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                  ),
                ],
              ),
              if (cell.isGraceEditable && !cell.shutdownDone)
                Positioned(
                  top: 3,
                  right: 3,
                  child: Container(
                    width: 4,
                    height: 4,
                    decoration: BoxDecoration(shape: BoxShape.circle, color: p.inkMuted),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _CalCellRingPainter extends CustomPainter {
  const _CalCellRingPainter({
    required this.progress,
    required this.trackColor,
    required this.arcColor,
  });

  final double progress;
  final Color trackColor;
  final Color arcColor;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final r = (size.width - 4) / 2;
    canvas.drawCircle(
      center,
      r,
      Paint()
        ..color = trackColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.0,
    );
    if (progress > 0) {
      canvas.drawArc(
        Rect.fromCircle(center: center, radius: r),
        -math.pi / 2,
        2 * math.pi * progress,
        false,
        Paint()
          ..color = arcColor
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.2
          ..strokeCap = StrokeCap.round,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _CalCellRingPainter old) =>
      old.progress != progress || old.arcColor != arcColor;
}
