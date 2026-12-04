import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../core/sync_service.dart';
import '../../models/user.dart';

// ── State ─────────────────────────────────────────────────────────────────────

enum AuthStatus {
  /// App just started; checking for a saved session.
  restoring,
  idle,
  loading,
  authenticated,
  error,
}

class AuthState {
  final AuthStatus status;
  final User? user;
  final String? errorMessage;

  const AuthState({
    this.status = AuthStatus.idle,
    this.user,
    this.errorMessage,
  });

  AuthState copyWith({
    AuthStatus? status,
    User? user,
    String? errorMessage,
  }) {
    return AuthState(
      status: status ?? this.status,
      user: user ?? this.user,
      errorMessage: errorMessage,
    );
  }

  bool get isAuthenticated => status == AuthStatus.authenticated;
  bool get isLoading => status == AuthStatus.loading;
  bool get isRestoring => status == AuthStatus.restoring;
}

// ── Controller ────────────────────────────────────────────────────────────────

class AuthController extends Notifier<AuthState> {
  @override
  AuthState build() {
    // If any authenticated request comes back 401, end the session.
    final sub = _api.onUnauthorized.listen((_) => _onSessionExpired());
    ref.onDispose(sub.cancel);

    // Look for a saved session once the provider is ready.
    Future(_restoreSession);
    return const AuthState(status: AuthStatus.restoring);
  }

  ApiClient get _api => ref.read(apiClientProvider);
  SyncService get _sync => ref.read(syncServiceProvider);

  /// Signs the user back in from the token and user saved at the last login,
  /// without a network call. If the server no longer accepts the token, the
  /// first request fails with 401 and [_onSessionExpired] returns them to login.
  Future<void> _restoreSession() async {
    try {
      final token = await _api.readToken();
      final userJson = await _api.readUser();

      if (token == null || userJson == null || _isExpired(token)) {
        await _api.clearSession();
        state = const AuthState();
        return;
      }

      final user = User.fromJson(jsonDecode(userJson) as Map<String, dynamic>);
      _sync.start();
      state = AuthState(status: AuthStatus.authenticated, user: user);
    } catch (_) {
      // Unreadable or corrupt saved data: start from a clean login.
      try {
        await _api.clearSession();
      } catch (_) {}
      state = const AuthState();
    }
  }

  Future<void> login(String username, String password) async {
    state = state.copyWith(status: AuthStatus.loading, errorMessage: null);

    try {
      final response = await _api.post<Map<String, dynamic>>(
        '/auth/login',
        data: {'username': username, 'password': password},
      );

      final body = response.data!;
      final token = body['token'] as String;
      final user = User.fromJson(body['user'] as Map<String, dynamic>);

      await _api.saveToken(token);
      await _api.saveUser(jsonEncode(user.toJson()));
      _sync.start();

      state = state.copyWith(status: AuthStatus.authenticated, user: user);
    } catch (e) {
      state = state.copyWith(
        status: AuthStatus.error,
        errorMessage: errorMessage(e),
      );
    }
  }

  Future<void> logout() async {
    _sync.stop();
    await _api.clearSession();
    state = const AuthState();
  }

  /// The server rejected our token (expired, or the account changed). Return
  /// to the login screen with an explanation.
  void _onSessionExpired() {
    if (!state.isAuthenticated) return;
    _sync.stop();
    state = const AuthState(
      errorMessage: 'Your session expired. Please sign in again.',
    );
  }

  /// True if the JWT's `exp` claim is in the past (with a small clock-skew
  /// allowance). Tokens we can't read are treated as expired.
  static bool _isExpired(String token) {
    try {
      final parts = token.split('.');
      if (parts.length != 3) return true;
      final payload = jsonDecode(
        utf8.decode(base64Url.decode(base64Url.normalize(parts[1]))),
      ) as Map<String, dynamic>;
      final exp = payload['exp'];
      if (exp is! num) return false; // no expiry claim: let the server decide
      final expiry =
          DateTime.fromMillisecondsSinceEpoch(exp.toInt() * 1000, isUtc: true);
      return expiry.isBefore(DateTime.now().toUtc().add(const Duration(seconds: 30)));
    } catch (_) {
      return true;
    }
  }
}

// ── Provider ──────────────────────────────────────────────────────────────────

final authControllerProvider =
    NotifierProvider<AuthController, AuthState>(AuthController.new);
