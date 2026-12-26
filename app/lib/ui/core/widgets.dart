import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'theme.dart';

enum ObsidianSurfaceVariant { standard, raised, quiet }

/// Plane 2 / 2B / 3 sculpted monochrome monolith card with dual-layer shadow depth.
class ObsidianCard extends StatelessWidget {
  const ObsidianCard({
    super.key,
    required this.child,
    this.variant = ObsidianSurfaceVariant.standard,
    this.padding = const EdgeInsets.all(16),
    this.radius = 16,
  });

  final Widget child;
  final ObsidianSurfaceVariant variant;
  final EdgeInsetsGeometry padding;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final (top, bottom, border, shadow) = switch (variant) {
      ObsidianSurfaceVariant.raised => (
          p.tileRaisedTop,
          p.tileRaisedBottom,
          p.isDark ? const Color(0x17FFFFFF) : const Color(0x1D0A0A0E),
          BoxShadow(
            color: p.shadowColor.withValues(alpha: p.isDark ? 0.72 : 0.12),
            blurRadius: 16,
            spreadRadius: -4,
            offset: const Offset(0, 8),
          ),
        ),
      ObsidianSurfaceVariant.quiet => (
          p.tileQuietTop,
          p.tileQuietBottom,
          p.borderSubtle,
          BoxShadow(
            color: p.shadowColor.withValues(alpha: p.isDark ? 0.44 : 0.06),
            blurRadius: 10,
            spreadRadius: -4,
            offset: const Offset(0, 5),
          ),
        ),
      ObsidianSurfaceVariant.standard => (
          p.tileTop,
          p.tileBottom,
          p.border,
          BoxShadow(
            color: p.shadowColor.withValues(alpha: p.isDark ? 0.62 : 0.09),
            blurRadius: 12,
            spreadRadius: -4,
            offset: const Offset(0, 6),
          ),
        ),
    };

    // Single lightweight shadow & inset specular hairline — avoids ClipRRect saveLayer per card
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(radius),
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [top, bottom],
        ),
        border: Border.all(color: border),
        boxShadow: [shadow],
      ),
      child: Stack(
        children: [
          Positioned(
            top: 0.5,
            left: radius * 0.55,
            right: radius * 0.55,
            child: IgnorePointer(
              child: ColoredBox(
                color: p.rimHighlight,
                child: const SizedBox(height: 1),
              ),
            ),
          ),
          Padding(padding: padding, child: child),
        ],
      ),
    );
  }
}

/// Plane 1 carved recessed well for inputs, tracks, pills, and secondary buttons.
class CarvedWell extends StatelessWidget {
  const CarvedWell({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
    this.radius = 10,
    this.borderColor,
    this.onTap,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final double radius;
  final Color? borderColor;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final box = Container(
      padding: padding,
      decoration: BoxDecoration(
        color: p.wellBg,
        borderRadius: BorderRadius.circular(radius),
        border: Border.all(color: borderColor ?? p.border),
        boxShadow: [
          BoxShadow(
            color: p.isDark ? const Color(0x0BFFFFFF) : const Color(0xD8FFFFFF),
            offset: const Offset(0, 1),
          ),
        ],
      ),
      child: child,
    );

    if (onTap == null) return box;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(radius),
        onTap: onTap,
        child: box,
      ),
    );
  }
}

/// Interactive row inside a monolith: elevated when pending, recessed when settled/done.
class ShadowRowCard extends StatelessWidget {
  const ShadowRowCard({
    super.key,
    required this.child,
    this.settled = false,
    this.highlighted = false,
    this.padding = const EdgeInsets.symmetric(horizontal: 13, vertical: 11),
    this.radius = 10,
    this.onTap,
  });

  final Widget child;
  final bool settled;
  final bool highlighted;
  final EdgeInsetsGeometry padding;
  final double radius;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final box = AnimatedContainer(
      duration: const Duration(milliseconds: 160),
      padding: padding,
      decoration: BoxDecoration(
        color: settled
            ? p.doneBg
            : highlighted
                ? p.insetActive
                : p.insetBg,
        borderRadius: BorderRadius.circular(radius),
        border: Border.all(
          color: highlighted
              ? p.borderStrong
              : settled
                  ? p.borderSubtle
                  : p.border,
        ),
        boxShadow: settled
            ? null
            : [
                BoxShadow(
                  color: p.shadowColor.withValues(alpha: p.isDark ? 0.56 : 0.06),
                  blurRadius: 10,
                  spreadRadius: -4,
                  offset: const Offset(0, 5),
                ),
              ],
      ),
      child: child,
    );

    if (onTap == null) return box;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(radius),
        onTap: onTap,
        child: box,
      ),
    );
  }
}

/// Recessed monochrome progress track + lunar-silver fill bar.
class MonochromeProgressBar extends StatelessWidget {
  const MonochromeProgressBar({
    super.key,
    required this.value,
    this.height = 5,
    this.dimmed = false,
  });

  final double value; // 0.0 .. 1.0
  final double height;
  final bool dimmed;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final clamped = value.isFinite ? value.clamp(0.0, 1.0) : 0.0;
    return Container(
      height: height,
      decoration: BoxDecoration(
        color: p.wellBg,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: p.borderSubtle, width: 0.5),
      ),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final width = constraints.hasBoundedWidth && constraints.maxWidth.isFinite
              ? constraints.maxWidth * clamped
              : 0.0;
          return Align(
            alignment: Alignment.centerLeft,
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 280),
              curve: Curves.easeOutCubic,
              width: width,
              height: height,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(999),
                gradient: LinearGradient(
                  colors: p.isDark
                      ? [
                          Color.fromRGBO(232, 232, 237, dimmed ? 0.35 : 0.72),
                          Color.fromRGBO(255, 255, 255, dimmed ? 0.45 : 1.0),
                        ]
                      : [const Color(0xFF3A3A44), const Color(0xFF111114)],
                ),
                boxShadow: p.isDark && !dimmed && clamped > 0
                    ? const [BoxShadow(color: Color(0x36FFFFFF), blurRadius: 8)]
                    : null,
              ),
            ),
          );
        },
      ),
    );
  }
}

/// Primary brushed-silver monochrome CTA button (reserved strictly for focal actions).
class PrimarySilverButton extends StatelessWidget {
  const PrimarySilverButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.compact = false,
    this.loading = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final bool compact;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final disabled = onPressed == null || loading;
    final btn = Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(10),
        onTap: disabled ? null : onPressed,
        child: Container(
          padding: compact
              ? const EdgeInsets.symmetric(horizontal: 12, vertical: 7)
              : const EdgeInsets.symmetric(horizontal: 15, vertical: 10),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(10),
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [p.chromeTop, p.chromeBottom],
            ),
            boxShadow: [
              BoxShadow(
                color: p.shadowColor.withValues(alpha: p.isDark ? 0.55 : 0.14),
                blurRadius: 10,
                spreadRadius: -3,
                offset: const Offset(0, 4),
              ),
            ],
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              if (icon != null) ...[
                Icon(icon, size: compact ? 14 : 15, color: p.chromeInk),
                const SizedBox(width: 6),
              ],
              Flexible(
                child: Text(
                  loading ? 'Working...' : label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: compact ? 12 : 13,
                    fontWeight: FontWeight.w600,
                    color: p.chromeInk,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    return disabled ? Opacity(opacity: 0.45, child: btn) : btn;
  }
}

/// Tactile recessed checkbox — never screams bright white when done.
class MonochromeCheckbox extends StatelessWidget {
  const MonochromeCheckbox({
    super.key,
    required this.checked,
    this.circular = false,
    this.size = 18,
  });

  final bool checked;
  final bool circular;
  final double size;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    return AnimatedContainer(
      duration: const Duration(milliseconds: 140),
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: checked ? p.insetActive : p.wellBg,
        borderRadius: BorderRadius.circular(circular ? 999 : 5),
        border: Border.all(
          color: p.borderStrong,
          width: checked ? 1 : 1.4,
        ),
      ),
      child: checked
          ? Icon(Icons.check_rounded, size: size * 0.68, color: p.ink)
          : null,
    );
  }
}

class SectionMonoLabel extends StatelessWidget {
  const SectionMonoLabel(this.text, {super.key, this.color});

  final String text;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    return Text(
      text.toUpperCase(),
      style: OsTheme.mono(
        context,
        size: 11,
        weight: FontWeight.w500,
        color: color ?? p.inkDim,
        letterSpacing: 1.0,
      ),
    );
  }
}

/// Artisanal hydro-blue vessel dial with radial calibration ticks, optional live preview arc,
/// and a liquid-filling curved-meniscus water drop centerpiece.
class HydrationRingGauge extends StatelessWidget {
  const HydrationRingGauge({
    super.key,
    required this.progress,
    this.previewProgress,
    this.size = 56,
    this.tickCount = 12,
    this.onTap,
  });

  static const Color waterBlue = Color(0xFF38BDF8);
  static const Color waterBlueDeep = Color(0xFF0284C7);
  static const Color waterBlueLight = Color(0xFFBAE6FD);
  static const Color waterBlueLightMode = Color(0xFF0284C7);

  final double progress; // 0.0 .. 1.0
  final double? previewProgress; // optional projected ratio while typing
  final double size;
  final int tickCount;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final clamped = progress.clamp(0.0, 1.0);
    final clampedPreview = (previewProgress ?? clamped).clamp(0.0, 1.0);
    final primaryBlue = p.isDark ? waterBlue : waterBlueLightMode;
    final deepBlue = p.isDark ? waterBlueDeep : const Color(0xFF0369A1);
    final outlineBlue = p.isDark
        ? (clampedPreview > 0 ? waterBlueLight : waterBlue.withValues(alpha: 0.5))
        : (clampedPreview > 0 ? waterBlueLightMode : waterBlueLightMode.withValues(alpha: 0.5));

    final gauge = TweenAnimationBuilder<double>(
      tween: Tween<double>(end: clampedPreview),
      duration: const Duration(milliseconds: 380),
      curve: Curves.easeOutCubic,
      builder: (context, animatedPreview, _) {
        return Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            gradient: RadialGradient(
              center: const Alignment(0, -0.45),
              radius: 0.85,
              colors: [
                primaryBlue.withValues(alpha: p.isDark ? 0.12 : 0.08),
                p.wellBg,
              ],
            ),
            boxShadow: [
              if (p.isDark)
                BoxShadow(
                  color: deepBlue.withValues(alpha: animatedPreview > 0 ? 0.22 : 0.0),
                  blurRadius: 16,
                  spreadRadius: -4,
                  offset: const Offset(0, 6),
                ),
            ],
          ),
          child: CustomPaint(
            painter: _HydrationRingPainter(
              progress: clamped,
              previewProgress: animatedPreview,
              tickCount: tickCount,
              trackColor: primaryBlue.withValues(alpha: 0.15),
              signalColor: primaryBlue,
              deepColor: deepBlue,
              outlineColor: outlineBlue,
              isDark: p.isDark,
            ),
          ),
        );
      },
    );

    if (onTap == null) return gauge;
    return GestureDetector(onTap: onTap, child: gauge);
  }
}

class _HydrationRingPainter extends CustomPainter {
  const _HydrationRingPainter({
    required this.progress,
    required this.previewProgress,
    required this.tickCount,
    required this.trackColor,
    required this.signalColor,
    required this.deepColor,
    required this.outlineColor,
    required this.isDark,
  });

  final double progress;
  final double previewProgress;
  final int tickCount;
  final Color trackColor;
  final Color signalColor;
  final Color deepColor;
  final Color outlineColor;
  final bool isDark;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final center = Offset(w / 2, h / 2);
    final s = w / 128.0;
    final strokeW = 6.0 * s;
    final radius = 48.0 * s;

    // 1. Precision radial bezel ticks
    final majorStep = tickCount >= 24 ? 6 : 3;
    for (var i = 0; i < tickCount; i++) {
      final angle = (i * (360.0 / tickCount) - 90.0) * math.pi / 180.0;
      final isMajor = i % majorStep == 0;
      final pos = i / tickCount;
      final isLit = pos < progress;
      final isPreviewLit = !isLit && pos < previewProgress;
      final r1 = (isMajor ? 55.5 : 57.5) * s;
      final r2 = 61.0 * s;
      final tickPaint = Paint()
        ..color = isLit
            ? HydrationRingGauge.waterBlueLight.withValues(alpha: 0.9)
            : isPreviewLit
                ? signalColor.withValues(alpha: 0.55)
                : signalColor.withValues(alpha: 0.18)
        ..strokeWidth = (isMajor ? 1.7 : 1.1) * s
        ..strokeCap = StrokeCap.round;
      canvas.drawLine(
        Offset(center.dx + math.cos(angle) * r1, center.dy + math.sin(angle) * r1),
        Offset(center.dx + math.cos(angle) * r2, center.dy + math.sin(angle) * r2),
        tickPaint,
      );
    }

    // 2. Outer circular track
    final trackPaint = Paint()
      ..color = trackColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeW;
    canvas.drawCircle(center, radius, trackPaint);

    final rect = Rect.fromCircle(center: center, radius: radius);

    // 3. Projected preview arc (when preview > current)
    if (previewProgress > progress + 0.004) {
      final previewPaint = Paint()
        ..color = HydrationRingGauge.waterBlueLight.withValues(alpha: 0.36)
        ..style = PaintingStyle.stroke
        ..strokeWidth = strokeW
        ..strokeCap = StrokeCap.round;
      canvas.drawArc(rect, -math.pi / 2, 2 * math.pi * previewProgress, false, previewPaint);
    }

    // 4. Clockwise hydro-blue progress arc
    final activeArc = previewProgress < progress ? previewProgress : progress;
    if (activeArc > 0.001) {
      final sweep = 2 * math.pi * activeArc;
      if (isDark) {
        final glowPaint = Paint()
          ..color = signalColor.withValues(alpha: activeArc >= 1.0 ? 0.52 : 0.32)
          ..style = PaintingStyle.stroke
          ..strokeWidth = strokeW + 3.0 * s
          ..strokeCap = StrokeCap.round
          ..maskFilter = MaskFilter.blur(BlurStyle.normal, 5.0 * s);
        canvas.drawArc(rect, -math.pi / 2, sweep, false, glowPaint);
      }

      final arcPaint = Paint()
        ..shader = LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [HydrationRingGauge.waterBlueLight, signalColor, deepColor],
        ).createShader(rect)
        ..style = PaintingStyle.stroke
        ..strokeWidth = strokeW
        ..strokeCap = StrokeCap.round;
      canvas.drawArc(rect, -math.pi / 2, sweep, false, arcPaint);
    }

    // 5. Water drop path centered inside ring
    final dropPath = Path()
      ..moveTo(64 * s, 33 * s)
      ..cubicTo(64 * s, 33 * s, 44 * s, 56 * s, 44 * s, 71.5 * s)
      ..cubicTo(44 * s, 82.8 * s, 52.95 * s, 92 * s, 64 * s, 92 * s)
      ..cubicTo(75.05 * s, 92 * s, 84 * s, 82.8 * s, 84 * s, 71.5 * s)
      ..cubicTo(84 * s, 56 * s, 64 * s, 33 * s, 64 * s, 33 * s)
      ..close();

    // Fill water drop from bottom with curved dual-wave meniscus
    if (previewProgress > 0.001) {
      canvas.save();
      canvas.clipPath(dropPath);
      final liquidTop = (92.0 - 59.0 * previewProgress) * s;
      final waveAmp = (previewProgress > 0.04 && previewProgress < 0.98 ? 3.2 : 0.0) * s;

      final backWave = Path()
        ..moveTo(40 * s, liquidTop + 1 * s)
        ..quadraticBezierTo(52 * s, liquidTop + waveAmp + 1 * s, 64 * s, liquidTop + 1 * s)
        ..quadraticBezierTo(76 * s, liquidTop - waveAmp + 1 * s, 88 * s, liquidTop + 1 * s)
        ..lineTo(88 * s, 96 * s)
        ..lineTo(40 * s, 96 * s)
        ..close();
      canvas.drawPath(
        backWave,
        Paint()..color = HydrationRingGauge.waterBlueLight.withValues(alpha: 0.30),
      );

      final frontWave = Path()
        ..moveTo(40 * s, liquidTop)
        ..quadraticBezierTo(52 * s, liquidTop - waveAmp, 64 * s, liquidTop)
        ..quadraticBezierTo(76 * s, liquidTop + waveAmp, 88 * s, liquidTop)
        ..lineTo(88 * s, 96 * s)
        ..lineTo(40 * s, 96 * s)
        ..close();
      final fillRect = Rect.fromLTWH(40 * s, liquidTop - waveAmp, 48 * s, 96 * s - liquidTop + waveAmp);
      final fillPaint = Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [
            HydrationRingGauge.waterBlueLight.withValues(alpha: 0.95),
            signalColor.withValues(alpha: 0.92),
            deepColor,
          ],
        ).createShader(fillRect)
        ..style = PaintingStyle.fill;
      canvas.drawPath(frontWave, fillPaint);
      canvas.restore();
    }

    // Crisp glass drop outline
    final outlinePaint = Paint()
      ..color = outlineColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.1 * s
      ..strokeJoin = StrokeJoin.round;
    canvas.drawPath(dropPath, outlinePaint);

    // Specular glint on left belly of drop
    final glintPath = Path()
      ..moveTo(52.5 * s, 70.5 * s)
      ..cubicTo(52.5 * s, 76.5 * s, 55.8 * s, 81.2 * s, 60.2 * s, 83.2 * s);
    final glintPaint = Paint()
      ..color = Colors.white.withValues(alpha: previewProgress > 0.25 ? 0.62 : 0.22)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.2 * s
      ..strokeCap = StrokeCap.round;
    canvas.drawPath(glintPath, glintPaint);

    canvas.drawCircle(
      Offset(54.2 * s, 64.5 * s),
      1.3 * s,
      Paint()..color = Colors.white.withValues(alpha: previewProgress > 0.45 ? 0.55 : 0.18),
    );
  }

  @override
  bool shouldRepaint(covariant _HydrationRingPainter oldDelegate) {
    return oldDelegate.progress != progress ||
        oldDelegate.previewProgress != previewProgress ||
        oldDelegate.tickCount != tickCount ||
        oldDelegate.trackColor != trackColor ||
        oldDelegate.signalColor != signalColor ||
        oldDelegate.deepColor != deepColor ||
        oldDelegate.outlineColor != outlineColor ||
        oldDelegate.isDark != isDark;
  }
}
