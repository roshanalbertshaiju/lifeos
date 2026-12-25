import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'data/repositories/daily_os_repository.dart';
import 'data/services/api_client.dart';
import 'ui/core/app_controller.dart';
import 'ui/core/theme.dart';
import 'ui/features/shell/daily_os_shell.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.light,
      systemNavigationBarColor: Color(0xFF070709),
      systemNavigationBarIconBrightness: Brightness.light,
    ),
  );
  final controller = AppController(
    repo: DailyOsRepository(apiClient: ApiClient()),
  );
  unawaited(controller.init());
  runApp(DailyOsApp(controller: controller));
}

class DailyOsApp extends StatelessWidget {
  const DailyOsApp({super.key, required this.controller});

  final AppController controller;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        return MaterialApp(
          title: 'Daily OS',
          debugShowCheckedModeBanner: false,
          themeMode: controller.themeMode,
          theme: OsTheme.build(OsPalette.light),
          darkTheme: OsTheme.build(OsPalette.dark),
          home: DailyOsShell(controller: controller),
        );
      },
    );
  }
}
