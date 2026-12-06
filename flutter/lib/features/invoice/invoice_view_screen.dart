import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../core/config.dart';
import '../../models/invoice.dart';
import '../../widgets/app_shell.dart';
import '../../widgets/document_status_badge.dart';
import '../../widgets/numpad.dart';
import '../../widgets/receipt_preview.dart';
import 'invoice_controller.dart';

/// Immutable read-only view of a finalised invoice.
class InvoiceViewScreen extends ConsumerStatefulWidget {
  final String invoiceId;
  const InvoiceViewScreen({super.key, required this.invoiceId});

  @override
  ConsumerState<InvoiceViewScreen> createState() => _InvoiceViewScreenState();
}

class _InvoiceViewScreenState extends ConsumerState<InvoiceViewScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref
          .read(invoiceControllerProvider.notifier)
          .loadInvoice(widget.invoiceId);
    });
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(invoiceControllerProvider);

    if (state.status == InvoiceStatus.loading && state.invoice == null) {
      return const AppShell(
        title: 'Invoice',
        child: Center(child: CircularProgressIndicator()),
      );
    }

    if (state.invoice == null) {
      return AppShell(
        title: 'Invoice',
        child: Center(
          child: Text(state.errorMessage ?? 'Invoice not found'),
        ),
      );
    }

    final invoice = state.invoice!;
    final dateFormat = DateFormat('dd MMM yyyy, HH:mm');

    return AppShell(
      title: invoice.displayNumber,
      actions: [
        DocumentStatusBadge(status: invoice.status),
        const SizedBox(width: 8),
        if (invoice.status == 'paid' || invoice.status == 'verified')
          IconButton(
            icon: const Icon(Icons.assignment_return_outlined),
            tooltip: 'Issue Credit Note',
            onPressed: () => context.push('/credit-notes/${invoice.id}/new'),
          ),
        IconButton(
          icon: const Icon(Icons.print_outlined),
          tooltip: 'Print',
          onPressed: () => _showReceiptPreview(context, invoice),
        ),
      ],
      bottomNavigationBar: _buildActionBar(context, invoice),
      child: RefreshIndicator(
        onRefresh: () => ref
            .read(invoiceControllerProvider.notifier)
            .loadInvoice(invoice.id),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            // Header card
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _InfoRow('Customer', invoice.customerName ?? 'Walk-in'),
                    _InfoRow('Date', dateFormat.format(invoice.createdAt)),
                    if (invoice.dueDate != null)
                      _InfoRow('Due', dateFormat.format(invoice.dueDate!)),
                    _InfoRow('Status', invoice.status),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),

            // Line items
            Text('Items',
                style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 6),
            ...invoice.items.map((item) => ListTile(
                  dense: true,
                  title: Text(item.name),
                  subtitle: Text('${item.qty} × KSh ${item.unitPrice.toStringAsFixed(2)}'),
                  trailing: Text(
                    'KSh ${(item.qty * item.unitPrice).toStringAsFixed(2)}',
                    style: Theme.of(context).textTheme.bodyMedium,
                  ),
                )),
            const Divider(),

            // Totals
            _TotalRow('Subtotal', invoice.subtotal),
            if (invoice.taxAmount > 0)
              _TotalRow('Tax (${invoice.taxRate}%)', invoice.taxAmount),
            if (invoice.discountAmount > 0)
              _TotalRow('Discount', -invoice.discountAmount),
            const Divider(),
            _TotalRow('Total', invoice.total, bold: true),
            if (invoice.amountPaid > 0) ...[
              _TotalRow('Paid', invoice.amountPaid),
              _TotalRow('Balance', invoice.total - invoice.amountPaid,
                  bold: true),
            ],

            const SizedBox(height: 24),

            // Notes
            if (invoice.notes != null && invoice.notes!.isNotEmpty) ...[
              Text('Notes',
                  style: Theme.of(context).textTheme.titleSmall),
              const SizedBox(height: 4),
              Text(invoice.notes!),
            ],

            // Offline warning
            if (state.errorMessage != null)
              Padding(
                padding: const EdgeInsets.only(top: 16),
                child: Text(
                  state.errorMessage!,
                  style: TextStyle(
                      color: Theme.of(context).colorScheme.error,
                      fontSize: 12),
                  textAlign: TextAlign.center,
                ),
              ),
          ],
        ),
      ),
    );
  }

  /// The next step in the invoice lifecycle (draft -> verified -> paid).
  Widget? _buildActionBar(BuildContext context, Invoice invoice) {
    final loading = ref.watch(
      invoiceControllerProvider.select((s) => s.status == InvoiceStatus.loading),
    );

    Widget? button;
    switch (invoice.status) {
      case 'draft':
        button = FilledButton.icon(
          icon: const Icon(Icons.fact_check_outlined),
          label: const Text('Verify stock'),
          onPressed: loading
              ? null
              : () => context.push('/invoices/${invoice.id}/verify'),
        );
      case 'verified':
      case 'partially_paid':
        button = FilledButton.icon(
          icon: const Icon(Icons.payments_outlined),
          label: Text(
            'Take payment  ·  ${AppConfig.currencySymbol} '
            '${invoice.balance.toStringAsFixed(AppConfig.currencyDecimalPlaces)}',
          ),
          onPressed: loading ? null : () => _collectPayment(invoice),
        );
    }
    if (button == null) return null;

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: SizedBox(width: double.infinity, child: button),
      ),
    );
  }

  Future<void> _collectPayment(Invoice invoice) async {
    final input = await showModalBottomSheet<_PaymentInput>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _PaymentSheet(balance: invoice.balance),
    );
    if (input == null || !mounted) return;

    final result =
        await ref.read(invoiceControllerProvider.notifier).payInvoice(
              invoiceId: invoice.id,
              amount: input.amount,
              method: input.method,
              reference: input.reference,
            );
    if (!mounted) return;

    final messenger = ScaffoldMessenger.of(context);
    if (result.error != null) {
      messenger.showSnackBar(
        SnackBar(
          content: Text('Payment failed: ${result.error}'),
          backgroundColor: Theme.of(context).colorScheme.error,
        ),
      );
      return;
    }
    messenger.showSnackBar(
      SnackBar(
        content: Text(
          result.change > 0
              ? 'Payment recorded. Change: ${AppConfig.currencySymbol} '
                  '${result.change.toStringAsFixed(AppConfig.currencyDecimalPlaces)}'
              : 'Payment recorded',
        ),
      ),
    );
  }

  void _showReceiptPreview(BuildContext context, Invoice invoice) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      builder: (_) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.85,
        builder: (_, ctrl) => ReceiptPreview(
          invoice: invoice,
          scrollController: ctrl,
        ),
      ),
    );
  }
}

// ── Helper widgets ────────────────────────────────────────────────────────────

// ── Payment sheet ───────────────────────────────────────────────────────────────

class _PaymentInput {
  final double amount;
  final String method; // CASH | MPESA | CARD
  final String? reference;
  const _PaymentInput(this.amount, this.method, this.reference);
}

/// Pick a payment method and enter the amount received. Pops a
/// [_PaymentInput], or null if dismissed.
class _PaymentSheet extends StatefulWidget {
  final double balance;
  const _PaymentSheet({required this.balance});

  @override
  State<_PaymentSheet> createState() => _PaymentSheetState();
}

class _PaymentSheetState extends State<_PaymentSheet> {
  String _method = 'CASH';
  final _refCtrl = TextEditingController();

  @override
  void dispose() {
    _refCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final dp = AppConfig.currencyDecimalPlaces;

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
              child: Text(
                'Balance due: ${AppConfig.currencySymbol} '
                '${widget.balance.toStringAsFixed(dp)}',
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: SegmentedButton<String>(
                segments: const [
                  ButtonSegment(
                      value: 'CASH',
                      label: Text('Cash'),
                      icon: Icon(Icons.payments_outlined)),
                  ButtonSegment(
                      value: 'MPESA',
                      label: Text('M-Pesa'),
                      icon: Icon(Icons.phone_android)),
                  ButtonSegment(
                      value: 'CARD',
                      label: Text('Card'),
                      icon: Icon(Icons.credit_card)),
                ],
                selected: {_method},
                onSelectionChanged: (s) => setState(() => _method = s.first),
              ),
            ),
            if (_method != 'CASH')
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                child: TextField(
                  controller: _refCtrl,
                  decoration: InputDecoration(
                    labelText: _method == 'MPESA'
                        ? 'M-Pesa transaction code'
                        : 'Card slip / reference',
                    isDense: true,
                  ),
                ),
              ),
            Numpad(
              initialValue: widget.balance,
              label: 'Amount received',
              onConfirm: (value) {
                if (value <= 0) return;
                if (_method != 'CASH' && value > widget.balance + 0.005) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text('Amount exceeds the balance due'),
                    ),
                  );
                  return;
                }
                Navigator.pop(
                  context,
                  _PaymentInput(value, _method, _refCtrl.text.trim()),
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  final String label;
  final String value;
  const _InfoRow(this.label, this.value);

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        children: [
          SizedBox(
            width: 90,
            child: Text(label,
                style: const TextStyle(fontWeight: FontWeight.w500)),
          ),
          Expanded(child: Text(value)),
        ],
      ),
    );
  }
}

class _TotalRow extends StatelessWidget {
  final String label;
  final double amount;
  final bool bold;
  const _TotalRow(this.label, this.amount, {this.bold = false});

  @override
  Widget build(BuildContext context) {
    final style = bold
        ? Theme.of(context)
            .textTheme
            .bodyMedium!
            .copyWith(fontWeight: FontWeight.bold)
        : Theme.of(context).textTheme.bodyMedium;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: style),
          Text(
            '${AppConfig.currencySymbol} ${amount.toStringAsFixed(AppConfig.currencyDecimalPlaces)}',
            style: style,
          ),
        ],
      ),
    );
  }
}
