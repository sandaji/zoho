import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';

/// Matches web POS's `POSMpesaStk`: sends an M-Pesa STK push request to the
/// customer's phone, polls until completed/failed, and reports the receipt code
/// so the payment reference is auto-filled and confirmed.
class MpesaStkPanel extends ConsumerStatefulWidget {
  /// Amount to request (whole shillings).
  final double amount;
  final String? defaultPhone;
  final ValueChanged<String> onPaid;
  final VoidCallback onReset;

  const MpesaStkPanel({
    super.key,
    required this.amount,
    this.defaultPhone,
    required this.onPaid,
    required this.onReset,
  });

  @override
  ConsumerState<MpesaStkPanel> createState() => _MpesaStkPanelState();
}

class _MpesaStkPanelState extends ConsumerState<MpesaStkPanel> {
  late final TextEditingController _phoneCtrl;
  Timer? _pollTimer;
  DateTime? _startedAt;
  String? _requestId;
  String? _status;
  String? _receiptNumber;
  String? _resultDesc;
  String? _error;
  bool _busy = false;
  bool _paidReported = false;
  bool? _configured;

  @override
  void initState() {
    super.initState();
    _phoneCtrl = TextEditingController(text: widget.defaultPhone ?? '');
    _checkStatus();
  }

  @override
  void didUpdateWidget(covariant MpesaStkPanel oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.defaultPhone != widget.defaultPhone) {
      _phoneCtrl.text = widget.defaultPhone ?? '';
    }
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _phoneCtrl.dispose();
    super.dispose();
  }

  Future<void> _checkStatus() async {
    try {
      final res = await ref.read(apiClientProvider).get<dynamic>('/mpesa/status');
      final data = res.data;
      if (!mounted) return;
      if (data is Map && data['configured'] is bool) {
        setState(() => _configured = data['configured'] as bool);
      }
    } catch (_) {
      // Leave null if unreachable or unavailable.
    }
  }

  void _startPolling(String requestId) {
    _pollTimer?.cancel();
    _pollTimer = Timer.periodic(const Duration(seconds: 3), (_) async {
      if (!mounted || _status != 'PENDING') {
        _pollTimer?.cancel();
        return;
      }
      try {
        final waited = _startedAt == null
            ? Duration.zero
            : DateTime.now().difference(_startedAt!);
        final api = ref.read(apiClientProvider);
        final res = waited.inSeconds > 60
            ? await api.post<dynamic>('/mpesa/requests/$requestId/query')
            : await api.get<dynamic>('/mpesa/requests/$requestId');
        final data = res.data;
        if (!mounted || data is! Map<String, dynamic>) return;

        final nextStatus = data['status']?.toString();
        final receipt = data['receiptNumber']?.toString();
        final desc = data['resultDesc']?.toString();

        setState(() {
          _status = nextStatus;
          _receiptNumber = receipt;
          _resultDesc = desc;
        });

        if (nextStatus != 'PENDING') {
          _pollTimer?.cancel();
        }
        if (nextStatus == 'SUCCESS' &&
            receipt != null &&
            receipt.isNotEmpty &&
            !_paidReported) {
          _paidReported = true;
          widget.onPaid(receipt);
        }
      } catch (_) {
        // Keep polling on transient errors.
      }
    });
  }

  Future<void> _send() async {
    setState(() => _error = null);
    final whole = widget.amount.ceil();
    if (whole < 1) {
      setState(() => _error = 'Nothing to charge yet');
      return;
    }
    final phone = _phoneCtrl.text.trim();
    if (phone.isEmpty) return;

    setState(() => _busy = true);
    try {
      _paidReported = false;
      _pollTimer?.cancel();
      widget.onReset();

      final res = await ref.read(apiClientProvider).post<dynamic>(
        '/mpesa/stk',
        data: {
          'phone': phone,
          'amount': whole,
          'description': 'POS sale',
        },
      );
      final data = res.data;
      if (!mounted) return;
      if (data is Map<String, dynamic>) {
        final id = data['id']?.toString();
        final status = data['status']?.toString();
        setState(() {
          _requestId = id;
          _status = status;
          _receiptNumber = data['receiptNumber']?.toString();
          _resultDesc = data['resultDesc']?.toString();
          _startedAt = DateTime.now();
        });
        if (id != null && status == 'PENDING') {
          _startPolling(id);
        }
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = errorMessage(e));
      }
    } finally {
      if (mounted) {
        setState(() => _busy = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final pending = _status == 'PENDING';
    final paid = _status == 'SUCCESS';
    final failed = _status == 'FAILED' ||
        _status == 'CANCELLED' ||
        _status == 'TIMEOUT';

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: colors.surfaceContainerLow,
        border: Border.all(color: colors.outlineVariant),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 6,
            runSpacing: 4,
            children: [
              const Icon(Icons.smartphone, size: 16),
              Text(
                'Request M-Pesa payment',
                style: theme.textTheme.labelLarge?.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
              if (_configured == false)
                const Text(
                  '(not configured: enter the code by hand below)',
                  style: TextStyle(fontSize: 11, color: Color(0xFFFBBF24)),
                ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _phoneCtrl,
                  enabled: !pending && !paid,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(
                    hintText: '07XX XXX XXX',
                    isDense: true,
                  ),
                  onChanged: (_) => setState(() {}),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: (_busy ||
                        pending ||
                        paid ||
                        _configured == false ||
                        _phoneCtrl.text.trim().isEmpty)
                    ? null
                    : _send,
                style: FilledButton.styleFrom(
                  minimumSize: const Size(72, 42),
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                ),
                child: (_busy || pending)
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('Send'),
              ),
            ],
          ),
          if (pending) ...[
            const SizedBox(height: 8),
            Text(
              'Waiting for the customer to enter their PIN…',
              style: theme.textTheme.bodySmall?.copyWith(
                color: colors.onSurfaceVariant,
              ),
            ),
          ],
          if (paid && _receiptNumber != null) ...[
            const SizedBox(height: 8),
            Row(
              children: [
                const Icon(
                  Icons.check_circle_outline,
                  size: 16,
                  color: Color(0xFF34D399),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    'Paid. Receipt $_receiptNumber',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: const Color(0xFF34D399),
                    ),
                  ),
                ),
              ],
            ),
          ],
          if (failed) ...[
            const SizedBox(height: 8),
            Row(
              children: [
                Icon(Icons.cancel_outlined, size: 16, color: colors.error),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    '${_resultDesc ?? _status}. You can send it again.',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: colors.error,
                    ),
                  ),
                ),
              ],
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: 6),
            Text(
              _error!,
              style: theme.textTheme.bodySmall?.copyWith(color: colors.error),
            ),
          ],
          if (_requestId != null && !pending && !paid) ...[
            const SizedBox(height: 4),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: _send,
                child: const Text('Retry STK Push'),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
