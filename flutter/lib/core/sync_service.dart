import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'api_client.dart';
import 'api_errors.dart';
import 'config.dart';
import 'local_db.dart';

/// Periodically attempts to push any queued (offline) sales to the server.
///
/// Call [start] once on app launch (after login) and [stop] on logout or dispose.
///
/// How failures are handled:
/// * **No connection / timeout** – the sale stays queued, the cycle stops, and
///   the attempt counter is untouched (being offline is not the sale's fault).
/// * **401** – the session expired; the sale stays queued until the user logs
///   in again.
/// * **Other 4xx** – the server permanently rejected the sale (e.g. out of
///   stock). It is parked as failed with the server's message so it isn't
///   retried forever.
/// * **5xx / 408 / 429** – transient; the attempt counter increases and the
///   sale is parked after [AppConfig.maxSyncAttempts].
///
/// Each sale carries an `idempotency_key`, so retrying a request whose
/// response was lost cannot create a duplicate invoice.
class SyncService {
  final ApiClient _api;
  final LocalDb _db;
  Timer? _timer;
  bool _syncing = false;

  SyncService(this._api, this._db);

  bool get isRunning => _timer?.isActive ?? false;

  /// Starts the background sync loop with the given [interval].
  void start({
    Duration interval = const Duration(seconds: AppConfig.syncIntervalSeconds),
  }) {
    if (isRunning) return;
    _timer = Timer.periodic(interval, (_) => _syncNow());
    // Run an immediate sync on start.
    _syncNow();
  }

  /// Stops the background sync loop.
  void stop() {
    _timer?.cancel();
    _timer = null;
  }

  /// Manually trigger a sync cycle (e.g., when connectivity is restored).
  Future<void> syncNow() => _syncNow();

  Future<void> _syncNow() async {
    // Never run two cycles at once (a slow cycle plus the next timer tick
    // would otherwise post the same sale twice).
    if (_syncing) return;
    _syncing = true;
    try {
      final pending = await _db.getPendingSales();
      for (final sale in pending) {
        final Map<String, dynamic> payload;
        try {
          payload = jsonDecode(sale.payload) as Map<String, dynamic>;
        } catch (e) {
          await _db.markSaleFailed(
              sale.localId, sale.attempts, 'Unreadable sale data: $e');
          continue;
        }

        // The key travels as a header on the ERP. Sales queued by older app
        // versions have none; derive a stable one from the queue row so
        // retries of the same row still match.
        final key = (payload.remove('idempotency_key') as String?) ??
            'legacy-${sale.localId}-${sale.createdAt.microsecondsSinceEpoch}';

        try {
          await _api.post<dynamic>(
            '/pos/sales',
            data: _toErpSale(payload),
            headers: {'Idempotency-Key': key},
          );
          await _db.deletePendingSale(sale.localId);
        } catch (e) {
          if (isNetworkError(e)) break; // offline: try again next cycle

          final status = statusCodeOf(e);
          if (status == 401) break; // logged out: keep sales for next login

          final message = errorMessage(e);
          final attempts = sale.attempts + 1;
          final permanent = status != null &&
              status >= 400 &&
              status < 500 &&
              status != 408 &&
              status != 429;

          if (permanent || attempts >= AppConfig.maxSyncAttempts) {
            await _db.markSaleFailed(sale.localId, attempts, message);
          } else {
            await _db.recordAttemptFailure(sale.localId, attempts, message);
          }
        }
      }
    } finally {
      _syncing = false;
    }
  }
}

// ── Provider ─────────────────────────────────────────────────────────────────

/// Sales queued before the move to the ERP use the old Go-backend shape
/// (`product_id`, `qty`, `amount_tendered`). Convert those to the ERP's
/// `/pos/sales` body; anything already in the new shape passes through.
Map<String, dynamic> _toErpSale(Map<String, dynamic> p) {
  final items = p['items'];
  final isLegacy = items is List &&
      items.isNotEmpty &&
      items.first is Map &&
      (items.first as Map).containsKey('product_id');
  if (!isLegacy) return p;

  final notes = [
    if (p['customer_name'] is String) 'Customer: ${p['customer_name']}',
    if (p['note'] is String) p['note'] as String,
  ].join(' - ');
  return {
    'payment_method': 'cash',
    'amount_paid': p['amount_tendered'],
    if (notes.isNotEmpty) 'notes': notes,
    'items': [
      for (final i in items)
        {
          'productId': (i as Map)['product_id'],
          'quantity': i['qty'],
        },
    ],
  };
}

final syncServiceProvider = Provider<SyncService>((ref) {
  final api = ref.watch(apiClientProvider);
  final db = ref.watch(localDbProvider);
  final service = SyncService(api, db);
  ref.onDispose(service.stop);
  return service;
});
