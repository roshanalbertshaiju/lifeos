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
    final clamped = value.clamp(0.0, 1.0);
    return Container(
      height: height,
      decoration: BoxDecoration(
        color: p.wellBg,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: p.borderSubtle, width: 0.5),
      ),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final width = constraints.maxWidth * clamped;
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
              Text(
                loading ? 'Working...' : label,
                style: TextStyle(
                  fontSize: compact ? 12 : 13,
                  fontWeight: FontWeight.w600,
                  color: p.chromeInk,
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

/// Circular hydro-blue hydration ring with a liquid-filling water drop centerpiece.
class HydrationRingGauge extends StatelessWidget {
  const HydrationRingGauge({
    super.key,
    required this.progress,
    this.size = 56,
    this.onTap,
  });

  static const Color waterBlue = Color(0xFF38BDF8);
  static const Color waterBlueDeep = Color(0xFF0EA5E9);
  static const Color waterBlueLight = Color(0xFF7DD3FC);
  static const Color waterBlueLightMode = Color(0xFF0284C7);

  final double progress; // 0.0 .. 1.0
  final double size;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final clamped = progress.clamp(0.0, 1.0);
    final primaryBlue = p.isDark ? waterBlue : waterBlueLightMode;
    final deepBlue = p.isDark ? waterBlueDeep : const Color(0xFF0369A1);
    final outlineBlue = p.isDark
        ? (clamped > 0 ? waterBlueLight : waterBlue.withValues(alpha: 0.55))
        : (clamped > 0 ? waterBlueLightMode : waterBlueLightMode.withValues(alpha: 0.55));

    final gauge = TweenAnimationBuilder<double>(
      tween: Tween<double>(end: clamped),
      duration: const Duration(milliseconds: 380),
      curve: Curves.easeOutCubic,
      builder: (context, animated, _) {
        return Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: p.wellBg,
          ),
          child: CustomPaint(
            painter: _HydrationRingPainter(
              progress: animated,
              trackColor: primaryBlue.withValues(alpha: 0.16),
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
    required this.trackColor,
    required this.signalColor,
    required this.deepColor,
    required this.outlineColor,
    required this.isDark,
  });

  final double progress;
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
    final strokeW = w * 0.068;
    final radius = (math.min(w, h) / 2) - strokeW;

    // 1. Outer circular track
    final trackPaint = Paint()
      ..color = trackColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeW;
    canvas.drawCircle(center, radius, trackPaint);

    // 2. Clockwise hydro-blue progress arc
    if (progress > 0.001) {
      final rect = Rect.fromCircle(center: center, radius: radius);
      final sweep = 2 * math.pi * progress;

      if (isDark) {
        final glowPaint = Paint()
          ..color = signalColor.withValues(alpha: progress >= 1.0 ? 0.48 : 0.28)
          ..style = PaintingStyle.stroke
          ..strokeWidth = strokeW + 2.5
          ..strokeCap = StrokeCap.round
          ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 4.5);
        canvas.drawArc(rect, -math.pi / 2, sweep, false, glowPaint);
      }

      final arcPaint = Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [HydrationRingGauge.waterBlueLight, signalColor, deepColor],
        ).createShader(rect)
        ..style = PaintingStyle.stroke
        ..strokeWidth = strokeW
        ..strokeCap = StrokeCap.round;
      canvas.drawArc(rect, -math.pi / 2, sweep, false, arcPaint);
    }

    // 3. Water drop path centered inside ring
    final s = w / 64.0;
    final dropPath = Path()
      ..moveTo(32 * s, 17.5 * s)
      ..cubicTo(32 * s, 17.5 * s, 22.5 * s, 28.5 * s, 22.5 * s, 35.8 * s)
      ..cubicTo(22.5 * s, 41.2 * s, 26.75 * s, 45.5 * s, 32 * s, 45.5 * s)
      ..cubicTo(37.25 * s, 45.5 * s, 41.5 * s, 41.2 * s, 41.5 * s, 35.8 * s)
      ..cubicTo(41.5 * s, 28.5 * s, 32 * s, 17.5 * s, 32 * s, 17.5 * s)
      ..close();

    // Fill water drop from bottom proportional to progress
    if (progress > 0.001) {
      canvas.save();
      canvas.clipPath(dropPath);
      final liquidHeight = (28.0 * progress) * s;
      final liquidTop = (45.5 * s) - liquidHeight;
      final fillRect = Rect.fromLTWH(20 * s, liquidTop, 24 * s, liquidHeight + (2 * s));
      final fillPaint = Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [
            HydrationRingGauge.waterBlueLight.withValues(alpha: 0.95),
            signalColor.withValues(alpha: 0.9),
            deepColor,
          ],
        ).createShader(fillRect)
        ..style = PaintingStyle.fill;
      canvas.drawRect(fillRect, fillPaint);
      canvas.restore();
    }

    // Crisp hydro-blue drop outline
    final outlinePaint = Paint()
      ..color = outlineColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.65 * s
      ..strokeJoin = StrokeJoin.round;
    canvas.drawPath(dropPath, outlinePaint);

    // Specular glint on left belly of drop
    final glintPath = Path()
      ..moveTo(26.5 * s, 35.4 * s)
      ..cubicTo(26.5 * s, 38.2 * s, 28.0 * s, 40.3 * s, 30.0 * s, 41.2 * s);
    final glintPaint = Paint()
      ..color = Colors.white.withValues(alpha: progress > 0.3 ? 0.55 : 0.18)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.4 * s
      ..strokeCap = StrokeCap.round;
    canvas.drawPath(glintPath, glintPaint);
  }

  @override
  bool shouldRepaint(covariant _HydrationRingPainter oldDelegate) {
    return oldDelegate.progress != progress ||
        oldDelegate.trackColor != trackColor ||
        oldDelegate.signalColor != signalColor ||
        oldDelegate.deepColor != deepColor ||
        oldDelegate.outlineColor != outlineColor ||
        oldDelegate.isDark != isDark;
  }
}
