import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../models/credit_note.dart';

// ── State ─────────────────────────────────────────────────────────────────────

enum CreditNoteStatus { idle, loading, success, error }

class CreditNoteState {
  final CreditNoteStatus status;
  final List<CreditNote> creditNotes;
  final String? errorMessage;

  const CreditNoteState({
    this.status = CreditNoteStatus.idle,
    this.creditNotes = const [],
    this.errorMessage,
  });

  CreditNoteState copyWith({
    CreditNoteStatus? status,
    List<CreditNote>? creditNotes,
    String? errorMessage,
  }) =>
      CreditNoteState(
        status: status ?? this.status,
        creditNotes: creditNotes ?? this.creditNotes,
        errorMessage: errorMessage,
      );
}

// ── Controller ────────────────────────────────────────────────────────────────

class CreditNoteController extends Notifier<CreditNoteState> {
  @override
  CreditNoteState build() => const CreditNoteState();

  ApiClient get _api => ref.read(apiClientProvider);

  Future<bool> issueCreditNote({
    required String invoiceId,
    required String reason,
    required List<Map<String, dynamic>> items,
    double? customAmount,
  }) async {
    state = state.copyWith(status: CreditNoteStatus.loading, errorMessage: null);
    try {
      final payload = <String, dynamic>{
        'invoice_id': invoiceId,
        'reason': reason,
        if (items.isNotEmpty) 'items': items,
        'amount': ?customAmount,
      };
      await _api.post('/credit-notes', data: payload);
      state = state.copyWith(status: CreditNoteStatus.success);
      return true;
    } catch (e) {
      state = state.copyWith(
          status: CreditNoteStatus.error, errorMessage: e.toString());
      return false;
    }
  }

  Future<void> loadForInvoice(String invoiceId) async {
    state = state.copyWith(status: CreditNoteStatus.loading, errorMessage: null);
    try {
      final response = await _api.get<List<dynamic>>(
        '/credit-notes',
        params: {'invoice_id': invoiceId},
      );
      final list = (response.data as List)
          .map((e) => CreditNote.fromJson(e as Map<String, dynamic>))
          .toList();
      state =
          state.copyWith(status: CreditNoteStatus.success, creditNotes: list);
    } catch (e) {
      state = state.copyWith(
          status: CreditNoteStatus.error, errorMessage: e.toString());
    }
  }

  void reset() => state = const CreditNoteState();
}

// ── Provider ──────────────────────────────────────────────────────────────────

final creditNoteControllerProvider =
    NotifierProvider<CreditNoteController, CreditNoteState>(
        CreditNoteController.new);
