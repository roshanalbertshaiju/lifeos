import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../../../data/models/daily_os_models.dart';
import '../../core/theme.dart';

String formatWrappedClock(double wrappedHour) {
  if (!wrappedHour.isFinite) return '--:--';
  final normalized = ((wrappedHour % 24) + 24) % 24;
  var h = normalized.floor();
  var m = ((normalized - h) * 60).round();
  if (m == 60) {
    h = (h + 1) % 24;
    m = 0;
  }
  return '${h.toString().padLeft(2, '0')}:${m.toString().padLeft(2, '0')}';
}

double qualityToOpacity(int? quality) {
  if (quality == null) return 0.52;
  if (quality <= 1) return 0.28;
  if (quality == 2) return 0.44;
  if (quality == 3) return 0.62;
  if (quality == 4) return 0.80;
  return 0.96;
}

/// Floating Circadian Sleep Window Chart (Apple Health / Whoop / Oura style).
/// Top edge = bedtime, bottom edge = wake time, length = duration, opacity = quality.
class SleepWindowChart extends StatelessWidget {
  const SleepWindowChart({super.key, required this.series});

  final List<SleepPoint> series;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    return RepaintBoundary(
      child: CustomPaint(
        painter: _SleepWindowPainter(series: series, palette: p),
        size: Size.infinite,
      ),
    );
  }
}

class _SleepWindowPainter extends CustomPainter {
  _SleepWindowPainter({required this.series, required this.palette});

  final List<SleepPoint> series;
  final OsPalette palette;

  @override
  void paint(Canvas canvas, Size size) {
    if (series.isEmpty || size.isEmpty || size.width <= 0 || size.height <= 0) return;
    const leftPad = 38.0;
    const rightPad = 8.0;
    const topPad = 10.0;
    const bottomPad = 20.0;
    final plotW = (size.width - leftPad - rightPad).clamp(1.0, double.infinity);
    final plotH = (size.height - topPad - bottomPad).clamp(1.0, double.infinity);

    final windows = series.map((s) {
      if (s.bedtimeHour == null || s.hours == null || !s.bedtimeHour!.isFinite || !s.hours!.isFinite) {
        return null;
      }
      return (start: s.bedtimeHour!, end: s.bedtimeHour! + s.hours!, quality: s.quality);
    }).toList();

    final valid = windows.whereType<({double start, double end, int? quality})>().toList();
    var minY = 22.0;
    var maxY = 32.0;
    double? avgBed;
    double? avgWake;
    if (valid.isNotEmpty) {
      minY = (math.min(22.0, valid.map((v) => v.start).reduce(math.min)) - 0.5).floorToDouble();
      maxY = (math.max(32.0, valid.map((v) => v.end).reduce(math.max)) + 0.5).ceilToDouble();
      avgBed = valid.map((v) => v.start).reduce((a, b) => a + b) / valid.length;
      avgWake = valid.map((v) => v.end).reduce((a, b) => a + b) / valid.length;
    }

    double yFor(double hour) => topPad + ((hour - minY) / (maxY - minY)) * plotH;

    final gridPaint = Paint()
      ..color = palette.ink.withValues(alpha: 0.06)
      ..strokeWidth = 1;

    // Horizontal clock ticks every 2 hours
    final firstEven = minY.toInt().isEven ? minY.toInt() : minY.toInt() + 1;
    for (var hr = firstEven; hr <= maxY.toInt(); hr += 2) {
      final y = yFor(hr.toDouble());
      canvas.drawLine(Offset(leftPad, y), Offset(size.width - rightPad, y), gridPaint);
      _drawLabel(canvas, formatWrappedClock(hr.toDouble()), Offset(0, y - 6), palette.inkDim);
    }

    // Dashed avg bedtime / wake reference lines
    if (avgBed != null) _drawDashedH(canvas, leftPad, size.width - rightPad, yFor(avgBed), palette.ink.withValues(alpha: 0.22));
    if (avgWake != null) _drawDashedH(canvas, leftPad, size.width - rightPad, yFor(avgWake), palette.ink.withValues(alpha: 0.22));

    // Floating rounded capsules
    final step = plotW / series.length;
    final barW = (step * 0.58).clamp(3.0, 14.0);
    for (var i = 0; i < series.length; i++) {
      final w = windows[i];
      if (w == null) continue;
      final cx = leftPad + step * (i + 0.5);
      final top = yFor(w.start);
      final bottom = yFor(w.end);
      final rect = Rect.fromLTRB(cx - barW / 2, top, cx + barW / 2, math.max(bottom, top + 4));
      final paint = Paint()
        ..color = palette.signal.withValues(alpha: qualityToOpacity(w.quality));
      canvas.drawRRect(RRect.fromRectAndRadius(rect, const Radius.circular(4)), paint);
    }

    // Sparse date labels along bottom
    final labelStep = math.max(1, (series.length / 4).ceil());
    for (var i = 0; i < series.length; i += labelStep) {
      final cx = leftPad + step * (i + 0.5);
      final d = series[i].date;
      final label = d.length >= 5 ? d.substring(5) : d;
      _drawLabel(canvas, label, Offset(cx - 14, size.height - 14), palette.inkDim);
    }
  }

  @override
  bool shouldRepaint(covariant _SleepWindowPainter old) => old.series != series || old.palette != palette;
}

/// Zoomed 4h–10h Monochrome Area Spline Chart with 7.5h target line.
class SleepDurationSplineChart extends StatelessWidget {
  const SleepDurationSplineChart({super.key, required this.series});

  final List<SleepPoint> series;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    return RepaintBoundary(
      child: CustomPaint(
        painter: _SleepAreaPainter(series: series, palette: p),
        size: Size.infinite,
      ),
    );
  }
}

class _SleepAreaPainter extends CustomPainter {
  _SleepAreaPainter({required this.series, required this.palette});

  final List<SleepPoint> series;
  final OsPalette palette;

  @override
  void paint(Canvas canvas, Size size) {
    if (series.isEmpty) return;
    const leftPad = 30.0;
    const rightPad = 10.0;
    const topPad = 10.0;
    const bottomPad = 20.0;
    final plotW = (size.width - leftPad - rightPad).clamp(1.0, double.infinity);
    final plotH = (size.height - topPad - bottomPad).clamp(1.0, double.infinity);

    const minY = 4.0;
    const maxY = 10.0;
    double yFor(double v) => topPad + plotH - ((v.clamp(minY, maxY) - minY) / (maxY - minY)) * plotH;

    final gridPaint = Paint()..color = palette.ink.withValues(alpha: 0.06)..strokeWidth = 1;
    for (final hr in [4, 6, 8, 10]) {
      final y = yFor(hr.toDouble());
      canvas.drawLine(Offset(leftPad, y), Offset(size.width - rightPad, y), gridPaint);
      _drawLabel(canvas, '${hr}h', Offset(2, y - 6), palette.inkDim);
    }
    _drawDashedH(canvas, leftPad, size.width - rightPad, yFor(7.5), palette.ink.withValues(alpha: 0.24));

    final points = <Offset>[];
    final step = series.length > 1 ? plotW / (series.length - 1) : plotW;
    for (var i = 0; i < series.length; i++) {
      final h = series[i].hours;
      if (h == null || !h.isFinite) continue;
      points.add(Offset(leftPad + step * i, yFor(h)));
    }
    if (points.length < 2) return;

    final linePath = Path()..moveTo(points.first.dx, points.first.dy);
    for (var i = 0; i < points.length - 1; i++) {
      final p0 = points[i];
      final p1 = points[i + 1];
      final midX = (p0.dx + p1.dx) / 2;
      linePath.cubicTo(midX, p0.dy, midX, p1.dy, p1.dx, p1.dy);
    }

    final fillPath = Path.from(linePath)
      ..lineTo(points.last.dx, topPad + plotH)
      ..lineTo(points.first.dx, topPad + plotH)
      ..close();

    final fillPaint = Paint()
      ..shader = LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: [palette.signal.withValues(alpha: 0.22), palette.signal.withValues(alpha: 0.0)],
      ).createShader(Rect.fromLTWH(leftPad, topPad, plotW, plotH));
    canvas.drawPath(fillPath, fillPaint);

    final strokePaint = Paint()
      ..color = palette.signal
      ..strokeWidth = 2.0
      ..style = PaintingStyle.stroke;
    canvas.drawPath(linePath, strokePaint);

    final dotPaint = Paint()..color = palette.signal;
    for (final pt in points) {
      canvas.drawCircle(pt, 2.5, dotPaint);
    }
  }

  @override
  bool shouldRepaint(covariant _SleepAreaPainter old) => old.series != series || old.palette != palette;
}

/// Monochrome paired bars for Phone vs Deep Work.
class PhoneVsFocusChart extends StatelessWidget {
  const PhoneVsFocusChart({super.key, required this.series});

  final List<PhoneFocusPoint> series;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    return RepaintBoundary(
      child: CustomPaint(
        painter: _PhoneFocusPainter(series: series, palette: p),
        size: Size.infinite,
      ),
    );
  }
}

class _PhoneFocusPainter extends CustomPainter {
  _PhoneFocusPainter({required this.series, required this.palette});

  final List<PhoneFocusPoint> series;
  final OsPalette palette;

  @override
  void paint(Canvas canvas, Size size) {
    if (series.isEmpty) return;
    const leftPad = 26.0;
    const rightPad = 8.0;
    const topPad = 8.0;
    const bottomPad = 18.0;
    final plotW = (size.width - leftPad - rightPad).clamp(1.0, double.infinity);
    final plotH = (size.height - topPad - bottomPad).clamp(1.0, double.infinity);

    var maxVal = 2.0;
    for (final pt in series) {
      maxVal = math.max(maxVal, math.max(pt.phoneHours ?? 0, pt.deepWorkHours));
    }
    maxVal = (maxVal + 0.5).ceilToDouble();

    final gridPaint = Paint()..color = palette.ink.withValues(alpha: 0.06)..strokeWidth = 1;
    for (var i = 0; i <= 2; i++) {
      final v = maxVal * (i / 2);
      final y = topPad + plotH - (i / 2) * plotH;
      canvas.drawLine(Offset(leftPad, y), Offset(size.width - rightPad, y), gridPaint);
      _drawLabel(canvas, '${v.toStringAsFixed(0)}h', Offset(0, y - 6), palette.inkDim);
    }

    final step = plotW / series.length;
    final bw = (step * 0.34).clamp(2.0, 9.0);
    final phonePaint = Paint()..color = palette.inkDim.withValues(alpha: 0.75);
    final focusPaint = Paint()..color = palette.signal;

    for (var i = 0; i < series.length; i++) {
      final cx = leftPad + step * (i + 0.5);
      final pH = ((series[i].phoneHours ?? 0) / maxVal) * plotH;
      final fH = (series[i].deepWorkHours / maxVal) * plotH;
      if (pH > 0) {
        canvas.drawRRect(
          RRect.fromRectAndCorners(
            Rect.fromLTWH(cx - bw - 1, topPad + plotH - pH, bw, pH),
            topLeft: const Radius.circular(2.5),
            topRight: const Radius.circular(2.5),
          ),
          phonePaint,
        );
      }
      if (fH > 0) {
        canvas.drawRRect(
          RRect.fromRectAndCorners(
            Rect.fromLTWH(cx + 1, topPad + plotH - fH, bw, fH),
            topLeft: const Radius.circular(2.5),
            topRight: const Radius.circular(2.5),
          ),
          focusPaint,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _PhoneFocusPainter old) => old.series != series || old.palette != palette;
}

/// Monochrome single or dual line chart (Strength 1RM + Bodyweight 7D Rolling Avg).
class MonochromeTrendChart extends StatelessWidget {
  const MonochromeTrendChart({
    super.key,
    required this.primaryValues,
    this.secondaryValues,
    this.highlightIndices = const {},
    this.unit = 'kg',
  });

  final List<double?> primaryValues;
  final List<double?>? secondaryValues;
  final Set<int> highlightIndices;
  final String unit;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    return RepaintBoundary(
      child: CustomPaint(
        painter: _TrendPainter(
          primary: primaryValues,
          secondary: secondaryValues,
          highlights: highlightIndices,
          unit: unit,
          palette: p,
        ),
        size: Size.infinite,
      ),
    );
  }
}

class _TrendPainter extends CustomPainter {
  _TrendPainter({
    required this.primary,
    required this.secondary,
    required this.highlights,
    required this.unit,
    required this.palette,
  });

  final List<double?> primary;
  final List<double?>? secondary;
  final Set<int> highlights;
  final String unit;
  final OsPalette palette;

  @override
  void paint(Canvas canvas, Size size) {
    final all = <double>[
      ...primary.whereType<double>().where((v) => v.isFinite),
      if (secondary != null) ...secondary!.whereType<double>().where((v) => v.isFinite),
    ];
    if (all.isEmpty || size.isEmpty || size.width <= 0 || size.height <= 0) return;

    const leftPad = 36.0;
    const rightPad = 10.0;
    const topPad = 10.0;
    const bottomPad = 14.0;
    final plotW = (size.width - leftPad - rightPad).clamp(1.0, double.infinity);
    final plotH = (size.height - topPad - bottomPad).clamp(1.0, double.infinity);

    final minV = all.reduce(math.min) - 1;
    final maxV = all.reduce(math.max) + 1;
    final span = (maxV - minV).clamp(1.0, double.infinity);
    double yFor(double v) => topPad + plotH - ((v - minV) / span) * plotH;

    final gridPaint = Paint()..color = palette.ink.withValues(alpha: 0.06)..strokeWidth = 1;
    for (var i = 0; i <= 2; i++) {
      final v = minV + span * (i / 2);
      final y = yFor(v);
      canvas.drawLine(Offset(leftPad, y), Offset(size.width - rightPad, y), gridPaint);
      _drawLabel(canvas, v.toStringAsFixed(0), Offset(2, y - 6), palette.inkDim);
    }

    void drawSeries(List<double?> vals, Color color, double width, bool showDots) {
      final pts = <(int, Offset)>[];
      final step = vals.length > 1 ? plotW / (vals.length - 1) : plotW;
      for (var i = 0; i < vals.length; i++) {
        final v = vals[i];
        if (v == null) continue;
        pts.add((i, Offset(leftPad + step * i, yFor(v))));
      }
      if (pts.length >= 2) {
        final path = Path()..moveTo(pts.first.$2.dx, pts.first.$2.dy);
        for (var i = 1; i < pts.length; i++) {
          path.lineTo(pts[i].$2.dx, pts[i].$2.dy);
        }
        canvas.drawPath(
          path,
          Paint()
            ..color = color
            ..strokeWidth = width
            ..style = PaintingStyle.stroke,
        );
      }
      if (showDots) {
        for (final entry in pts) {
          final isPr = highlights.contains(entry.$1);
          canvas.drawCircle(
            entry.$2,
            isPr ? 4.5 : 2.5,
            Paint()..color = isPr ? palette.ink : palette.inkSecondary,
          );
        }
      }
    }

    if (secondary != null) {
      drawSeries(secondary!, palette.inkDim, 1.1, false);
    }
    drawSeries(primary, palette.signal, 2.2, true);
  }

  @override
  bool shouldRepaint(covariant _TrendPainter old) =>
      old.primary != primary ||
      old.secondary != secondary ||
      old.highlights != highlights ||
      old.unit != unit ||
      old.palette != palette;
}

void _drawDashedH(Canvas canvas, double x1, double x2, double y, Color color) {
  if (!x1.isFinite || !x2.isFinite || !y.isFinite || x2 <= x1) return;
  final paint = Paint()..color = color..strokeWidth = 1;
  var x = x1;
  while (x < x2) {
    canvas.drawLine(Offset(x, y), Offset(math.min(x + 4, x2), y), paint);
    x += 8;
  }
}

void _drawLabel(Canvas canvas, String text, Offset offset, Color color) {
  final tp = TextPainter(
    text: TextSpan(
      text: text,
      style: TextStyle(fontSize: 9.5, color: color, fontFamily: 'monospace'),
    ),
    textDirection: TextDirection.ltr,
  )..layout();
  tp.paint(canvas, offset);
}
