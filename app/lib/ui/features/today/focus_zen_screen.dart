import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

/// Full-screen distraction-free Obsidian Focus Sanctuary (Zen Mode).
Future<void> showFocusZenScreen(
  BuildContext context, {
  required AppController controller,
}) {
  return Navigator.of(context).push(
    PageRouteBuilder<void>(
      opaque: true,
      transitionDuration: const Duration(milliseconds: 220),
      reverseTransitionDuration: const Duration(milliseconds: 180),
      pageBuilder: (_, _, _) => FocusZenScreen(controller: controller),
      transitionsBuilder: (_, anim, _, child) => FadeTransition(opacity: anim, child: child),
    ),
  );
}

class FocusZenScreen extends StatelessWidget {
  const FocusZenScreen({super.key, required this.controller});

  final AppController controller;

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    return Scaffold(
      backgroundColor: p.isDark ? const Color(0xFF050507) : p.canvas,
      body: SafeArea(
        child: ListenableBuilder(
          listenable: controller.focusTimer,
          builder: (context, _) {
            final c = controller;
            final ft = c.focusTimer;
            final isPomo = ft.mode == 'pomodoro';
            final progress = isPomo
                ? ft.progress
                : ((ft.elapsedSec % 3600) / 3600.0).clamp(0.0, 1.0);
            final complete = isPomo && ft.active && ft.displaySec == 0;
            final hasLinkedTask = ft.taskId != null && ft.taskId!.isNotEmpty;

            return Padding(
              padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
              child: Column(
                children: [
                  // Top Bar
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Row(
                        children: [
                          Container(
                            width: 8,
                            height: 8,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: ft.running ? p.signal : p.inkDim,
                            ),
                          ),
                          const SizedBox(width: 8),
                          SectionMonoLabel(
                            'Focus Sanctuary · ${isPomo ? 'Pomo' : 'Watch'}',
                            color: p.inkMuted,
                          ),
                        ],
                      ),
                      Row(
                        children: [
                          CarvedWell(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                            onTap: () {
                              HapticFeedback.selectionClick();
                              c.toggleFocusMode();
                            },
                            child: Text(
                              isPomo ? 'Watch' : 'Pomo',
                              style: OsTheme.mono(context, size: 11, color: p.inkMuted),
                            ),
                          ),
                          const SizedBox(width: 8),
                          CarvedWell(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                            onTap: () => Navigator.of(context).pop(),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(Icons.close_fullscreen_rounded, size: 14, color: p.inkSecondary),
                                const SizedBox(width: 4),
                                Text('Exit', style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),

                  const Spacer(),

                  // Task Title
                  SectionMonoLabel(
                    complete
                        ? 'Block Complete'
                        : ft.running
                            ? 'In Flow'
                            : 'Paused',
                    color: p.inkDim,
                  ),
                  const SizedBox(height: 8),
                  Text(
                    ft.label,
                    textAlign: TextAlign.center,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: OsTheme.display(context, size: 22),
                  ),
                  const SizedBox(height: 36),

                  // Radial Precision Countdown Ring
                  SizedBox(
                    width: 248,
                    height: 248,
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        CustomPaint(
                          size: const Size.square(248),
                          painter: _ZenRingPainter(
                            progress: progress,
                            trackColor: p.border,
                            arcColor: p.signal,
                          ),
                        ),
                        Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              formatTimerClock(ft.displaySec),
                              style: OsTheme.mono(context, size: 46, weight: FontWeight.w600),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '${ft.elapsedSec ~/ 60}m elapsed',
                              style: OsTheme.mono(context, size: 12, color: p.inkDim),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),

                  const SizedBox(height: 40),

                  // Controls
                  Wrap(
                    spacing: 10,
                    runSpacing: 10,
                    alignment: WrapAlignment.center,
                    children: [
                      if (!complete)
                        PrimarySilverButton(
                          label: ft.running ? 'Pause' : 'Resume',
                          icon: ft.running ? Icons.pause_rounded : Icons.play_arrow_rounded,
                          onPressed: () {
                            HapticFeedback.selectionClick();
                            c.toggleFocusPause();
                          },
                        ),
                      if (hasLinkedTask)
                        GestureDetector(
                          onTap: ft.logging
                              ? null
                              : () async {
                                  HapticFeedback.heavyImpact();
                                  await c.logFocusSession(markTaskDone: true);
                                  if (context.mounted) Navigator.of(context).pop();
                                },
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
                            decoration: BoxDecoration(
                              color: complete ? p.chromeTop : p.insetActive,
                              borderRadius: BorderRadius.circular(11),
                              border: Border.all(color: p.borderStrong),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  Icons.check_rounded,
                                  size: 15,
                                  color: complete ? p.chromeInk : p.ink,
                                ),
                                const SizedBox(width: 6),
                                Text(
                                  ft.logging ? 'Saving...' : 'Log & Mark Done',
                                  style: TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.w600,
                                    color: complete ? p.chromeInk : p.ink,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      CarvedWell(
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
                        borderColor: p.borderStrong,
                        onTap: ft.logging
                            ? null
                            : () async {
                                HapticFeedback.mediumImpact();
                                await c.logFocusSession();
                                if (context.mounted) Navigator.of(context).pop();
                              },
                        child: Text(
                          'Log Session',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w500,
                            color: p.inkSecondary,
                          ),
                        ),
                      ),
                      CarvedWell(
                        padding: const EdgeInsets.all(11),
                        onTap: () {
                          HapticFeedback.selectionClick();
                          c.discardFocus();
                          Navigator.of(context).pop();
                        },
                        child: Icon(Icons.stop_rounded, size: 17, color: p.inkDim),
                      ),
                    ],
                  ),

                  const Spacer(),
                  Text(
                    'Stay in one lane until the ring closes.',
                    style: OsTheme.mono(context, size: 11, color: p.inkDim),
                  ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}

class _ZenRingPainter extends CustomPainter {
  const _ZenRingPainter({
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
    final radius = (size.width - 12) / 2;

    final trackPaint = Paint()
      ..color = trackColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = 4.2;
    canvas.drawCircle(center, radius, trackPaint);

    if (progress > 0) {
      final arcPaint = Paint()
        ..color = arcColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = 4.6
        ..strokeCap = StrokeCap.round;
      canvas.drawArc(
        Rect.fromCircle(center: center, radius: radius),
        -math.pi / 2,
        2 * math.pi * progress.clamp(0.0, 1.0),
        false,
        arcPaint,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _ZenRingPainter old) =>
      old.progress != progress || old.arcColor != arcColor || old.trackColor != trackColor;
}
