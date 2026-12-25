import 'dart:convert';
import 'dart:io' show Platform;
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

/// Stateless HTTP service communicating with the shared `@daily-os/api` server.
class ApiClient {
  ApiClient({http.Client? httpClient, String? baseUrl})
      : _client = httpClient ?? http.Client(),
        _baseUrl = baseUrl ?? defaultBaseUrl();

  final http.Client _client;
  String _baseUrl;

  String get baseUrl => _baseUrl;

  void setBaseUrl(String next) {
    final trimmed = next.trim().replaceAll(RegExp(r'/+$'), '');
    if (trimmed.isNotEmpty) {
      _baseUrl = trimmed;
    }
  }

  static String defaultBaseUrl() {
    if (kIsWeb) return 'http://localhost:3001/api';
    try {
      if (Platform.isAndroid) {
        // Android emulator maps host localhost to 10.0.2.2
        return 'http://10.0.2.2:3001/api';
      }
    } catch (_) {
      // Fallback for non-IO platforms
    }
    return 'http://localhost:3001/api';
  }

  Future<Map<String, dynamic>> getJson(String path) async {
    final res = await _client.get(
      Uri.parse('$_baseUrl$path'),
      headers: const {'Accept': 'application/json'},
    );
    return _decode(res);
  }

  Future<Map<String, dynamic>> postJson(String path, Map<String, dynamic> body) async {
    final res = await _client.post(
      Uri.parse('$_baseUrl$path'),
      headers: const {
        'Content-Type': 'application/json; charset=UTF-8',
        'Accept': 'application/json',
      },
      body: jsonEncode(body),
    );
    return _decode(res);
  }

  Future<Map<String, dynamic>> putJson(String path, Map<String, dynamic> body) async {
    final res = await _client.put(
      Uri.parse('$_baseUrl$path'),
      headers: const {
        'Content-Type': 'application/json; charset=UTF-8',
        'Accept': 'application/json',
      },
      body: jsonEncode(body),
    );
    return _decode(res);
  }

  Future<Map<String, dynamic>> patchJson(String path, Map<String, dynamic> body) async {
    final res = await _client.patch(
      Uri.parse('$_baseUrl$path'),
      headers: const {
        'Content-Type': 'application/json; charset=UTF-8',
        'Accept': 'application/json',
      },
      body: jsonEncode(body),
    );
    return _decode(res);
  }

  Future<Map<String, dynamic>> deleteJson(String path) async {
    final res = await _client.delete(
      Uri.parse('$_baseUrl$path'),
      headers: const {'Accept': 'application/json'},
    );
    return _decode(res);
  }

  Map<String, dynamic> _decode(http.Response res) {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      if (res.body.isEmpty) return <String, dynamic>{};
      final decoded = jsonDecode(res.body);
      if (decoded is Map<String, dynamic>) return decoded;
      return <String, dynamic>{'data': decoded};
    }
    var message = 'Request failed (${res.statusCode})';
    try {
      final err = jsonDecode(res.body);
      if (err is Map<String, dynamic> && err['error'] != null) {
        message = err['error'].toString();
      }
    } catch (_) {
      // Ignore parse failure on error body
    }
    throw Exception(message);
  }
}
