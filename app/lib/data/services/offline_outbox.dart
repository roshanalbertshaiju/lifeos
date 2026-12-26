import 'dart:async';
import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';
import 'api_client.dart';

class QueuedMutation {
  const QueuedMutation({
    required this.method,
    required this.path,
    required this.createdAtMs,
    this.body,
  });

  final String method;
  final String path;
  final Map<String, dynamic>? body;
  final int createdAtMs;

  Map<String, dynamic> toJson() => {
        'method': method,
        'path': path,
        if (body != null) 'body': body,
        'createdAtMs': createdAtMs,
      };

  factory QueuedMutation.fromJson(Map<String, dynamic> j) => QueuedMutation(
        method: (j['method'] ?? 'POST').toString(),
        path: (j['path'] ?? '').toString(),
        body: j['body'] is Map<String, dynamic> ? j['body'] as Map<String, dynamic> : null,
        createdAtMs: (j['createdAtMs'] as num?)?.toInt() ?? 0,
      );
}

/// Persistent offline mutation outbox for mobile (mirrors Web `offlineQueue.ts`).
/// Preserves queued writes across 401/408/429/5xx and offline errors so gym sets,
/// habits, and daily logs are never silently dropped on weak connectivity.
class OfflineOutbox {
  static const _storageKey = 'daily_os_offline_outbox_v1';
  static const _maxEntries = 100;

  bool _flushing = false;
  Future<void> _opChain = Future<void>.value();

  Future<T> _serialize<T>(Future<T> Function() op) {
    final completer = Completer<T>();
    _opChain = _opChain.then((_) async {
      try {
        completer.complete(await op());
      } catch (err, st) {
        completer.completeError(err, st);
      }
    });
    return completer.future;
  }

  Future<List<QueuedMutation>> _readAll() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_storageKey);
      if (raw == null || raw.isEmpty) return [];
      final decoded = jsonDecode(raw);
      if (decoded is! List) return [];
      return decoded
          .whereType<Map<String, dynamic>>()
          .map(QueuedMutation.fromJson)
          .where((m) => m.path.isNotEmpty)
          .toList();
    } catch (_) {
      return [];
    }
  }

  Future<void> _writeAll(List<QueuedMutation> items) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      if (items.isEmpty) {
        await prefs.remove(_storageKey);
      } else {
        await prefs.setString(
          _storageKey,
          jsonEncode(items.map((e) => e.toJson()).toList()),
        );
      }
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  Future<int> pendingCount() async => (await _readAll()).length;

  Future<void> enqueue({
    required String method,
    required String path,
    Map<String, dynamic>? body,
  }) =>
      _serialize(() async {
        final items = await _readAll();
        items.add(
          QueuedMutation(
            method: method.toUpperCase(),
            path: path,
            body: body,
            createdAtMs: DateTime.now().millisecondsSinceEpoch,
          ),
        );
        if (items.length > _maxEntries) {
          items.removeRange(0, items.length - _maxEntries);
        }
        await _writeAll(items);
      });

  Future<void> clear() => _serialize(() => _writeAll(const []));

  Future<({int synced, int remaining})> flush(ApiClient api) async {
    if (_flushing) {
      return (synced: 0, remaining: await pendingCount());
    }
    final queue = await _serialize(_readAll);
    if (queue.isEmpty) return (synced: 0, remaining: 0);

    _flushing = true;
    var synced = 0;
    final processedCount = queue.length;
    final retryableRemainder = <QueuedMutation>[];
    var finalRemaining = processedCount;
    try {
      for (var i = 0; i < queue.length; i++) {
        final item = queue[i];
        try {
          await api.sendMutation(item.method, item.path, body: item.body);
          synced++;
        } on ApiException catch (e) {
          if (e.isRetryable || e.isAuthError) {
            // Preserve remainder on 401/408/429/5xx — never drop user data
            retryableRemainder.addAll(queue.sublist(i));
            break;
          }
          // Unrecoverable 4xx (e.g. 400/404) — skip so queue doesn't deadlock
        } catch (_) {
          // Network/timeout error — still offline, preserve remainder
          retryableRemainder.addAll(queue.sublist(i));
          break;
        }
      }
      // Preserve any new mutations appended while this flush was in flight
      finalRemaining = await _serialize(() async {
        final latest = await _readAll();
        final newlyQueued =
            latest.length > processedCount ? latest.sublist(processedCount) : <QueuedMutation>[];
        final merged = <QueuedMutation>[...retryableRemainder, ...newlyQueued];
        if (merged.length > _maxEntries) {
          merged.removeRange(0, merged.length - _maxEntries);
        }
        await _writeAll(merged);
        return merged.length;
      });
    } finally {
      _flushing = false;
    }
    return (synced: synced, remaining: finalRemaining);
  }
}
