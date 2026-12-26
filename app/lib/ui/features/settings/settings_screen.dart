import 'dart:async';
import 'package:flutter/material.dart';
import '../../../data/models/daily_os_models.dart';
import '../../../data/services/api_client.dart';
import '../../../data/services/supabase_config.dart';
import '../../core/app_controller.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key, required this.controller});

  final AppController controller;

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final TextEditingController _urlCtrl;
  UserSettings? _settings;
  bool _savingUrl = false;
  String? _urlError;

  @override
  void initState() {
    super.initState();
    _urlCtrl = TextEditingController(text: widget.controller.repo.client.baseUrl);
    unawaited(_loadSettings());
    unawaited(widget.controller.refreshUsageAccess());
    unawaited(widget.controller.flushOutboxIfNeeded());
  }

  @override
  void dispose() {
    _urlCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadSettings() async {
    try {
      final s = await widget.controller.repo.getSettings();
      if (mounted) setState(() => _settings = s);
    } catch (_) {
      // Offline or unauthenticated
    }
  }

  Future<void> _saveApiUrl([String? override]) async {
    if (override != null) _urlCtrl.text = override;
    final validation = ApiClient.validateAndNormalizeBaseUrl(_urlCtrl.text);
    if (validation.error != null || validation.url == null) {
      setState(() => _urlError = validation.error ?? 'Invalid server URL.');
      return;
    }
    _urlCtrl.text = validation.url!;
    setState(() {
      _savingUrl = true;
      _urlError = null;
    });
    try {
      await widget.controller.setApiBaseUrl(validation.url!);
      await _loadSettings();
    } finally {
      if (mounted) setState(() => _savingUrl = false);
    }
  }

  Future<void> _updateRemote(Map<String, dynamic> patch) async {
    final prev = _settings;
    if (prev != null) {
      setState(() {
        _settings = prev.copyWith(
          weightUnit: patch['weightUnit'] as String?,
          dayResetHour: patch['dayResetHour'] as int?,
          pomodoroMins: patch['pomodoroMins'] as int?,
          waterTargetMl: patch['waterTargetMl'] as int?,
          theme: patch['theme'] as String?,
          preferTelemetryOverManual: patch['preferTelemetryOverManual'] as bool?,
        );
      });
    }
    try {
      final updated = await widget.controller.repo.updateSettings(patch);
      widget.controller.bumpRevision();
      if (mounted) setState(() => _settings = updated);
    } catch (_) {
      if (mounted && prev != null) setState(() => _settings = prev);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = OsPalette.of(context);
    final c = widget.controller;

    return Scaffold(
      appBar: AppBar(
        title: Text('Settings', style: OsTheme.display(context, size: 18)),
        backgroundColor: p.canvas,
      ),
      body: ListenableBuilder(
        listenable: c,
        builder: (context, _) {
          final bottomPad = MediaQuery.paddingOf(context).bottom;
          return ListView(
            padding: EdgeInsets.fromLTRB(16, 12, 16, 48 + bottomPad),
            children: [
              // Account / Supabase Session Card
              if (c.isAuthenticated) ...[
                ObsidianCard(
                  variant: ObsidianSurfaceVariant.raised,
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const SectionMonoLabel('Signed In Account'),
                            const SizedBox(height: 4),
                            Text(
                              c.userEmail ?? 'Authenticated User',
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500, color: p.ink),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 10),
                      CarvedWell(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                        borderColor: p.borderStrong,
                        onTap: () async {
                          await c.signOut();
                          if (context.mounted) Navigator.of(context).pop();
                        },
                        child: Text('Sign Out', style: OsTheme.mono(context, size: 11.5, color: p.inkSecondary)),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
              ],

              // API Server Connection Card
              ObsidianCard(
                variant: ObsidianSurfaceVariant.raised,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Expanded(
                          child: SectionMonoLabel('API Server Connection'),
                        ),
                        const SizedBox(width: 8),
                        Flexible(
                          child: CarvedWell(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            borderColor: c.isConnected ? p.borderStrong : null,
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Container(
                                  width: 6,
                                  height: 6,
                                  decoration: BoxDecoration(
                                    shape: BoxShape.circle,
                                    color: c.isConnected ? p.signal : p.inkDim,
                                  ),
                                ),
                                const SizedBox(width: 6),
                                Flexible(
                                  child: Text(
                                    c.isConnected ? 'Online · ${c.healthDriver}' : 'Offline',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: OsTheme.mono(context, size: 10.5, color: p.inkSecondary),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    CarvedWell(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                      borderColor: _urlError != null ? p.borderStrong : null,
                      child: TextField(
                        controller: _urlCtrl,
                        style: OsTheme.mono(context, size: 12.5, color: p.ink),
                        decoration: const InputDecoration(border: InputBorder.none, isDense: true),
                        onChanged: (_) {
                          if (_urlError != null) setState(() => _urlError = null);
                        },
                      ),
                    ),
                    if (_urlError != null) ...[
                      const SizedBox(height: 6),
                      Text(_urlError!, style: OsTheme.mono(context, size: 11, color: p.inkSecondary)),
                    ],
                    if (c.pendingOutboxCount > 0) ...[
                      const SizedBox(height: 8),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            '${c.pendingOutboxCount} offline change${c.pendingOutboxCount == 1 ? '' : 's'} queued',
                            style: OsTheme.mono(context, size: 11, color: p.inkMuted),
                          ),
                          GestureDetector(
                            onTap: () => unawaited(c.flushOutboxIfNeeded()),
                            child: Text(
                              'Sync now →',
                              style: OsTheme.mono(context, size: 11, color: p.ink),
                            ),
                          ),
                        ],
                      ),
                    ],
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      alignment: WrapAlignment.spaceBetween,
                      children: [
                        CarvedWell(
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
                          onTap: () => _saveApiUrl(SupabaseConfig.productionApiBaseUrl),
                          child: Text('Vercel Prod', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                        ),
                        CarvedWell(
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
                          onTap: () => _saveApiUrl(ApiClient.localDevBaseUrl()),
                          child: Text('Local Dev', style: OsTheme.mono(context, size: 11, color: p.inkMuted)),
                        ),
                        PrimarySilverButton(
                          label: 'Save & Test',
                          compact: true,
                          loading: _savingUrl,
                          onPressed: () => _saveApiUrl(),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // Appearance & Preferences Card
              ObsidianCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('Appearance', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: p.ink)),
                              Text('Monochrome Obsidian or Architectural Stone.', style: TextStyle(fontSize: 12, color: p.inkMuted)),
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        CarvedWell(
                          padding: const EdgeInsets.all(2),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              for (final mode in const [(ThemeMode.dark, 'Dark'), (ThemeMode.light, 'Light')])
                                GestureDetector(
                                  onTap: () => unawaited(c.setThemeMode(mode.$1)),
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                                    decoration: BoxDecoration(
                                      color: c.themeMode == mode.$1 ? p.insetActive : Colors.transparent,
                                      borderRadius: BorderRadius.circular(7),
                                    ),
                                    child: Text(
                                      mode.$2,
                                      style: TextStyle(
                                        fontSize: 12,
                                        color: c.themeMode == mode.$1 ? p.ink : p.inkMuted,
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),

                    if (_settings != null) ...[
                      const SizedBox(height: 16),
                      Divider(color: p.borderSubtle, height: 1),
                      const SizedBox(height: 16),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('Weight Unit', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: p.ink)),
                                Text('Used for bodyweight & gym sets.', style: TextStyle(fontSize: 12, color: p.inkMuted)),
                              ],
                            ),
                          ),
                          const SizedBox(width: 8),
                          CarvedWell(
                            padding: const EdgeInsets.all(2),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: const ['kg', 'lb'].map((u) {
                                final active = _settings!.weightUnit == u;
                                return GestureDetector(
                                  onTap: () => unawaited(_updateRemote({'weightUnit': u})),
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
                                    decoration: BoxDecoration(
                                      color: active ? p.insetActive : Colors.transparent,
                                      borderRadius: BorderRadius.circular(7),
                                    ),
                                    child: Text(u, style: OsTheme.mono(context, size: 11.5, color: active ? p.ink : p.inkMuted)),
                                  ),
                                );
                              }).toList(),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 16),
                      Divider(color: p.borderSubtle, height: 1),
                      const SizedBox(height: 16),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        alignment: WrapAlignment.spaceBetween,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('Water Target', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: p.ink)),
                              Text('Daily hydration goal.', style: TextStyle(fontSize: 12, color: p.inkMuted)),
                            ],
                          ),
                          CarvedWell(
                            padding: const EdgeInsets.all(2),
                            child: Wrap(
                              spacing: 2,
                              runSpacing: 2,
                              children: const [2000, 2500, 3000, 3500].map((ml) {
                                final active = _settings!.waterTargetMl == ml;
                                final label = '${(ml / 1000).toStringAsFixed(1).replaceFirst('.0', '')}L';
                                return GestureDetector(
                                  onTap: () => unawaited(_updateRemote({'waterTargetMl': ml})),
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 5),
                                    decoration: BoxDecoration(
                                      color: active ? p.insetActive : Colors.transparent,
                                      borderRadius: BorderRadius.circular(7),
                                    ),
                                    child: Text(
                                      label,
                                      style: OsTheme.mono(
                                        context,
                                        size: 11,
                                        color: active ? p.ink : p.inkMuted,
                                      ),
                                    ),
                                  ),
                                );
                              }).toList(),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 16),
                      Divider(color: p.borderSubtle, height: 1),
                      const SizedBox(height: 16),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('Day Reset Hour', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: p.ink)),
                                Text('Logical midnight cutoff.', style: TextStyle(fontSize: 12, color: p.inkMuted)),
                              ],
                            ),
                          ),
                          const SizedBox(width: 8),
                          CarvedWell(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
                            child: DropdownButton<int>(
                              value: const [0, 1, 2, 3, 4, 5, 6].contains(_settings!.dayResetHour)
                                  ? _settings!.dayResetHour
                                  : 4,
                              underline: const SizedBox.shrink(),
                              dropdownColor: p.tileRaisedBottom,
                              style: OsTheme.mono(context, size: 12),
                              items: [0, 1, 2, 3, 4, 5, 6]
                                  .map((h) => DropdownMenuItem(value: h, child: Text(h == 0 ? '12:00 AM' : '$h:00 AM')))
                                  .toList(),
                              onChanged: (v) {
                                if (v != null) {
                                  unawaited(_updateRemote({'dayResetHour': v}));
                                  c.syncLogicalTodayIfStale(dayResetHour: v);
                                  if (c.shutdownReminderEnabled) {
                                    unawaited(c.setShutdownReminder(enabled: true, dayResetHour: v));
                                  }
                                }
                              },
                            ),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),

              // Android Native Signals & Evening Trigger Card
              if (c.signals.isAndroid) ...[
                const SizedBox(height: 14),
                ObsidianCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const SectionMonoLabel('Android Signals & Reminders'),
                      const SizedBox(height: 12),

                      // Single Quiet Evening Shutdown Reminder
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Evening Shutdown Nudge',
                                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: p.ink),
                                ),
                                Text(
                                  'Single quiet reminder if today isn\'t sealed yet.',
                                  style: TextStyle(fontSize: 12, color: p.inkMuted),
                                ),
                              ],
                            ),
                          ),
                          Switch.adaptive(
                            value: c.shutdownReminderEnabled,
                            activeTrackColor: p.signal,
                            onChanged: (v) => unawaited(
                              c.setShutdownReminder(
                                enabled: v,
                                dayResetHour: _settings?.dayResetHour ?? 4,
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (c.shutdownReminderEnabled) ...[
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text('Reminder time', style: TextStyle(fontSize: 12.5, color: p.inkMuted)),
                            CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              onTap: () async {
                                final picked = await showTimePicker(
                                  context: context,
                                  initialTime: TimeOfDay(
                                    hour: c.shutdownReminderHour,
                                    minute: c.shutdownReminderMinute,
                                  ),
                                );
                                if (picked != null) {
                                  await c.setShutdownReminder(
                                    enabled: true,
                                    hour: picked.hour,
                                    minute: picked.minute,
                                    dayResetHour: _settings?.dayResetHour ?? 4,
                                  );
                                }
                              },
                              child: Text(
                                '${c.shutdownReminderHour.toString().padLeft(2, '0')}:${c.shutdownReminderMinute.toString().padLeft(2, '0')}',
                                style: OsTheme.mono(context, size: 12, color: p.ink),
                              ),
                            ),
                          ],
                        ),
                      ],

                      const SizedBox(height: 14),
                      Divider(color: p.borderSubtle, height: 1),
                      const SizedBox(height: 14),

                      // Afternoon Focus Drift Guardrail (Opt-in)
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Afternoon Focus Drift Guardrail',
                                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: p.ink),
                                ),
                                Text(
                                  'At most 1 quiet nudge if phone use spikes before deep work.',
                                  style: TextStyle(fontSize: 12, color: p.inkMuted),
                                ),
                              ],
                            ),
                          ),
                          Switch.adaptive(
                            value: c.focusDriftEnabled,
                            activeTrackColor: p.signal,
                            onChanged: (v) => unawaited(
                              c.setFocusDriftReminder(
                                enabled: v,
                                dayResetHour: _settings?.dayResetHour ?? 4,
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (c.focusDriftEnabled) ...[
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text('Check time & limit', style: TextStyle(fontSize: 12.5, color: p.inkMuted)),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                CarvedWell(
                                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                                  onTap: () async {
                                    final picked = await showTimePicker(
                                      context: context,
                                      initialTime: TimeOfDay(
                                        hour: c.focusDriftHour,
                                        minute: c.focusDriftMinute,
                                      ),
                                    );
                                    if (picked != null) {
                                      await c.setFocusDriftReminder(
                                        enabled: true,
                                        hour: picked.hour,
                                        minute: picked.minute,
                                        dayResetHour: _settings?.dayResetHour ?? 4,
                                      );
                                    }
                                  },
                                  child: Text(
                                    '${c.focusDriftHour.toString().padLeft(2, '0')}:${c.focusDriftMinute.toString().padLeft(2, '0')}',
                                    style: OsTheme.mono(context, size: 11.5, color: p.ink),
                                  ),
                                ),
                                const SizedBox(width: 6),
                                CarvedWell(
                                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                                  onTap: () {
                                    const limits = [90, 120, 150, 180];
                                    final idx = limits.indexOf(c.focusDriftLimitMins);
                                    final next = limits[(idx + 1) % limits.length];
                                    unawaited(
                                      c.setFocusDriftReminder(
                                        enabled: true,
                                        limitMins: next,
                                        dayResetHour: _settings?.dayResetHour ?? 4,
                                      ),
                                    );
                                  },
                                  child: Text(
                                    '≥ ${c.focusDriftLimitMins ~/ 60}h${c.focusDriftLimitMins % 60 > 0 ? ' ${c.focusDriftLimitMins % 60}m' : ''}',
                                    style: OsTheme.mono(context, size: 11.5, color: p.inkSecondary),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ],

                      const SizedBox(height: 14),
                      Divider(color: p.borderSubtle, height: 1),
                      const SizedBox(height: 14),

                      // Bedtime Wind-down Cue
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Bedtime Wind-down Cue',
                                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: p.ink),
                                ),
                                Text(
                                  'Gentle cue before bedtime with Start Sleep Watch action.',
                                  style: TextStyle(fontSize: 12, color: p.inkMuted),
                                ),
                              ],
                            ),
                          ),
                          Switch.adaptive(
                            value: c.bedtimeCueEnabled,
                            activeTrackColor: p.signal,
                            onChanged: (v) => unawaited(
                              c.setBedtimeCue(
                                enabled: v,
                                dayResetHour: _settings?.dayResetHour ?? 4,
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (c.bedtimeCueEnabled) ...[
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text('Target bedtime & lead', style: TextStyle(fontSize: 12.5, color: p.inkMuted)),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                CarvedWell(
                                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                                  onTap: () async {
                                    final picked = await showTimePicker(
                                      context: context,
                                      initialTime: TimeOfDay(
                                        hour: c.bedtimeCueHour,
                                        minute: c.bedtimeCueMinute,
                                      ),
                                    );
                                    if (picked != null) {
                                      await c.setBedtimeCue(
                                        enabled: true,
                                        bedtimeHour: picked.hour,
                                        bedtimeMinute: picked.minute,
                                        dayResetHour: _settings?.dayResetHour ?? 4,
                                      );
                                    }
                                  },
                                  child: Text(
                                    '${c.bedtimeCueHour.toString().padLeft(2, '0')}:${c.bedtimeCueMinute.toString().padLeft(2, '0')}',
                                    style: OsTheme.mono(context, size: 11.5, color: p.ink),
                                  ),
                                ),
                                const SizedBox(width: 6),
                                CarvedWell(
                                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                                  onTap: () {
                                    const leads = [15, 30, 45, 60];
                                    final idx = leads.indexOf(c.bedtimeCueLeadMins);
                                    final next = leads[(idx + 1) % leads.length];
                                    unawaited(
                                      c.setBedtimeCue(
                                        enabled: true,
                                        leadMins: next,
                                        dayResetHour: _settings?.dayResetHour ?? 4,
                                      ),
                                    );
                                  },
                                  child: Text(
                                    '-${c.bedtimeCueLeadMins}m',
                                    style: OsTheme.mono(context, size: 11.5, color: p.inkSecondary),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ],

                      const SizedBox(height: 14),
                      Divider(color: p.borderSubtle, height: 1),
                      const SizedBox(height: 14),

                      // Late-night Screen Check (Stage 2 Focus Drift)
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Late-Night Doomscroll Check',
                                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: p.ink),
                                ),
                                Text(
                                  'Optional stage-2 nudge if still scrolling before Sleep Watch.',
                                  style: TextStyle(fontSize: 12, color: p.inkMuted),
                                ),
                              ],
                            ),
                          ),
                          Switch.adaptive(
                            value: c.lateNightDriftEnabled,
                            activeTrackColor: p.signal,
                            onChanged: (v) => unawaited(
                              c.setFocusDriftReminder(
                                enabled: c.focusDriftEnabled,
                                lateNightEnabled: v,
                                dayResetHour: _settings?.dayResetHour ?? 4,
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (c.lateNightDriftEnabled) ...[
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text('Check time', style: TextStyle(fontSize: 12.5, color: p.inkMuted)),
                            CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              onTap: () async {
                                final picked = await showTimePicker(
                                  context: context,
                                  initialTime: TimeOfDay(
                                    hour: c.lateNightDriftHour,
                                    minute: c.lateNightDriftMinute,
                                  ),
                                );
                                if (picked != null) {
                                  await c.setFocusDriftReminder(
                                    enabled: c.focusDriftEnabled,
                                    lateNightEnabled: true,
                                    lateNightHour: picked.hour,
                                    lateNightMinute: picked.minute,
                                    dayResetHour: _settings?.dayResetHour ?? 4,
                                  );
                                }
                              },
                              child: Text(
                                '${c.lateNightDriftHour.toString().padLeft(2, '0')}:${c.lateNightDriftMinute.toString().padLeft(2, '0')}',
                                style: OsTheme.mono(context, size: 12, color: p.ink),
                              ),
                            ),
                          ],
                        ),
                      ],

                      const SizedBox(height: 14),
                      Divider(color: p.borderSubtle, height: 1),
                      const SizedBox(height: 14),

                      // Morning Top 3 Launch Nudge
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Morning Top 3 Nudge',
                                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: p.ink),
                                ),
                                Text(
                                  '20m after wake check-in or fallback time if Top 3 isn\'t started.',
                                  style: TextStyle(fontSize: 12, color: p.inkMuted),
                                ),
                              ],
                            ),
                          ),
                          Switch.adaptive(
                            value: c.morningTop3Enabled,
                            activeTrackColor: p.signal,
                            onChanged: (v) => unawaited(
                              c.setMorningTop3Reminder(
                                enabled: v,
                                dayResetHour: _settings?.dayResetHour ?? 4,
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (c.morningTop3Enabled) ...[
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text('Fallback time', style: TextStyle(fontSize: 12.5, color: p.inkMuted)),
                            CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              onTap: () async {
                                final picked = await showTimePicker(
                                  context: context,
                                  initialTime: TimeOfDay(hour: c.morningTop3Hour, minute: c.morningTop3Minute),
                                );
                                if (picked != null) {
                                  await c.setMorningTop3Reminder(
                                    enabled: true,
                                    hour: picked.hour,
                                    minute: picked.minute,
                                    dayResetHour: _settings?.dayResetHour ?? 4,
                                  );
                                }
                              },
                              child: Text(
                                '${c.morningTop3Hour.toString().padLeft(2, '0')}:${c.morningTop3Minute.toString().padLeft(2, '0')}',
                                style: OsTheme.mono(context, size: 12, color: p.ink),
                              ),
                            ),
                          ],
                        ),
                      ],

                      const SizedBox(height: 14),
                      Divider(color: p.borderSubtle, height: 1),
                      const SizedBox(height: 14),

                      // Due Task Reminder
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Due Task Reminder',
                                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: p.ink),
                                ),
                                Text(
                                  'Single nudge with Start Focus, Mark Done & Snooze 1h.',
                                  style: TextStyle(fontSize: 12, color: p.inkMuted),
                                ),
                              ],
                            ),
                          ),
                          Switch.adaptive(
                            value: c.taskReminderEnabled,
                            activeTrackColor: p.signal,
                            onChanged: (v) => unawaited(
                              c.setTaskReminder(
                                enabled: v,
                                dayResetHour: _settings?.dayResetHour ?? 4,
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (c.taskReminderEnabled) ...[
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text('Check time', style: TextStyle(fontSize: 12.5, color: p.inkMuted)),
                            CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              onTap: () async {
                                final picked = await showTimePicker(
                                  context: context,
                                  initialTime: TimeOfDay(hour: c.taskReminderHour, minute: c.taskReminderMinute),
                                );
                                if (picked != null) {
                                  await c.setTaskReminder(
                                    enabled: true,
                                    hour: picked.hour,
                                    minute: picked.minute,
                                    dayResetHour: _settings?.dayResetHour ?? 4,
                                  );
                                }
                              },
                              child: Text(
                                '${c.taskReminderHour.toString().padLeft(2, '0')}:${c.taskReminderMinute.toString().padLeft(2, '0')}',
                                style: OsTheme.mono(context, size: 12, color: p.ink),
                              ),
                            ),
                          ],
                        ),
                      ],

                      const SizedBox(height: 14),
                      Divider(color: p.borderSubtle, height: 1),
                      const SizedBox(height: 14),

                      // Workout Cue
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Workout Window Cue',
                                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: p.ink),
                                ),
                                Text(
                                  'Silenced automatically once a workout is logged today.',
                                  style: TextStyle(fontSize: 12, color: p.inkMuted),
                                ),
                              ],
                            ),
                          ),
                          Switch.adaptive(
                            value: c.workoutCueEnabled,
                            activeTrackColor: p.signal,
                            onChanged: (v) => unawaited(
                              c.setWorkoutCue(
                                enabled: v,
                                dayResetHour: _settings?.dayResetHour ?? 4,
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (c.workoutCueEnabled) ...[
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text('Cue time', style: TextStyle(fontSize: 12.5, color: p.inkMuted)),
                            CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              onTap: () async {
                                final picked = await showTimePicker(
                                  context: context,
                                  initialTime: TimeOfDay(hour: c.workoutCueHour, minute: c.workoutCueMinute),
                                );
                                if (picked != null) {
                                  await c.setWorkoutCue(
                                    enabled: true,
                                    hour: picked.hour,
                                    minute: picked.minute,
                                    dayResetHour: _settings?.dayResetHour ?? 4,
                                  );
                                }
                              },
                              child: Text(
                                '${c.workoutCueHour.toString().padLeft(2, '0')}:${c.workoutCueMinute.toString().padLeft(2, '0')}',
                                style: OsTheme.mono(context, size: 12, color: p.ink),
                              ),
                            ),
                          ],
                        ),
                      ],

                      const SizedBox(height: 14),
                      Divider(color: p.borderSubtle, height: 1),
                      const SizedBox(height: 14),

                      // Weekly Review Trigger
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Weekly Review Reminder',
                                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: p.ink),
                                ),
                                Text(
                                  'Sunday cue if this week\'s reset hasn\'t been sealed yet.',
                                  style: TextStyle(fontSize: 12, color: p.inkMuted),
                                ),
                              ],
                            ),
                          ),
                          Switch.adaptive(
                            value: c.weeklyReviewEnabled,
                            activeTrackColor: p.signal,
                            onChanged: (v) => unawaited(c.setWeeklyReviewReminder(enabled: v)),
                          ),
                        ],
                      ),
                      if (c.weeklyReviewEnabled) ...[
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text('Sunday time', style: TextStyle(fontSize: 12.5, color: p.inkMuted)),
                            CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              onTap: () async {
                                final picked = await showTimePicker(
                                  context: context,
                                  initialTime: TimeOfDay(hour: c.weeklyReviewHour, minute: c.weeklyReviewMinute),
                                );
                                if (picked != null) {
                                  await c.setWeeklyReviewReminder(
                                    enabled: true,
                                    hour: picked.hour,
                                    minute: picked.minute,
                                  );
                                }
                              },
                              child: Text(
                                '${c.weeklyReviewHour.toString().padLeft(2, '0')}:${c.weeklyReviewMinute.toString().padLeft(2, '0')}',
                                style: OsTheme.mono(context, size: 12, color: p.ink),
                              ),
                            ),
                          ],
                        ),
                      ],

                      const SizedBox(height: 14),
                      Divider(color: p.borderSubtle, height: 1),
                      const SizedBox(height: 14),

                      // Zero-Tap Android UsageStatsManager Screen Time
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Auto Screen Time Sync',
                                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: p.ink),
                                ),
                                Text(
                                  c.hasUsageAccess
                                      ? 'Usage Access granted · auto-syncs daily phone time.'
                                      : 'Grant Android Usage Access for zero-tap logging.',
                                  style: TextStyle(fontSize: 12, color: p.inkMuted),
                                ),
                              ],
                            ),
                          ),
                          if (c.hasUsageAccess)
                            Switch.adaptive(
                              value: c.autoScreenTimeEnabled,
                              activeTrackColor: p.signal,
                              onChanged: (v) => unawaited(c.setAutoScreenTimeEnabled(v)),
                            )
                          else
                            CarvedWell(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              borderColor: p.borderStrong,
                              onTap: () async {
                                await c.signals.openUsageAccessSettings();
                              },
                              child: Text(
                                'Grant →',
                                style: OsTheme.mono(context, size: 11, color: p.ink),
                              ),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ],
          );
        },
      ),
    );
  }
}
