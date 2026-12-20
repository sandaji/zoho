import 'dart:convert';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../core/local_db.dart';
import '../../models/quotation.dart';
import '../invoice/invoice_list_screen.dart' show invoiceListProvider;

// ── State ─────────────────────────────────────────────────────────────────────

enum QuotationStatus { idle, loading, success, error }

class QuotationState {
  final QuotationStatus status;
  final List<Quotation> quotations;
  final Quotation? selected;
  final String? errorMessage;

  const QuotationState({
    this.status = QuotationStatus.idle,
    this.quotations = const [],
    this.selected,
    this.errorMessage,
  });

  /// [selected] and [errorMessage] can be cleared: pass `clearSelected: true`
  /// for the former; the latter is reset whenever it isn't passed.
  QuotationState copyWith({
    QuotationStatus? status,
    List<Quotation>? quotations,
    Quotation? selected,
    bool clearSelected = false,
    String? errorMessage,
  }) =>
      QuotationState(
        status: status ?? this.status,
        quotations: quotations ?? this.quotations,
        selected: clearSelected ? null : (selected ?? this.selected),
        errorMessage: errorMessage,
      );
}

// ── Controller ────────────────────────────────────────────────────────────────

class QuotationController extends Notifier<QuotationState> {
  @override
  QuotationState build() => const QuotationState();

  ApiClient get _api => ref.read(apiClientProvider);
  LocalDb get _db => ref.read(localDbProvider);

  /// The reason the last action failed. Screens read this instead of
  /// `state`, which only the notifier itself may use.
  String? get lastError => state.errorMessage;

  Future<void> loadQuotations({String? filter}) async {
    state = state.copyWith(status: QuotationStatus.loading, errorMessage: null);
    try {
      final response = await _api.get<List<dynamic>>(
        '/quotations',
        params: filter != null ? {'status': filter} : null,
      );
      final list = (response.data as List)
          .map((e) => Quotation.fromJson(e as Map<String, dynamic>))
          .toList();
      state = state.copyWith(status: QuotationStatus.success, quotations: list);
      await _cacheQuotations(list);
    } catch (_) {
      await _loadFromCache(filter);
    }
  }

  /// Keeps the offline copy fresh. A cache failure must never break the screen.
  Future<void> _cacheQuotations(List<Quotation> list) async {
    try {
      for (final q in list) {
        await _db.upsertQuotation(CachedQuotationsCompanion(
          id: Value(q.id),
          status: Value(q.status),
          payload: Value(jsonEncode(q.toJson())),
          updatedAt: Value(DateTime.now()),
        ));
      }
    } catch (_) {}
  }

  Future<void> _loadFromCache(String? filter) async {
    try {
      final rows = await _db.getQuotationsByStatus(filter ?? 'active');
      final list = rows.map((r) => Quotation.fromCache(r)).toList();
      state = state.copyWith(
        status: QuotationStatus.success,
        quotations: list,
        errorMessage: 'Showing cached data',
      );
    } catch (e) {
      state = state.copyWith(
        status: QuotationStatus.error,
        errorMessage: errorMessage(e),
      );
    }
  }

  Future<void> selectQuotation(String id) async {
    // Drop any previously selected quotation so a failed load can't leave
    // another quotation's data behind for the editor to pick up.
    state = state.copyWith(
      status: QuotationStatus.loading,
      clearSelected: true,
      errorMessage: null,
    );
    try {
      final response =
          await _api.get<Map<String, dynamic>>('/quotations/$id');
      final q = Quotation.fromJson(response.data!);
      state = state.copyWith(status: QuotationStatus.success, selected: q);
    } catch (e) {
      state = state.copyWith(
          status: QuotationStatus.error, errorMessage: errorMessage(e));
    }
  }

  Future<bool> createQuotation(Map<String, dynamic> payload) async {
    state = state.copyWith(status: QuotationStatus.loading, errorMessage: null);
    try {
      await _api.post('/quotations', data: payload);
      await loadQuotations();
      return true;
    } catch (e) {
      state = state.copyWith(
          status: QuotationStatus.error, errorMessage: errorMessage(e));
      return false;
    }
  }

  Future<bool> updateQuotation(String id, Map<String, dynamic> payload) async {
    state = state.copyWith(status: QuotationStatus.loading, errorMessage: null);
    try {
      await _api.put('/quotations/$id', data: payload);
      await loadQuotations();
      return true;
    } catch (e) {
      state = state.copyWith(
          status: QuotationStatus.error, errorMessage: errorMessage(e));
      return false;
    }
  }

  /// Converts an active quotation into a draft invoice and returns the new
  /// invoice's id, or null on failure (the reason is left in
  /// [QuotationState.errorMessage]).
  Future<String?> convertToInvoice(String id) async {
    state = state.copyWith(status: QuotationStatus.loading, errorMessage: null);
    try {
      final response =
          await _api.post<Map<String, dynamic>>('/quotations/$id/convert');
      final invoiceId = response.data?['id']?.toString();
      await loadQuotations();
      ref.invalidate(invoiceListProvider); // a new draft invoice exists
      return invoiceId;
    } catch (e) {
      state = state.copyWith(
          status: QuotationStatus.error, errorMessage: errorMessage(e));
      return null;
    }
  }

  Future<bool> deleteQuotation(String id) async {
    try {
      await _api.delete('/quotations/$id');
      state = state.copyWith(
        quotations: state.quotations.where((q) => q.id != id).toList(),
      );
      return true;
    } catch (e) {
      state = state.copyWith(
          status: QuotationStatus.error, errorMessage: errorMessage(e));
      return false;
    }
  }

  void clearSelected() => state = state.copyWith(clearSelected: true);
}

// ── Provider ──────────────────────────────────────────────────────────────────

final quotationControllerProvider =
    NotifierProvider<QuotationController, QuotationState>(
        QuotationController.new);
