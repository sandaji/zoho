import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../widgets/app_shell.dart';

double _num(dynamic v) => v is num ? v.toDouble() : (double.tryParse('$v') ?? 0);

String _kes(double amount) => 'KSh ${NumberFormat('#,##0.00').format(amount)}';

/// Read-only view of a sales document (invoice, credit note, quote or draft),
/// loaded from `GET /sales-documents/documents/:id`.
///
/// Payments are recorded by finance, and credit notes are raised from the POS
/// transactions list, so this screen has no actions beyond going back.
class InvoiceViewScreen extends ConsumerStatefulWidget {
  final String invoiceId;
  const InvoiceViewScreen({super.key, required this.invoiceId});

  @override
  ConsumerState<InvoiceViewScreen> createState() => _InvoiceViewScreenState();
}

class _InvoiceViewScreenState extends ConsumerState<InvoiceViewScreen> {
  Map<String, dynamic>? _doc;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _load();
    });
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ref
          .read(apiClientProvider)
          .get<dynamic>('/sales-documents/documents/${widget.invoiceId}');
      final data = res.data;
      if (!mounted) return;
      setState(() {
        _doc = data is Map<String, dynamic> ? data : null;
        _error = _doc == null ? 'Document not found' : null;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = errorMessage(e);
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final doc = _doc;
    final title = doc == null ? 'Invoice' : '${doc['documentId'] ?? 'Invoice'}';

    return AppShell(
      title: title,
      actions: [
        IconButton(
          icon: const Icon(Icons.arrow_back),
          tooltip: 'Back to transactions',
          onPressed: () => context.go('/pos/transactions'),
        ),
      ],
      child: _loading
          ? const Center(child: CircularProgressIndicator())
          : doc == null
          ? Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(_error ?? 'Document not found'),
                  const SizedBox(height: 8),
                  FilledButton.tonal(
                    onPressed: _load,
                    child: const Text('Retry'),
                  ),
                ],
              ),
            )
          : _body(context, doc),
    );
  }

  Widget _body(BuildContext context, Map<String, dynamic> doc) {
    final theme = Theme.of(context);
    final cust = doc['customer'];
    final pending = doc['pendingApproval'];
    final items = (doc['items'] as List? ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();
    final issued = DateTime.tryParse('${doc['issueDate'] ?? ''}');
    final due = DateTime.tryParse('${doc['dueDate'] ?? ''}');
    final fmt = DateFormat('dd MMM yyyy');
    final total = _num(doc['total']);
    final balance = _num(doc['balance']);
    final discount = _num(doc['discount']);
    final tax = _num(doc['tax']);
    final subtotal = _num(doc['subtotal']);
    final notes = doc['notes']?.toString();

    Widget info(String label, String value) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        children: [
          SizedBox(
            width: 100,
            child: Text(
              label,
              style: const TextStyle(fontWeight: FontWeight.w500),
            ),
          ),
          Expanded(child: Text(value)),
        ],
      ),
    );

    Widget totalRow(String label, double amount, {bool bold = false}) {
      final style = bold
          ? theme.textTheme.bodyMedium!.copyWith(fontWeight: FontWeight.bold)
          : theme.textTheme.bodyMedium;
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(label, style: style),
            Text(_kes(amount), style: style),
          ],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  info('Type', '${doc['type'] ?? ''}'),
                  info('Status', '${doc['status'] ?? ''}'),
                  if (pending is Map && pending['label'] != null)
                    info('Approval', '${pending['label']}'),
                  info(
                    'Customer',
                    cust is Map && cust['name'] != null
                        ? '${cust['name']}'
                        : 'Counter Customer',
                  ),
                  if (issued != null) info('Date', fmt.format(issued)),
                  if (due != null) info('Due', fmt.format(due)),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Text('Items', style: theme.textTheme.titleMedium),
          const SizedBox(height: 6),
          for (final it in items)
            ListTile(
              dense: true,
              title: Text(
                '${(it['product'] is Map ? (it['product'] as Map)['name'] : null) ?? it['description'] ?? ''}',
              ),
              subtitle: Text(
                '${_num(it['quantity']).toStringAsFixed(0)} × ${_kes(_num(it['unitPrice']))}',
              ),
              trailing: Text(
                _kes(
                  _num(it['quantity']) * _num(it['unitPrice']) -
                      _num(it['discount']),
                ),
              ),
            ),
          const Divider(),
          if (subtotal > 0) totalRow('Subtotal', subtotal),
          if (tax > 0) totalRow('Tax', tax),
          if (discount > 0) totalRow('Discount', -discount),
          const Divider(),
          totalRow('Total', total, bold: true),
          if (doc['type'] == 'INVOICE') ...[
            totalRow('Paid', total - balance),
            totalRow('Balance', balance, bold: true),
          ],
          if (notes != null && notes.isNotEmpty) ...[
            const SizedBox(height: 24),
            Text('Notes', style: theme.textTheme.titleSmall),
            const SizedBox(height: 4),
            Text(notes),
          ],
        ],
      ),
    );
  }
}
