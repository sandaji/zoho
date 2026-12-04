import 'dart:convert';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../core/local_db.dart';
import '../../models/invoice.dart';
import 'invoice_list_screen.dart' show invoiceListProvider;

// ── State ─────────────────────────────────────────────────────────────────────

enum InvoiceStatus { idle, loading, success, error }

class InvoiceState {
  final InvoiceStatus status;
  final Invoice? invoice;
  final String? errorMessage;
  final Set<String> verifiedItemIds; // UUID strings

  const InvoiceState({
    this.status = InvoiceStatus.idle,
    this.invoice,
    this.errorMessage,
    this.verifiedItemIds = const {},
  });

  /// Pass `clearInvoice: true` to drop the current invoice (e.g. when another
  /// invoice is about to load, so the old one is never shown in its place).
  InvoiceState copyWith({
    InvoiceStatus? status,
    Invoice? invoice,
    bool clearInvoice = false,
    String? errorMessage,
    Set<String>? verifiedItemIds,
  }) =>
      InvoiceState(
        status: status ?? this.status,
        invoice: clearInvoice ? null : (invoice ?? this.invoice),
        errorMessage: errorMessage,
        verifiedItemIds: verifiedItemIds ?? this.verifiedItemIds,
      );

  bool get allItemsVerified =>
      invoice != null &&
      invoice!.items.isNotEmpty &&
      invoice!.items.every((i) => verifiedItemIds.contains(i.id));
}

/// Outcome of a payment attempt.
class PaymentResult {
  /// Set when the server rejected the payment.
  final String? error;

  /// Cash returned to the customer when they tendered more than the balance.
  final double change;

  const PaymentResult.success(this.change) : error = null;
  const PaymentResult.failure(this.error) : change = 0;
}

// ── Controller ────────────────────────────────────────────────────────────────

class InvoiceController extends Notifier<InvoiceState> {
  @override
  InvoiceState build() => const InvoiceState();

  ApiClient get _api => ref.read(apiClientProvider);
  LocalDb get _db => ref.read(localDbProvider);

  Future<void> loadInvoice(String id) async {
    state = state.copyWith(
      status: InvoiceStatus.loading,
      errorMessage: null,
      verifiedItemIds: {},
      // Never keep showing a different invoice while this one loads.
      clearInvoice: state.invoice?.id != id,
    );
    try {
      final response =
          await _api.get<Map<String, dynamic>>('/invoices/$id');
      final invoice = Invoice.fromJson(response.data!);

      // Cache locally, keyed by the invoice's UUID.
      await _db.upsertInvoice(CachedInvoicesCompanion(
        id: Value(id),
        payload: Value(jsonEncode(response.data)),
        updatedAt: Value(DateTime.now()),
      ));

      state = state.copyWith(status: InvoiceStatus.success, invoice: invoice);
    } catch (_) {
      await _loadFromCache(id);
    }
  }

  Future<void> _loadFromCache(String id) async {
    final row = await _db.getInvoice(id);
    if (row != null) {
      final invoice =
          Invoice.fromJson(jsonDecode(row.payload) as Map<String, dynamic>);
      state = state.copyWith(
        status: InvoiceStatus.success,
        invoice: invoice,
        errorMessage: 'Showing cached data',
      );
    } else {
      state = state.copyWith(
        status: InvoiceStatus.error,
        errorMessage: 'Invoice not found',
      );
    }
  }

  // ── Stock verification ──────────────────────────────────────────────────────

  void verifyItem(String itemId) {
    state = state.copyWith(
      verifiedItemIds: {...state.verifiedItemIds, itemId},
    );
  }

  void unverifyItem(String itemId) {
    state = state.copyWith(
      verifiedItemIds: state.verifiedItemIds.difference({itemId}),
    );
  }

  Future<bool> submitVerification(String invoiceId) async {
    if (!state.allItemsVerified) return false;

    state = state.copyWith(status: InvoiceStatus.loading, errorMessage: null);
    try {
      await _api.post(
        '/invoices/$invoiceId/verify',
        data: {'verified_item_ids': state.verifiedItemIds.toList()},
      );
      await loadInvoice(invoiceId);
      ref.invalidate(invoiceListProvider); // list statuses changed
      return true;
    } catch (e) {
      state = state.copyWith(
          status: InvoiceStatus.error, errorMessage: errorMessage(e));
      return false;
    }
  }

  // ── Payment ─────────────────────────────────────────────────────────────────

  /// Records a payment against a verified invoice. On success the invoice in
  /// state is replaced with the updated one (new status and balance).
  Future<PaymentResult> payInvoice({
    required String invoiceId,
    required double amount,
    required String method,
    String? reference,
  }) async {
    state = state.copyWith(status: InvoiceStatus.loading, errorMessage: null);
    try {
      final response = await _api.post<Map<String, dynamic>>(
        '/invoices/$invoiceId/pay',
        data: {
          'amount': amount,
          'method': method,
          if (reference != null && reference.isNotEmpty) 'reference': reference,
        },
      );
      final body = response.data!;
      final invoice = Invoice.fromJson(body['invoice'] as Map<String, dynamic>);
      final change = (body['change'] as num? ?? 0).toDouble();

      state = state.copyWith(status: InvoiceStatus.success, invoice: invoice);
      ref.invalidate(invoiceListProvider); // list statuses changed
      return PaymentResult.success(change);
    } catch (e) {
      // Keep showing the invoice; the caller reports the error to the cashier.
      state = state.copyWith(status: InvoiceStatus.success);
      return PaymentResult.failure(errorMessage(e));
    }
  }

  Future<String?> getPrintUrl(String invoiceId) async {
    try {
      final response = await _api
          .get<Map<String, dynamic>>('/invoices/$invoiceId/print-url');
      return response.data?['url'] as String?;
    } catch (_) {
      return null;
    }
  }
}

// ── Provider ──────────────────────────────────────────────────────────────────

final invoiceControllerProvider =
    NotifierProvider<InvoiceController, InvoiceState>(InvoiceController.new);
