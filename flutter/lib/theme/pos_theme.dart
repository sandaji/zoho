import 'package:material_ui/material_ui.dart';
import 'package:google_fonts/google_fonts.dart';

final _colorScheme =
    ColorScheme.fromSeed(
      seedColor: const Color(0xFF3B82F6),
      brightness: Brightness.dark,
    ).copyWith(
      primary: const Color(0xFF3B82F6),
      onPrimary: Colors.white,
      primaryContainer: const Color(0xFF1E293B),
      onPrimaryContainer: const Color(0xFFDBEAFE),
      secondary: const Color(0xFF1E293B),
      onSecondary: const Color(0xFFF1F5F9),
      secondaryContainer: const Color(0xFF1E293B),
      onSecondaryContainer: const Color(0xFFF1F5F9),
      surface: const Color(0xFF172033),
      onSurface: const Color(0xFFF1F5F9),
      onSurfaceVariant: const Color(0xFF94A3B8),
      surfaceContainerLowest: const Color(0xFF0F172A),
      surfaceContainerLow: const Color(0xFF1E293B),
      outline: const Color(0xFF334155),
      outlineVariant: const Color(0xFF334155),
      error: const Color(0xFFF87171),
      onError: const Color(0xFF0F172A),
    );

final posTheme = ThemeData(
  useMaterial3: true,
  colorScheme: _colorScheme,
  scaffoldBackgroundColor: const Color(0xFF0F172A),
  // The web app uses Geist. Applying only the font family keeps the theme's
  // Material text sizes while matching that typeface.
  fontFamily: GoogleFonts.geist().fontFamily,
  inputDecorationTheme: InputDecorationTheme(
    filled: true,
    fillColor: const Color(0xFF0F172A),
    border: OutlineInputBorder(
      borderRadius: BorderRadius.circular(8),
      borderSide: BorderSide(color: _colorScheme.outlineVariant),
    ),
    enabledBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(8),
      borderSide: BorderSide(color: _colorScheme.outlineVariant),
    ),
    focusedBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(8),
      borderSide: BorderSide(color: _colorScheme.primary, width: 1.6),
    ),
    errorBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(8),
      borderSide: BorderSide(color: _colorScheme.error),
    ),
    focusedErrorBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(8),
      borderSide: BorderSide(color: _colorScheme.error, width: 1.6),
    ),
    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
  ),
  cardTheme: CardThemeData(
    elevation: 0,
    margin: EdgeInsets.zero,
    color: _colorScheme.surface,
    surfaceTintColor: Colors.transparent,
    shadowColor: Colors.black.withValues(alpha: 0.24),
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(12),
      side: BorderSide(
        color: _colorScheme.outlineVariant.withValues(alpha: 0.7),
      ),
    ),
  ),
  appBarTheme: AppBarTheme(
    centerTitle: false,
    elevation: 0,
    scrolledUnderElevation: 0,
    backgroundColor: const Color(0xFF111B2E),
    foregroundColor: _colorScheme.onSurface,
    surfaceTintColor: Colors.transparent,
    titleTextStyle: TextStyle(
      color: _colorScheme.onSurface,
      fontSize: 20,
      fontWeight: FontWeight.w700,
    ),
  ),
  filledButtonTheme: FilledButtonThemeData(
    style: FilledButton.styleFrom(
      minimumSize: const Size(0, 48),
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      textStyle: const TextStyle(fontWeight: FontWeight.w600),
    ),
  ),
  outlinedButtonTheme: OutlinedButtonThemeData(
    style: OutlinedButton.styleFrom(
      minimumSize: const Size(0, 48),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      side: BorderSide(color: _colorScheme.outlineVariant),
      textStyle: const TextStyle(fontWeight: FontWeight.w600),
    ),
  ),
  chipTheme: const ChipThemeData(side: BorderSide.none),
  drawerTheme: const DrawerThemeData(
    backgroundColor: Color(0xFF0B1220),
    surfaceTintColor: Colors.transparent,
  ),
  dividerTheme: DividerThemeData(
    color: _colorScheme.outlineVariant.withValues(alpha: 0.7),
    thickness: 1,
    space: 1,
  ),
  snackBarTheme: SnackBarThemeData(
    behavior: SnackBarBehavior.floating,
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
  ),
);
