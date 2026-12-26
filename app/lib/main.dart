import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'data/repositories/daily_os_repository.dart';
import 'data/services/api_client.dart';
import 'data/services/supabase_config.dart';
import 'ui/core/app_controller.dart';
import 'ui/core/theme.dart';
import 'ui/features/auth/auth_screen.dart';
import 'ui/features/shell/daily_os_shell.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.light,
      systemNavigationBarColor: Color(0xFF070709),
      systemNavigationBarIconBrightness: Brightness.light,
    ),
  );

  var supabaseReady = false;
  if (SupabaseConfig.isConfigured) {
    await Supabase.initialize(
      url: SupabaseConfig.supabaseUrl,
      publishableKey: SupabaseConfig.supabasePublishableKey,
    );
    supabaseReady = true;
  }

  final apiClient = ApiClient(
    tokenProvider: () async {
      if (!supabaseReady) return null;
      return Supabase.instance.client.auth.currentSession?.accessToken;
    },
  );

  final controller = AppController(
    repo: DailyOsRepository(apiClient: apiClient),
    supabaseEnabled: supabaseReady,
  );
  unawaited(controller.init());
  runApp(DailyOsApp(controller: controller));
}

class DailyOsApp extends StatelessWidget {
  const DailyOsApp({super.key, required this.controller});

  final AppController controller;

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<({bool initialized, ThemeMode themeMode, bool requiresSignIn})>(
      valueListenable: controller.appShellState,
      builder: (context, shell, _) {
        final isDark = shell.themeMode == ThemeMode.dark;
        final overlayStyle = SystemUiOverlayStyle(
          statusBarColor: Colors.transparent,
          statusBarIconBrightness: isDark ? Brightness.light : Brightness.dark,
          statusBarBrightness: isDark ? Brightness.dark : Brightness.light,
          systemNavigationBarColor: isDark ? const Color(0xFF070709) : const Color(0xFFE6E6EA),
          systemNavigationBarIconBrightness: isDark ? Brightness.light : Brightness.dark,
          systemNavigationBarDividerColor: Colors.transparent,
        );
        return AnnotatedRegion<SystemUiOverlayStyle>(
          value: overlayStyle,
          child: MaterialApp(
            title: 'Daily OS',
            debugShowCheckedModeBanner: false,
            themeMode: shell.themeMode,
            theme: OsTheme.lightTheme,
            darkTheme: OsTheme.darkTheme,
            home: !shell.initialized
                ? const Scaffold(
                    body: Center(child: CircularProgressIndicator(strokeWidth: 1.8)),
                  )
                : shell.requiresSignIn
                    ? AuthScreen(controller: controller)
                    : DailyOsShell(controller: controller),
          ),
        );
      },
    );
  }
}
