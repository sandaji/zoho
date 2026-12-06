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
    // If the session can no longer be refreshed, end it.
    final sub = _api.onUnauthorized.listen((_) => _onSessionExpired());
    ref.onDispose(sub.cancel);

    // Look for a saved session once the provider is ready.
    Future(_restoreSession);
    return const AuthState(status: AuthStatus.restoring);
  }

  ApiClient get _api => ref.read(apiClientProvider);
  SyncService get _sync => ref.read(syncServiceProvider);

  /// Signs the user back in from the session saved at the last login. If the
  /// access token has expired it is refreshed first. If the server can't be
  /// reached the saved user is let in anyway (sales queue offline) and the
  /// first online request refreshes the token.
  Future<void> _restoreSession() async {
    try {
      final token = await _api.readToken();
      final userJson = await _api.readUser();

      if (token == null || userJson == null) {
        await _api.clearSession();
        state = const AuthState();
        return;
      }

      if (_isExpired(token)) {
        final result = await _api.refreshSession();
        if (result == RefreshResult.rejected) {
          await _api.clearSession();
          state = const AuthState();
          return;
        }
      }

      // A refresh also updates the saved user (role, branch, permissions).
      final latest = await _api.readUser() ?? userJson;
      final user = User.fromJson(jsonDecode(latest) as Map<String, dynamic>);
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

  /// [email] is the ERP login (the same email and password as the web app).
  Future<void> login(String email, String password) async {
    state = state.copyWith(status: AuthStatus.loading, errorMessage: null);

    try {
      final response = await _api.post<dynamic>(
        '/auth/login',
        data: {'email': email, 'password': password},
      );

      final body = response.data as Map<String, dynamic>;
      final token = body['token'] as String;
      final refreshToken = body['refreshToken'] as String?;
      final user = User.fromJson(body['user'] as Map<String, dynamic>);

      await _api.saveSession(
        token: token,
        refreshToken: refreshToken,
        userJson: jsonEncode(user.toJson()),
      );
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

  /// The server rejected our session (refresh token expired or revoked, or the
  /// account was deactivated). Return to the login screen with an explanation.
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
