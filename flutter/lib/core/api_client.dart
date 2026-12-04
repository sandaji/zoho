import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'config.dart';

const _tokenKey = 'auth_token';
const _userKey = 'auth_user';

/// Riverpod provider for the shared [ApiClient].
final apiClientProvider = Provider<ApiClient>((ref) {
  final client = ApiClient();
  ref.onDispose(client.dispose);
  return client;
});

class ApiClient {
  late final Dio _dio;
  final FlutterSecureStorage _storage = const FlutterSecureStorage();
  final StreamController<void> _unauthorized = StreamController<void>.broadcast();

  ApiClient() {
    _dio = Dio(
      BaseOptions(
        baseUrl: AppConfig.apiBaseUrl,
        connectTimeout: const Duration(seconds: AppConfig.apiTimeoutSeconds),
        receiveTimeout: const Duration(seconds: AppConfig.apiTimeoutSeconds),
        headers: {'Accept': 'application/json'},
      ),
    );

    _dio.interceptors.add(
      _AuthInterceptor(_storage, () => _unauthorized.add(null)),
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

  Dio get dio => _dio;

  /// Fires when an authenticated request is rejected with 401 (expired or
  /// invalid token). The stored session has already been cleared by then.
  Stream<void> get onUnauthorized => _unauthorized.stream;

  void dispose() => _unauthorized.close();

  // ── Convenience wrappers ──────────────────────────────────────────────────

  Future<Response<T>> get<T>(String path, {Map<String, dynamic>? params}) =>
      _dio.get<T>(path, queryParameters: params);

  Future<Response<T>> post<T>(String path, {Object? data}) =>
      _dio.post<T>(path, data: data);

  Future<Response<T>> put<T>(String path, {Object? data}) =>
      _dio.put<T>(path, data: data);

  Future<Response<T>> patch<T>(String path, {Object? data}) =>
      _dio.patch<T>(path, data: data);

  Future<Response<T>> delete<T>(String path) => _dio.delete<T>(path);

  // ── Session storage (secure storage) ──────────────────────────────────────

  Future<void> saveToken(String token) =>
      _storage.write(key: _tokenKey, value: token);

  Future<String?> readToken() => _storage.read(key: _tokenKey);

  /// The signed-in user as JSON, so the session can be restored on startup.
  Future<void> saveUser(String userJson) =>
      _storage.write(key: _userKey, value: userJson);

  Future<String?> readUser() => _storage.read(key: _userKey);

  /// Removes the token and the stored user.
  Future<void> clearSession() async {
    await _storage.delete(key: _tokenKey);
    await _storage.delete(key: _userKey);
  }
}

// ── Auth interceptor ──────────────────────────────────────────────────────────

class _AuthInterceptor extends Interceptor {
  final FlutterSecureStorage _storage;
  final void Function() _onUnauthorized;

  _AuthInterceptor(this._storage, this._onUnauthorized);

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    final token = await _storage.read(key: _tokenKey);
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
    // A 401 from the login endpoint just means wrong credentials; only a 401
    // on any other request means the session itself is no longer valid.
    final isLogin = err.requestOptions.path.endsWith('/auth/login');
    if (err.response?.statusCode == 401 && !isLogin) {
      await _storage.delete(key: _tokenKey);
      await _storage.delete(key: _userKey);
      _onUnauthorized();
    }
    handler.next(err);
  }
}
