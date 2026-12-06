import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'api_errors.dart';
import 'config.dart';

const _tokenKey = 'auth_token';
const _refreshKey = 'auth_refresh_token';
const _userKey = 'auth_user';

/// Riverpod provider for the shared [ApiClient].
final apiClientProvider = Provider<ApiClient>((ref) {
  final client = ApiClient();
  ref.onDispose(client.dispose);
  return client;
});

/// Outcome of trying to swap the refresh token for a new access token.
enum RefreshResult {
  /// New tokens were saved.
  ok,

  /// The server refused (expired or revoked): the user must sign in again.
  rejected,

  /// The server could not be reached. The session is still valid; try later.
  offline,
}

/// The ERP wraps every payload as `{success: true, data: ...}`. Returns the
/// inner `data`, or [body] unchanged if it isn't wrapped.
dynamic unwrapEnvelope(dynamic body) {
  if (body is Map &&
      body.containsKey('data') &&
      (body['success'] == true || body['status'] == 'success')) {
    return body['data'];
  }
  return body;
}

class ApiClient {
  late final Dio _dio;
  final FlutterSecureStorage _storage = const FlutterSecureStorage();
  final StreamController<void> _unauthorized = StreamController<void>.broadcast();
  Future<RefreshResult>? _refreshing;

  ApiClient() {
    _dio = Dio(_baseOptions());

    _dio.interceptors.add(_AuthInterceptor(this));

    // Hand callers the inner payload instead of the ERP's envelope.
    _dio.interceptors.add(
      InterceptorsWrapper(
        onResponse: (response, handler) {
          response.data = unwrapEnvelope(response.data);
          handler.next(response);
        },
      ),
    );

    // Debug builds only, and never headers or bodies: those carry the
    // Authorization token and, on login, the password. Method, URL and status
    // are enough to follow traffic. (Temporarily set requestBody/responseBody
    // to true locally if you need to inspect a payload, and don't commit it.)
    if (kDebugMode) {
      _dio.interceptors.add(LogInterceptor(
        request: true,
        requestHeader: false,
        requestBody: false,
        responseHeader: false,
        responseBody: false,
        error: true,
      ));
    }
  }

  static BaseOptions _baseOptions() => BaseOptions(
        baseUrl: AppConfig.apiBaseUrl,
        connectTimeout: const Duration(seconds: AppConfig.apiTimeoutSeconds),
        receiveTimeout: const Duration(seconds: AppConfig.apiTimeoutSeconds),
        headers: {'Accept': 'application/json'},
      );

  Dio get dio => _dio;

  /// Fires when the session can no longer be used (refresh refused). The
  /// stored session has already been cleared by then.
  Stream<void> get onUnauthorized => _unauthorized.stream;

  void dispose() => _unauthorized.close();

  // ── Convenience wrappers ──────────────────────────────────────────────────
  //
  // Responses are already unwrapped from the ERP envelope, so `response.data`
  // is the inner payload (a Map, List or null). Use `<dynamic>` and cast.

  Future<Response<T>> get<T>(String path, {Map<String, dynamic>? params}) =>
      _dio.get<T>(path, queryParameters: params);

  Future<Response<T>> post<T>(
    String path, {
    Object? data,
    Map<String, String>? headers,
  }) =>
      _dio.post<T>(
        path,
        data: data,
        options: headers == null ? null : Options(headers: headers),
      );

  Future<Response<T>> put<T>(String path, {Object? data}) =>
      _dio.put<T>(path, data: data);

  Future<Response<T>> patch<T>(String path, {Object? data}) =>
      _dio.patch<T>(path, data: data);

  Future<Response<T>> delete<T>(String path) => _dio.delete<T>(path);

  // ── Session storage (secure storage) ──────────────────────────────────────

  Future<void> saveSession({
    required String token,
    String? refreshToken,
    required String userJson,
  }) async {
    await _storage.write(key: _tokenKey, value: token);
    if (refreshToken != null) {
      await _storage.write(key: _refreshKey, value: refreshToken);
    }
    await _storage.write(key: _userKey, value: userJson);
  }

  Future<void> saveToken(String token) =>
      _storage.write(key: _tokenKey, value: token);

  Future<String?> readToken() => _storage.read(key: _tokenKey);

  /// The signed-in user as JSON, so the session can be restored on startup.
  Future<void> saveUser(String userJson) =>
      _storage.write(key: _userKey, value: userJson);

  Future<String?> readUser() => _storage.read(key: _userKey);

  /// Removes the tokens and the stored user.
  Future<void> clearSession() async {
    await _storage.delete(key: _tokenKey);
    await _storage.delete(key: _refreshKey);
    await _storage.delete(key: _userKey);
  }

  // ── Token refresh ─────────────────────────────────────────────────────────

  /// Exchanges the stored refresh token for new tokens. Concurrent callers
  /// share one request, because the ERP issues a new refresh token each time.
  Future<RefreshResult> refreshSession() =>
      _refreshing ??= _doRefresh().whenComplete(() => _refreshing = null);

  Future<RefreshResult> _doRefresh() async {
    final refreshToken = await _storage.read(key: _refreshKey);
    if (refreshToken == null || refreshToken.isEmpty) {
      return RefreshResult.rejected;
    }
    try {
      // A bare Dio: no interceptors, so a failing refresh can't loop.
      final plain = Dio(_baseOptions());
      final res = await plain.post<dynamic>(
        '/auth/refresh',
        data: {'refreshToken': refreshToken},
      );
      final body = unwrapEnvelope(res.data);
      if (body is! Map) return RefreshResult.rejected;

      final token = body['token'];
      if (token is! String || token.isEmpty) return RefreshResult.rejected;

      await _storage.write(key: _tokenKey, value: token);
      final newRefresh = body['refreshToken'];
      if (newRefresh is String && newRefresh.isNotEmpty) {
        await _storage.write(key: _refreshKey, value: newRefresh);
      }
      final user = body['user'];
      if (user is Map) {
        await _storage.write(key: _userKey, value: jsonEncode(user));
      }
      return RefreshResult.ok;
    } on DioException catch (e) {
      return isNetworkError(e) ? RefreshResult.offline : RefreshResult.rejected;
    } catch (_) {
      return RefreshResult.rejected;
    }
  }
}

// ── Auth interceptor ──────────────────────────────────────────────────────────

class _AuthInterceptor extends Interceptor {
  final ApiClient _client;

  _AuthInterceptor(this._client);

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    final token = await _client._storage.read(key: _tokenKey);
    if (token != null) {
      options.headers['Authorization'] = 'Bearer $token';
    }
    handler.next(options);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final path = err.requestOptions.path;
    // A 401 from login just means wrong credentials, and a 401 from refresh
    // means the refresh token is dead; neither should trigger a refresh.
    final isAuthCall = path.endsWith('/auth/login') || path.endsWith('/auth/refresh');

    if (err.response?.statusCode == 401 && !isAuthCall) {
      final alreadyRetried = err.requestOptions.extra['retried'] == true;

      if (!alreadyRetried) {
        final result = await _client.refreshSession();

        if (result == RefreshResult.ok) {
          // Replay the request once with the new access token.
          final options = err.requestOptions;
          options.extra['retried'] = true;
          final token = await _client._storage.read(key: _tokenKey);
          if (token != null) options.headers['Authorization'] = 'Bearer $token';
          try {
            final response = await _client._dio.fetch<dynamic>(options);
            return handler.resolve(response);
          } on DioException catch (e) {
            return handler.next(e);
          }
        }

        if (result == RefreshResult.offline) {
          // Can't tell whether the session is still good. Keep it and let the
          // caller treat this like any other failed request.
          return handler.next(err);
        }
      }

      // Refresh refused (or the replay was refused again): the session is over.
      await _client.clearSession();
      _client._unauthorized.add(null);
    }
    handler.next(err);
  }
}
