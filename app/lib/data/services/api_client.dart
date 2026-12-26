import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform, SocketException;
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'supabase_config.dart';

/// Structured HTTP error distinguishing auth expiry (401), transient server errors (5xx),
/// and client validation errors (4xx).
class ApiException implements Exception {
  const ApiException({
    required this.statusCode,
    required this.message,
  });

  final int statusCode;
  final String message;

  bool get isAuthError => statusCode == 401;
  bool get isRetryable => statusCode == 408 || statusCode == 429 || statusCode >= 500;

  @override
  String toString() => message;
}

/// Stateless HTTP service communicating with the shared `@daily-os/api` server.
class ApiClient {
  ApiClient({
    http.Client? httpClient,
    String? baseUrl,
    this.tokenProvider,
    this.tokenRefresher,
  })  : _client = httpClient ?? http.Client(),
        _ownsClient = httpClient == null,
        _baseUrl = baseUrl ?? defaultBaseUrl();

  final http.Client _client;
  final bool _ownsClient;
  final Future<String?> Function()? tokenProvider;
  final Future<String?> Function()? tokenRefresher;
  String _baseUrl;

  String get baseUrl => _baseUrl;

  /// Validates and normalizes a user-supplied server URL.
  /// Returns `(normalizedUrl, errorMessage)`.
  static ({String? url, String? error}) validateAndNormalizeBaseUrl(String raw) {
    var trimmed = raw.trim().replaceAll(RegExp(r'/+$'), '');
    if (trimmed.isEmpty) {
      return (url: null, error: 'Server URL cannot be empty.');
    }
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
      final isLocalHost = trimmed.startsWith('localhost') ||
          trimmed.startsWith('127.0.0.1') ||
          trimmed.startsWith('10.0.2.2');
      trimmed = '${isLocalHost ? 'http' : 'https'}://$trimmed';
    }
    final uri = Uri.tryParse(trimmed);
    if (uri == null ||
        (uri.scheme != 'http' && uri.scheme != 'https') ||
        uri.host.isEmpty) {
      return (url: null, error: 'Enter a valid http:// or https:// server URL.');
    }
    if (uri.path.isEmpty || uri.path == '/') {
      trimmed = '$trimmed/api';
    }
    return (url: trimmed, error: null);
  }

  void setBaseUrl(String next) {
    final result = validateAndNormalizeBaseUrl(next);
    if (result.url != null) {
      _baseUrl = result.url!;
    }
  }

  static String defaultBaseUrl() {
    const fromEnv = String.fromEnvironment('API_BASE_URL');
    if (fromEnv.isNotEmpty) {
      return validateAndNormalizeBaseUrl(fromEnv).url ?? SupabaseConfig.productionApiBaseUrl;
    }
    return SupabaseConfig.productionApiBaseUrl;
  }

  static String localDevBaseUrl() {
    if (kIsWeb) return 'http://localhost:3001/api';
    try {
      if (Platform.isAndroid) {
        return 'http://10.0.2.2:3001/api';
      }
    } catch (_) {
      // Fallback for non-IO platforms
    }
    return 'http://localhost:3001/api';
  }

  static bool isNetworkException(Object error) {
    return error is SocketException ||
        error is TimeoutException ||
        error is http.ClientException;
  }

  static const _requestTimeout = Duration(seconds: 15);

  Map<String, String> _buildHeaders({String? token, bool jsonBody = false}) {
    return <String, String>{
      'Accept': 'application/json',
      'Accept-Encoding': 'gzip',
      if (jsonBody) 'Content-Type': 'application/json; charset=UTF-8',
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  Future<Map<String, dynamic>> _execute({
    required String path,
    required bool jsonBody,
    required Future<http.Response> Function(Map<String, String> headers) send,
    Duration? timeout,
  }) async {
    final effectiveTimeout = timeout ?? _requestTimeout;
    final token = await tokenProvider?.call();
    var res = await send(_buildHeaders(token: token, jsonBody: jsonBody)).timeout(effectiveTimeout);

    // Single silent JWT refresh + retry when token expired while app slept in background
    if (res.statusCode == 401 && path != '/health' && tokenRefresher != null) {
      String? refreshed;
      try {
        refreshed = await tokenRefresher!.call();
      } catch (_) {
        refreshed = null;
      }
      if (refreshed != null && refreshed.isNotEmpty && refreshed != token) {
        res = await send(_buildHeaders(token: refreshed, jsonBody: jsonBody))
            .timeout(effectiveTimeout);
      }
    }
    return _decode(res);
  }

  Future<Map<String, dynamic>> getJson(String path) => _execute(
        path: path,
        jsonBody: false,
        send: (headers) => _client.get(Uri.parse('$_baseUrl$path'), headers: headers),
      );

  Future<Map<String, dynamic>> postJson(
    String path,
    Map<String, dynamic> body, {
    Duration? timeout,
  }) =>
      _execute(
        path: path,
        jsonBody: true,
        timeout: timeout,
        send: (headers) => _client.post(
          Uri.parse('$_baseUrl$path'),
          headers: headers,
          body: jsonEncode(body),
        ),
      );

  Future<Map<String, dynamic>> putJson(String path, Map<String, dynamic> body) => _execute(
        path: path,
        jsonBody: true,
        send: (headers) => _client.put(
          Uri.parse('$_baseUrl$path'),
          headers: headers,
          body: jsonEncode(body),
        ),
      );

  Future<Map<String, dynamic>> patchJson(String path, Map<String, dynamic> body) => _execute(
        path: path,
        jsonBody: true,
        send: (headers) => _client.patch(
          Uri.parse('$_baseUrl$path'),
          headers: headers,
          body: jsonEncode(body),
        ),
      );

  Future<Map<String, dynamic>> deleteJson(String path) => _execute(
        path: path,
        jsonBody: false,
        send: (headers) => _client.delete(Uri.parse('$_baseUrl$path'), headers: headers),
      );

  Future<Map<String, dynamic>> sendMutation(
    String method,
    String path, {
    Map<String, dynamic>? body,
  }) {
    switch (method.toUpperCase()) {
      case 'POST':
        return postJson(path, body ?? const {});
      case 'PUT':
        return putJson(path, body ?? const {});
      case 'PATCH':
        return patchJson(path, body ?? const {});
      case 'DELETE':
        return deleteJson(path);
      default:
        throw ArgumentError('Unsupported mutation method: $method');
    }
  }

  Map<String, dynamic> _decode(http.Response res) {
    final text = utf8.decode(res.bodyBytes, allowMalformed: true);
    if (res.statusCode >= 200 && res.statusCode < 300) {
      if (res.statusCode == 204 || text.trim().isEmpty) return <String, dynamic>{};
      try {
        final decoded = jsonDecode(text);
        if (decoded is Map<String, dynamic>) return decoded;
        return <String, dynamic>{'data': decoded};
      } catch (_) {
        throw ApiException(
          statusCode: res.statusCode,
          message: 'Invalid JSON response from server.',
        );
      }
    }
    var message = 'Request failed (${res.statusCode})';
    try {
      final err = jsonDecode(text);
      if (err is Map<String, dynamic> && err['error'] != null) {
        message = err['error'].toString();
      }
    } catch (_) {
      // Ignore parse failure on error body
    }
    throw ApiException(statusCode: res.statusCode, message: message);
  }

  void close() {
    if (_ownsClient) {
      _client.close();
    }
  }
}
