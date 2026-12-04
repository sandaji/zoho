import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../core/config.dart';
import '../models/invoice.dart';

/// Scrollable receipt preview rendered as a widget.
/// Typically shown inside a [DraggableScrollableSheet].
class ReceiptPreview extends StatelessWidget {
  final Invoice invoice;
  final ScrollController? scrollController;

  const ReceiptPreview({
    super.key,
    required this.invoice,
    this.scrollController,
  });

  @override
  Widget build(BuildContext context) {
    final dateFmt = DateFormat('dd/MM/yyyy HH:mm');

    return Scaffold(
      appBar: AppBar(
        title: const Text('Receipt Preview'),
        actions: [
          IconButton(
            icon: const Icon(Icons.print_outlined),
            tooltip: 'Print',
            onPressed: () => _onPrint(context),
          ),
        ],
      ),
      body: SingleChildScrollView(
        controller: scrollController,
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
        child: _ReceiptBody(invoice: invoice, dateFmt: dateFmt),
      ),
    );
  }

  void _onPrint(BuildContext context) {
    // TODO: integrate with esc_pos_utils_plus for thermal printing.
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Sending to printer…')),
    );
  }
}

// ── Receipt body ──────────────────────────────────────────────────────────────

class _ReceiptBody extends StatelessWidget {
  final Invoice invoice;
  final DateFormat dateFmt;

  const _ReceiptBody({required this.invoice, required this.dateFmt});

  @override
  Widget build(BuildContext context) {
    final mono = const TextStyle(fontFamily: 'monospace', fontSize: 13);
    final bold =
        const TextStyle(fontFamily: 'monospace', fontSize: 13, fontWeight: FontWeight.bold);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // Header
        const Text(
          'RECEIPT',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 4),
        Text(
          invoice.displayNumber,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 13),
        ),
        Text(
          dateFmt.format(invoice.createdAt),
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 11, color: Colors.grey),
        ),
        if (invoice.customerName != null) ...[
          const SizedBox(height: 4),
          Text(
            'Customer: ${invoice.customerName}',
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 12),
          ),
        ],

        const SizedBox(height: 12),
        const Divider(thickness: 1),

        // Line items
        ...invoice.items.map(
          (item) => Padding(
            padding: const EdgeInsets.symmetric(vertical: 3),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    '${item.name}\n  ${item.qty} × ${AppConfig.currencySymbol} ${item.unitPrice.toStringAsFixed(2)}',
                    style: mono,
                  ),
                ),
                Text(
                  '${AppConfig.currencySymbol} ${item.lineTotal.toStringAsFixed(2)}',
                  style: mono,
                ),
              ],
            ),
          ),
        ),

        const Divider(thickness: 1),

        // Totals
        _ReceiptRow('Subtotal',
            '${AppConfig.currencySymbol} ${invoice.subtotal.toStringAsFixed(2)}',
            style: mono),
        if (invoice.taxAmount > 0)
          _ReceiptRow(
              'Tax (${invoice.taxRate.toStringAsFixed(0)}%)',
              '${AppConfig.currencySymbol} ${invoice.taxAmount.toStringAsFixed(2)}',
              style: mono),
        if (invoice.discountAmount > 0)
          _ReceiptRow(
              'Discount',
              '- ${AppConfig.currencySymbol} ${invoice.discountAmount.toStringAsFixed(2)}',
              style: mono),

        const Divider(thickness: 1),

        _ReceiptRow(
            'TOTAL',
            '${AppConfig.currencySymbol} ${invoice.total.toStringAsFixed(2)}',
            style: bold),

        if (invoice.amountPaid > 0) ...[
          _ReceiptRow(
              'PAID',
              '${AppConfig.currencySymbol} ${invoice.amountPaid.toStringAsFixed(2)}',
              style: mono),
          _ReceiptRow(
              'CHANGE',
              '${AppConfig.currencySymbol} ${(invoice.amountPaid - invoice.total).clamp(0, double.infinity).toStringAsFixed(2)}',
              style: bold),
        ],

        const SizedBox(height: 16),

        // Footer
        const Text(
          'Thank you for your business!',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 12, fontStyle: FontStyle.italic),
        ),
      ],
    );
  }
}

class _ReceiptRow extends StatelessWidget {
  final String label;
  final String value;
  final TextStyle? style;

  const _ReceiptRow(this.label, this.value, {this.style});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: style),
          Text(value, style: style),
        ],
      ),
    );
  }
}
