import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Shadow Monarch pure monochrome design tokens (zero hue).
/// Mirrors the web 4-plane shadow elevation system in `website/src/styles/index.css`.
class OsPalette {
  const OsPalette({
    required this.brightness,
    required this.canvas,
    required this.sidebar,
    required this.wellBg,
    required this.tileTop,
    required this.tileBottom,
    required this.tileQuietTop,
    required this.tileQuietBottom,
    required this.tileRaisedTop,
    required this.tileRaisedBottom,
    required this.insetBg,
    required this.insetActive,
    required this.doneBg,
    required this.border,
    required this.borderSubtle,
    required this.borderStrong,
    required this.ink,
    required this.inkSecondary,
    required this.inkMuted,
    required this.inkDim,
    required this.signal,
    required this.signalSoft,
    required this.chromeTop,
    required this.chromeBottom,
    required this.chromeInk,
    required this.shadowColor,
    required this.rimHighlight,
  });

  final Brightness brightness;
  final Color canvas;
  final Color sidebar;
  final Color wellBg;
  final Color tileTop;
  final Color tileBottom;
  final Color tileQuietTop;
  final Color tileQuietBottom;
  final Color tileRaisedTop;
  final Color tileRaisedBottom;
  final Color insetBg;
  final Color insetActive;
  final Color doneBg;
  final Color border;
  final Color borderSubtle;
  final Color borderStrong;
  final Color ink;
  final Color inkSecondary;
  final Color inkMuted;
  final Color inkDim;
  final Color signal;
  final Color signalSoft;
  final Color chromeTop;
  final Color chromeBottom;
  final Color chromeInk;
  final Color shadowColor;
  final Color rimHighlight;

  bool get isDark => brightness == Brightness.dark;

  static const dark = OsPalette(
    brightness: Brightness.dark,
    canvas: Color(0xFF09090B),
    sidebar: Color(0xFF070709),
    wellBg: Color(0xFF050507),
    tileTop: Color(0xFF141418),
    tileBottom: Color(0xFF0E0E11),
    tileQuietTop: Color(0xFF0E0E11),
    tileQuietBottom: Color(0xFF0B0B0D),
    tileRaisedTop: Color(0xFF19191E),
    tileRaisedBottom: Color(0xFF121216),
    insetBg: Color(0xFF0C0C0F),
    insetActive: Color(0xFF18181E),
    doneBg: Color(0xFF070709),
    border: Color(0x0EFFFFFF),
    borderSubtle: Color(0x08FFFFFF),
    borderStrong: Color(0x22FFFFFF),
    ink: Color(0xFFF2F2F5),
    inkSecondary: Color(0xFFB4B4BE),
    inkMuted: Color(0xFF7C7C88),
    inkDim: Color(0xFF4E4E58),
    signal: Color(0xFFE8E8ED),
    signalSoft: Color(0x14FFFFFF),
    chromeTop: Color(0xFFF4F4F6),
    chromeBottom: Color(0xFFDCDCE2),
    chromeInk: Color(0xFF09090B),
    shadowColor: Color(0xEB000000),
    rimHighlight: Color(0x12FFFFFF),
  );

  static const light = OsPalette(
    brightness: Brightness.light,
    canvas: Color(0xFFECECEF),
    sidebar: Color(0xFFE6E6EA),
    wellBg: Color(0xFFE2E2E7),
    tileTop: Color(0xFFFFFFFF),
    tileBottom: Color(0xFFF7F7F9),
    tileQuietTop: Color(0xFFF6F6F8),
    tileQuietBottom: Color(0xFFF0F0F3),
    tileRaisedTop: Color(0xFFFFFFFF),
    tileRaisedBottom: Color(0xFFFAFAFC),
    insetBg: Color(0xFFF3F3F6),
    insetActive: Color(0xFFE4E4EA),
    doneBg: Color(0xFFEAEAEF),
    border: Color(0x140A0A0E),
    borderSubtle: Color(0x0C0A0A0E),
    borderStrong: Color(0x2E0A0A0E),
    ink: Color(0xFF111114),
    inkSecondary: Color(0xFF3E3E47),
    inkMuted: Color(0xFF686874),
    inkDim: Color(0xFF92929F),
    signal: Color(0xFF141418),
    signalSoft: Color(0x120A0A0E),
    chromeTop: Color(0xFF222228),
    chromeBottom: Color(0xFF111115),
    chromeInk: Color(0xFFFAFAFC),
    shadowColor: Color(0x220A0A10),
    rimHighlight: Color(0xF2FFFFFF),
  );

  static OsPalette of(BuildContext context) {
    return Theme.of(context).brightness == Brightness.dark ? dark : light;
  }
}

class OsTheme {
  static String? _interFontFamily;
  static String? _monoFontFamily;
  static ThemeData? _cachedDarkTheme;
  static ThemeData? _cachedLightTheme;

  static String? get _interFamily => _interFontFamily ??= GoogleFonts.inter().fontFamily;
  static String? get _monoFamily => _monoFontFamily ??= GoogleFonts.jetBrainsMono().fontFamily;

  static ThemeData get darkTheme => _cachedDarkTheme ??= build(OsPalette.dark);
  static ThemeData get lightTheme => _cachedLightTheme ??= build(OsPalette.light);

  static TextStyle mono(
    BuildContext context, {
    double size = 12,
    FontWeight weight = FontWeight.w500,
    Color? color,
    double? letterSpacing,
  }) {
    final p = OsPalette.of(context);
    return TextStyle(
      fontFamily: _monoFamily,
      fontSize: size,
      fontWeight: weight,
      color: color ?? p.ink,
      letterSpacing: letterSpacing,
      fontFeatures: const [FontFeature.tabularFigures()],
    );
  }

  static TextStyle display(
    BuildContext context, {
    double size = 16,
    FontWeight weight = FontWeight.w600,
    Color? color,
  }) {
    final p = OsPalette.of(context);
    return TextStyle(
      fontFamily: _interFamily,
      fontSize: size,
      fontWeight: weight,
      letterSpacing: -0.45,
      color: color ?? p.ink,
    );
  }

  static ThemeData build(OsPalette p) {
    final base = p.isDark ? ThemeData.dark(useMaterial3: true) : ThemeData.light(useMaterial3: true);
    final textTheme = base.textTheme.apply(
      fontFamily: _interFamily,
      bodyColor: p.ink,
      displayColor: p.ink,
    );

    return base.copyWith(
      brightness: p.brightness,
      scaffoldBackgroundColor: p.canvas,
      canvasColor: p.canvas,
      colorScheme: ColorScheme(
        brightness: p.brightness,
        primary: p.signal,
        onPrimary: p.chromeInk,
        secondary: p.inkSecondary,
        onSecondary: p.canvas,
        error: p.ink,
        onError: p.canvas,
        surface: p.tileBottom,
        onSurface: p.ink,
      ),
      textTheme: textTheme,
      dividerColor: p.borderSubtle,
      splashFactory: NoSplash.splashFactory,
      highlightColor: Colors.transparent,
      appBarTheme: AppBarTheme(
        backgroundColor: p.canvas,
        foregroundColor: p.ink,
        elevation: 0,
        scrolledUnderElevation: 0,
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: p.tileRaisedBottom,
        surfaceTintColor: Colors.transparent,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: p.tileRaisedBottom,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: BorderSide(color: p.borderStrong),
        ),
      ),
    );
  }
}
