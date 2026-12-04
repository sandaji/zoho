import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

final posTheme = ThemeData(
  useMaterial3: true,
  colorScheme: ColorScheme.fromSeed(
    seedColor: const Color(0xFF1565C0), // deep blue
    brightness: Brightness.light,
  ),
  textTheme: GoogleFonts.interTextTheme(),
  inputDecorationTheme: const InputDecorationTheme(
    border: OutlineInputBorder(),
    contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 10),
  ),
  cardTheme: const CardThemeData(
    elevation: 1,
    margin: EdgeInsets.zero,
  ),
  appBarTheme: const AppBarTheme(
    centerTitle: false,
    elevation: 0,
    scrolledUnderElevation: 2,
  ),
  filledButtonTheme: FilledButtonThemeData(
    style: FilledButton.styleFrom(
      minimumSize: const Size.fromHeight(46),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
    ),
  ),
  chipTheme: const ChipThemeData(
    side: BorderSide.none,
  ),
);
