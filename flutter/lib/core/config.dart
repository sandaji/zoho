class AppConfig {
  AppConfig._();

  /// Base URL of the Zoho ERP API (the ERP backend listens on port 5000 and
  /// mounts everything under /v1). Override with
  /// --dart-define=API_BASE_URL=https://your-server/v1 for other machines.
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://localhost:5000/v1',
  );

  /// ISO 4217 currency code used throughout the app.
  static const String currency = 'KES';

  /// Currency symbol shown in the UI.
  static const String currencySymbol = 'KSh';

  /// Number of decimal places for monetary amounts.
  static const int currencyDecimalPlaces = 2;

  /// Timeout for API requests in seconds.
  static const int apiTimeoutSeconds = 30;

  /// How often the sync service attempts to push queued sales (in seconds).
  static const int syncIntervalSeconds = 60;

  /// Maximum number of items stored in the offline queue before alerting.
  static const int maxOfflineQueueSize = 500;

  /// How many times a queued sale may fail with a server error (5xx) before it
  /// is parked as failed. Network outages never count towards this limit.
  static const int maxSyncAttempts = 8;
}
