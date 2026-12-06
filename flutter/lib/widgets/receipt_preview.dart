import 'dart:io';

import 'package:esc_pos_utils_plus/esc_pos_utils_plus.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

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

  Future<void> _onPrint(BuildContext context) async {
    final address = await showDialog<_PrinterAddress>(
      context: context,
      builder: (dialogContext) => const _PrinterAddressDialog(),
    );
    if (address == null || !context.mounted) return;

    ScaffoldMessenger.of(context)
        .showSnackBar(const SnackBar(content: Text('Generating receipt…')));

    try {
      final bytes = await buildThermalReceiptBytes(invoice);
      final socket = await Socket.connect(
        address.host,
        address.port,
        timeout: const Duration(seconds: 10),
      );
      socket.add(bytes);
      await socket.flush();
      await socket.close();

      if (!context.mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Receipt sent to printer')));
    } on SocketException catch (error) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Printer connection failed: ${error.message}'),
          backgroundColor: Theme.of(context).colorScheme.error,
        ),
      );
    } catch (error) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Could not print receipt: $error'),
          backgroundColor: Theme.of(context).colorScheme.error,
        ),
      );
    }
  }
}

class _PrinterAddress {
  final String host;
  final int port;

  const _PrinterAddress(this.host, this.port);
}

class _PrinterAddressDialog extends StatefulWidget {
  const _PrinterAddressDialog();

  @override
  State<_PrinterAddressDialog> createState() => _PrinterAddressDialogState();
}

class _PrinterAddressDialogState extends State<_PrinterAddressDialog> {
  final _formKey = GlobalKey<FormState>();
  final _hostController = TextEditingController();
  final _portController = TextEditingController(text: '9100');

  @override
  void dispose() {
    _hostController.dispose();
    _portController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Network thermal printer'),
      content: Form(
        key: _formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextFormField(
              controller: _hostController,
              autofocus: true,
              decoration: const InputDecoration(
                labelText: 'Printer IP address',
                hintText: '192.168.1.100',
              ),
              validator: (value) {
                if (value == null || value.trim().isEmpty) {
                  return 'Enter the printer IP address';
                }
                return null;
              },
            ),
            TextFormField(
              controller: _portController,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Port'),
              validator: (value) {
                final port = int.tryParse(value?.trim() ?? '');
                if (port == null || port < 1 || port > 65535) {
                  return 'Enter a valid port';
                }
                return null;
              },
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () {
            if (!_formKey.currentState!.validate()) return;
            Navigator.of(context).pop(
              _PrinterAddress(
                _hostController.text.trim(),
                int.parse(_portController.text.trim()),
              ),
            );
          },
          child: const Text('Print'),
        ),
      ],
    );
  }
}

Future<List<int>> buildThermalReceiptBytes(Invoice invoice) async {
  final profile = await CapabilityProfile.load();
  final generator = Generator(PaperSize.mm80, profile);
  final bytes = <int>[...generator.reset()];

  bytes.addAll(
    generator.text(
      'RECEIPT',
      styles: const PosStyles(
        align: PosAlign.center,
        bold: true,
        height: PosTextSize.size2,
        width: PosTextSize.size2,
      ),
    ),
  );
  bytes.addAll(
    generator.text(
      invoice.displayNumber,
      styles: const PosStyles(align: PosAlign.center, bold: true),
    ),
  );
  bytes.addAll(
    generator.text(
      DateFormat('dd/MM/yyyy HH:mm').format(invoice.createdAt),
      styles: const PosStyles(align: PosAlign.center),
    ),
  );
  if (invoice.customerName != null) {
    bytes.addAll(
      generator.text(
        'Customer: ${invoice.customerName}',
        styles: const PosStyles(align: PosAlign.center),
      ),
    );
  }

  bytes.addAll(
    generator.text(
      '--------------------------------',
      styles: const PosStyles(align: PosAlign.center),
    ),
  );

  for (final item in invoice.items) {
    bytes.addAll(
      generator.row([
        PosColumn(text: item.name, width: 8, styles: const PosStyles()),
        PosColumn(
          text:
              '${AppConfig.currencySymbol} ${item.lineTotal.toStringAsFixed(2)}',
          width: 4,
          styles: const PosStyles(align: PosAlign.right),
        ),
      ]),
    );
    bytes.addAll(
      generator.text(
        '  ${item.qty} x ${AppConfig.currencySymbol} ${item.unitPrice.toStringAsFixed(2)}',
        styles: const PosStyles(fontType: PosFontType.fontB),
      ),
    );
  }

  bytes.addAll(
    generator.text(
      '--------------------------------',
      styles: const PosStyles(align: PosAlign.center),
    ),
  );
  bytes.addAll(
    generator.row([
      PosColumn(text: 'Subtotal', width: 7),
      PosColumn(
        text:
            '${AppConfig.currencySymbol} ${invoice.subtotal.toStringAsFixed(2)}',
        width: 5,
        styles: const PosStyles(align: PosAlign.right),
      ),
    ]),
  );
  if (invoice.taxAmount > 0) {
    bytes.addAll(
      generator.row([
        PosColumn(
          text: 'Tax (${invoice.taxRate.toStringAsFixed(0)}%)',
          width: 7,
        ),
        PosColumn(
          text:
              '${AppConfig.currencySymbol} ${invoice.taxAmount.toStringAsFixed(2)}',
          width: 5,
          styles: const PosStyles(align: PosAlign.right),
        ),
      ]),
    );
  }
  if (invoice.discountAmount > 0) {
    bytes.addAll(
      generator.row([
        PosColumn(text: 'Discount', width: 7),
        PosColumn(
          text:
              '- ${AppConfig.currencySymbol} ${invoice.discountAmount.toStringAsFixed(2)}',
          width: 5,
          styles: const PosStyles(align: PosAlign.right),
        ),
      ]),
    );
  }

  bytes.addAll(
    generator.text(
      '--------------------------------',
      styles: const PosStyles(align: PosAlign.center),
    ),
  );
  bytes.addAll(
    generator.row([
      PosColumn(
        text: 'TOTAL',
        width: 7,
        styles: const PosStyles(bold: true, height: PosTextSize.size2),
      ),
      PosColumn(
        text: '${AppConfig.currencySymbol} ${invoice.total.toStringAsFixed(2)}',
        width: 5,
        styles: const PosStyles(
          align: PosAlign.right,
          bold: true,
          height: PosTextSize.size2,
        ),
      ),
    ]),
  );
  if (invoice.amountPaid > 0) {
    bytes.addAll(
      generator.row([
        PosColumn(text: 'PAID', width: 7),
        PosColumn(
          text:
              '${AppConfig.currencySymbol} ${invoice.amountPaid.toStringAsFixed(2)}',
          width: 5,
          styles: const PosStyles(align: PosAlign.right),
        ),
      ]),
    );
    bytes.addAll(
      generator.row([
        PosColumn(
          text: 'CHANGE',
          width: 7,
          styles: const PosStyles(bold: true),
        ),
        PosColumn(
          text:
              '${AppConfig.currencySymbol} ${(invoice.amountPaid - invoice.total).clamp(0, double.infinity).toStringAsFixed(2)}',
          width: 5,
          styles: const PosStyles(align: PosAlign.right, bold: true),
        ),
      ]),
    );
  }

  if (invoice.notes != null && invoice.notes!.trim().isNotEmpty) {
    bytes.addAll(
      generator.text(
        invoice.notes!,
        styles: const PosStyles(align: PosAlign.center),
      ),
    );
  }
  bytes.addAll(generator.feed(1));
  bytes.addAll(
    generator.text(
      'Thank you for your business!',
      styles: const PosStyles(align: PosAlign.center),
    ),
  );
  bytes.addAll(generator.cut());

  return bytes;
}

// ── Receipt body ──────────────────────────────────────────────────────────────

class _ReceiptBody extends StatelessWidget {
  final Invoice invoice;
  final DateFormat dateFmt;

  const _ReceiptBody({required this.invoice, required this.dateFmt});

  @override
  Widget build(BuildContext context) {
    final mono = const TextStyle(fontFamily: 'monospace', fontSize: 13);
    final bold = const TextStyle(
      fontFamily: 'monospace',
      fontSize: 13,
      fontWeight: FontWeight.bold,
    );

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
        _ReceiptRow(
          'Subtotal',
          '${AppConfig.currencySymbol} ${invoice.subtotal.toStringAsFixed(2)}',
          style: mono,
        ),
        if (invoice.taxAmount > 0)
          _ReceiptRow(
            'Tax (${invoice.taxRate.toStringAsFixed(0)}%)',
            '${AppConfig.currencySymbol} ${invoice.taxAmount.toStringAsFixed(2)}',
            style: mono,
          ),
        if (invoice.discountAmount > 0)
          _ReceiptRow(
            'Discount',
            '- ${AppConfig.currencySymbol} ${invoice.discountAmount.toStringAsFixed(2)}',
            style: mono,
          ),

        const Divider(thickness: 1),

        _ReceiptRow(
          'TOTAL',
          '${AppConfig.currencySymbol} ${invoice.total.toStringAsFixed(2)}',
          style: bold,
        ),

        if (invoice.amountPaid > 0) ...[
          _ReceiptRow(
            'PAID',
            '${AppConfig.currencySymbol} ${invoice.amountPaid.toStringAsFixed(2)}',
            style: mono,
          ),
          _ReceiptRow(
            'CHANGE',
            '${AppConfig.currencySymbol} ${(invoice.amountPaid - invoice.total).clamp(0, double.infinity).toStringAsFixed(2)}',
            style: bold,
          ),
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
