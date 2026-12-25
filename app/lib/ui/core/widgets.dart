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
    final (top, bottom, border, shadows) = switch (variant) {
      ObsidianSurfaceVariant.raised => (
          p.tileRaisedTop,
          p.tileRaisedBottom,
          p.isDark ? const Color(0x17FFFFFF) : const Color(0x1D0A0A0E),
          [
            BoxShadow(
              color: p.shadowColor.withValues(alpha: p.isDark ? 0.78 : 0.08),
              blurRadius: 10,
              offset: const Offset(0, 4),
            ),
            BoxShadow(
              color: p.shadowColor.withValues(alpha: p.isDark ? 0.94 : 0.14),
              blurRadius: 34,
              spreadRadius: -10,
              offset: const Offset(0, 18),
            ),
          ],
        ),
      ObsidianSurfaceVariant.quiet => (
          p.tileQuietTop,
          p.tileQuietBottom,
          p.borderSubtle,
          [
            BoxShadow(
              color: p.shadowColor.withValues(alpha: p.isDark ? 0.52 : 0.06),
              blurRadius: 18,
              spreadRadius: -8,
              offset: const Offset(0, 10),
            ),
          ],
        ),
      ObsidianSurfaceVariant.standard => (
          p.tileTop,
          p.tileBottom,
          p.border,
          [
            BoxShadow(
              color: p.shadowColor.withValues(alpha: p.isDark ? 0.68 : 0.06),
              blurRadius: 6,
              offset: const Offset(0, 2),
            ),
            BoxShadow(
              color: p.shadowColor.withValues(alpha: p.isDark ? 0.88 : 0.11),
              blurRadius: 28,
              spreadRadius: -10,
              offset: const Offset(0, 14),
            ),
          ],
        ),
    };

    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(radius),
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [top, bottom],
        ),
        border: Border.all(color: border),
        boxShadow: shadows,
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(radius - 0.5),
        child: Stack(
          children: [
            // Overhead subtle specular hairline
            Positioned(
              top: 0,
              left: 0,
              right: 0,
              child: Container(height: 1, color: p.rimHighlight),
            ),
            Padding(padding: padding, child: child),
          ],
        ),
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
    return Opacity(
      opacity: disabled ? 0.45 : 1,
      child: Material(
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
                  color: p.shadowColor.withValues(alpha: p.isDark ? 0.65 : 0.16),
                  blurRadius: 14,
                  spreadRadius: -4,
                  offset: const Offset(0, 6),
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
      ),
    );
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
