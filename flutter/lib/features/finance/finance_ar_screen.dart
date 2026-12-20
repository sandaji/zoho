import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'finance_models.dart';

enum _ArFilter { all, overdue, unpaid }

class FinanceArScreen extends ConsumerStatefulWidget {
  const FinanceArScreen({super.key});

  @override
  ConsumerState<FinanceArScreen> createState() => _FinanceArScreenState();
}

class _FinanceArScreenState extends ConsumerState<FinanceArScreen> {
  final _searchCtrl = TextEditingController();
  _ArFilter _filter = _ArFilter.all;

  static final _currency = NumberFormat.currency(
    symbol: 'KES ',
    decimalDigits: 0,
  );
  static final _dateFmt = DateFormat('dd/MM/yyyy');

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  String _fmtDate(String raw) {
    final dt = DateTime.tryParse(raw);
    if (dt == null) return raw.isEmpty ? '-' : raw.split('T').first;
    return _dateFmt.format(dt);
  }

  Future<void> _openRecordPaymentPicker(List<ReceivableItem> allRows) async {
    final openRows =
        allRows.where((ar) => ar.status != 'paid' && ar.balance > 0).toList();
    final selected = await showDialog<ReceivableItem>(
      context: context,
      builder: (ctx) => _OpenInvoicePickerDialog(
        invoices: openRows,
        currency: _currency,
      ),
    );
    if (selected != null && mounted) {
      await _openPaymentDialog(selected);
    }
  }

  Future<void> _openPaymentDialog(ReceivableItem ar) async {
    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => _RecordArPaymentDialog(ar: ar, currency: _currency),
    );
    if (saved == true && mounted) {
      ref.invalidate(receivablesProvider);
      ref.invalidate(financialSummaryProvider);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Payment recorded successfully')),
      );
    }
  }

  Widget _buildStatusBadge(ReceivableItem ar) {
    Color bg;
    Color fg;
    String label;

    switch (ar.status) {
      case 'paid':
        bg = Colors.green.withValues(alpha: 0.16);
        fg = Colors.green.shade300;
        label = 'Paid';
        break;
      case 'partial':
        bg = Colors.blue.withValues(alpha: 0.16);
        fg = Colors.blue.shade300;
        label = 'Partial';
        break;
      case 'outstanding':
        if (ar.isOverdue) {
          bg = Colors.red.withValues(alpha: 0.16);
          fg = Colors.red.shade300;
          label = 'Overdue';
        } else {
          bg = Colors.amber.withValues(alpha: 0.16);
          fg = Colors.amber.shade300;
          label = 'Outstanding';
        }
        break;
      default:
        bg = Colors.grey.withValues(alpha: 0.16);
        fg = Colors.grey.shade300;
        label = ar.status;
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: TextStyle(color: fg, fontSize: 12, fontWeight: FontWeight.w600),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final arAsync = ref.watch(receivablesProvider);
    final allRows = arAsync.value ?? const <ReceivableItem>[];
    final colors = Theme.of(context).colorScheme;
    final query = _searchCtrl.text.trim().toLowerCase();

    final totalReceivable =
        allRows.fold<double>(0, (sum, ar) => sum + ar.balance);
    final overdueCount = allRows.where((ar) => ar.isOverdue).length;
    final paidCount = allRows.where((ar) => ar.status == 'paid').length;
    final collectionRate = allRows.isNotEmpty
        ? '${((paidCount / allRows.length) * 100).round()}%'
        : '—';

    return AppShell(
      title: 'Accounts Receivable',
      actions: [
        TextButton.icon(
          onPressed: allRows.isEmpty
              ? null
              : () => _openRecordPaymentPicker(allRows),
          icon: const Icon(Icons.add, size: 18),
          label: const Text('Record Payment'),
        ),
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(receivablesProvider),
        ),
      ],
      child: RefreshIndicator(
        onRefresh: () async => ref.invalidate(receivablesProvider),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'Accounts Receivable',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              'Track and manage customer invoices and expected payments.',
              style: TextStyle(color: colors.onSurfaceVariant),
            ),
            const SizedBox(height: 20),

            // 4 KPI Cards
            LayoutBuilder(
              builder: (context, constraints) {
                final cols = constraints.maxWidth >= 900
                    ? 4
                    : constraints.maxWidth >= 520
                        ? 2
                        : 1;
                const spacing = 12.0;
                final width =
                    (constraints.maxWidth - spacing * (cols - 1)) / cols;
                return Wrap(
                  spacing: spacing,
                  runSpacing: spacing,
                  children: [
                    _KpiCard(
                      width: width,
                      title: 'TOTAL OUTSTANDING',
                      value: _currency.format(totalReceivable),
                      subtitle: 'Across ${allRows.length} invoices',
                    ),
                    _KpiCard(
                      width: width,
                      title: 'OVERDUE',
                      value: '$overdueCount',
                      subtitle: 'Requires attention',
                      valueColor: overdueCount > 0 ? Colors.red.shade300 : null,
                    ),
                    _KpiCard(
                      width: width,
                      title: 'COLLECTION RATE',
                      value: collectionRate,
                      subtitle: 'Based on current invoices',
                    ),
                    _KpiCard(
                      width: width,
                      title: 'AVG. DAYS TO PAY',
                      value: '—',
                      subtitle: 'Avg. days data pending',
                    ),
                  ],
                );
              },
            ),
            const SizedBox(height: 20),

            // Search + Filter chips
            Wrap(
              spacing: 12,
              runSpacing: 12,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                SizedBox(
                  width: 340,
                  child: TextField(
                    controller: _searchCtrl,
                    onChanged: (_) => setState(() {}),
                    decoration: const InputDecoration(
                      hintText: 'Search invoices or customers...',
                      prefixIcon: Icon(Icons.search),
                      isDense: true,
                    ),
                  ),
                ),
                ChoiceChip(
                  label: const Text('All'),
                  selected: _filter == _ArFilter.all,
                  onSelected: (_) => setState(() => _filter = _ArFilter.all),
                ),
                ChoiceChip(
                  label: const Text('Overdue'),
                  selected: _filter == _ArFilter.overdue,
                  onSelected: (_) =>
                      setState(() => _filter = _ArFilter.overdue),
                ),
                ChoiceChip(
                  label: const Text('Unpaid'),
                  selected: _filter == _ArFilter.unpaid,
                  onSelected: (_) => setState(() => _filter = _ArFilter.unpaid),
                ),
              ],
            ),
            const SizedBox(height: 16),

            arAsync.when(
              loading: () => const Center(
                child: Padding(
                  padding: EdgeInsets.all(48),
                  child: CircularProgressIndicator(),
                ),
              ),
              error: (err, _) => Card(
                color: colors.errorContainer,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(
                    'Failed to load receivables: $err',
                    style: TextStyle(color: colors.onErrorContainer),
                  ),
                ),
              ),
              data: (rows) {
                final filtered = rows.where((ar) {
                  if (_filter == _ArFilter.overdue && !ar.isOverdue) {
                    return false;
                  }
                  if (_filter == _ArFilter.unpaid && ar.status == 'paid') {
                    return false;
                  }
                  if (query.isEmpty) return true;
                  return ar.invoiceNo.toLowerCase().contains(query) ||
                      ar.customerName.toLowerCase().contains(query);
                }).toList();

                return AppDataTable<ReceivableItem>(
                  rows: filtered,
                  emptyIcon: Icons.schedule_outlined,
                  emptyMessage: 'No open receivables found.',
                  columns: [
                    AppTableColumn(
                      label: 'Customer',
                      sortKey: (ar) => ar.customerName.toLowerCase(),
                      cellBuilder: (ar) => Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(
                            ar.customerName,
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          Text(
                            ar.customerEmail.isNotEmpty
                                ? ar.customerEmail
                                : 'No email',
                            style: TextStyle(
                              fontSize: 11,
                              color: colors.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                    AppTableColumn(
                      label: 'Invoice No',
                      sortKey: (ar) => ar.invoiceNo,
                      cellBuilder: (ar) => Text(
                        ar.invoiceNo,
                        style: TextStyle(
                          fontFamily: 'monospace',
                          fontWeight: FontWeight.w600,
                          color: colors.primary,
                        ),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Invoice Date',
                      sortKey: (ar) => ar.invoiceDate,
                      cellBuilder: (ar) => Text(_fmtDate(ar.invoiceDate)),
                    ),
                    AppTableColumn(
                      label: 'Due Date',
                      sortKey: (ar) => ar.dueDate,
                      cellBuilder: (ar) => Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (ar.isOverdue) ...[
                            Icon(
                              Icons.error_outline,
                              size: 14,
                              color: Colors.red.shade300,
                            ),
                            const SizedBox(width: 4),
                          ],
                          Text(_fmtDate(ar.dueDate)),
                        ],
                      ),
                    ),
                    AppTableColumn(
                      label: 'Amount',
                      numeric: true,
                      sortKey: (ar) => ar.totalAmount,
                      cellBuilder: (ar) => Text(_currency.format(ar.totalAmount)),
                    ),
                    AppTableColumn(
                      label: 'Balance',
                      numeric: true,
                      sortKey: (ar) => ar.balance,
                      cellBuilder: (ar) => Text(
                        _currency.format(ar.balance),
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Status',
                      sortKey: (ar) => ar.status,
                      cellBuilder: _buildStatusBadge,
                    ),
                    AppTableColumn(
                      label: 'Action',
                      cellBuilder: (ar) => ar.status == 'paid'
                          ? Text(
                              'Paid',
                              style: TextStyle(
                                fontSize: 12,
                                color: colors.onSurfaceVariant,
                              ),
                            )
                          : TextButton.icon(
                              onPressed: () => _openPaymentDialog(ar),
                              icon: const Icon(Icons.check_circle_outline,
                                  size: 16),
                              label: const Text('Pay'),
                            ),
                    ),
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}

class _KpiCard extends StatelessWidget {
  final double width;
  final String title;
  final String value;
  final String subtitle;
  final Color? valueColor;

  const _KpiCard({
    required this.width,
    required this.title,
    required this.value,
    required this.subtitle,
    this.valueColor,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return SizedBox(
      width: width,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: colors.onSurfaceVariant,
                      letterSpacing: 0.6,
                      fontWeight: FontWeight.w600,
                    ),
              ),
              const SizedBox(height: 8),
              Text(
                value,
                style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                      color: valueColor,
                    ),
              ),
              const SizedBox(height: 4),
              Text(
                subtitle,
                style: TextStyle(fontSize: 11, color: colors.onSurfaceVariant),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _OpenInvoicePickerDialog extends StatefulWidget {
  final List<ReceivableItem> invoices;
  final NumberFormat currency;

  const _OpenInvoicePickerDialog({
    required this.invoices,
    required this.currency,
  });

  @override
  State<_OpenInvoicePickerDialog> createState() =>
      _OpenInvoicePickerDialogState();
}

class _OpenInvoicePickerDialogState extends State<_OpenInvoicePickerDialog> {
  final _queryCtrl = TextEditingController();

  @override
  void dispose() {
    _queryCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final q = _queryCtrl.text.trim().toLowerCase();
    final filtered = widget.invoices.where((ar) {
      if (q.isEmpty) return true;
      return ar.invoiceNo.toLowerCase().contains(q) ||
          ar.customerName.toLowerCase().contains(q);
    }).toList();

    return AlertDialog(
      title: const Text('Record Customer Payment'),
      content: SizedBox(
        width: 420,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Choose the invoice the customer is paying.'),
            const SizedBox(height: 12),
            TextField(
              controller: _queryCtrl,
              autofocus: true,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(
                hintText: 'Search invoice or customer...',
                prefixIcon: Icon(Icons.search),
                isDense: true,
              ),
            ),
            const SizedBox(height: 12),
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 280),
              child: filtered.isEmpty
                  ? const Center(
                      child: Padding(
                        padding: EdgeInsets.all(24),
                        child: Text('No open invoices match.'),
                      ),
                    )
                  : ListView.separated(
                      shrinkWrap: true,
                      itemCount: filtered.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: (ctx, i) {
                        final ar = filtered[i];
                        return ListTile(
                          title: Text(
                            ar.customerName,
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          subtitle: Text(
                            ar.invoiceNo,
                            style: const TextStyle(fontFamily: 'monospace'),
                          ),
                          trailing: Text(
                            widget.currency.format(ar.balance),
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          onTap: () => Navigator.of(ctx).pop(ar),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
      ],
    );
  }
}

class _RecordArPaymentDialog extends ConsumerStatefulWidget {
  final ReceivableItem ar;
  final NumberFormat currency;

  const _RecordArPaymentDialog({
    required this.ar,
    required this.currency,
  });

  @override
  ConsumerState<_RecordArPaymentDialog> createState() =>
      _RecordArPaymentDialogState();
}

class _RecordArPaymentDialogState
    extends ConsumerState<_RecordArPaymentDialog> {
  late final TextEditingController _amountCtrl;
  final _refCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();
  String _method = 'bank_transfer';
  bool _submitting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _amountCtrl =
        TextEditingController(text: widget.ar.balance.toStringAsFixed(0));
  }

  @override
  void dispose() {
    _amountCtrl.dispose();
    _refCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final amount = double.tryParse(_amountCtrl.text.trim()) ?? 0;
    if (amount <= 0) {
      setState(() => _error = 'Enter a valid payment amount.');
      return;
    }

    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      final api = ref.read(apiClientProvider);
      await api.post<dynamic>(
        '/finance/ar/payment',
        data: {
          'receivableId': widget.ar.id,
          'amount': amount,
          'paymentMethod': _method,
          'referenceNo': _refCtrl.text.trim(),
          'notes': _notesCtrl.text.trim(),
        },
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _submitting = false;
          _error = 'Failed to record payment: $e';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return AlertDialog(
      title: const Text('Record Customer Payment'),
      content: SizedBox(
        width: 400,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Invoice ${widget.ar.invoiceNo} (${widget.ar.customerName})',
                style: TextStyle(color: colors.onSurfaceVariant, fontSize: 13),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _amountCtrl,
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                decoration: InputDecoration(
                  labelText: 'Payment Amount (KES)',
                  helperText:
                      'Remaining balance: ${widget.currency.format(widget.ar.balance)}',
                ),
              ),
              const SizedBox(height: 14),
              DropdownButtonFormField<String>(
                initialValue: _method,
                decoration: const InputDecoration(labelText: 'Payment Method'),
                items: const [
                  DropdownMenuItem(value: 'cash', child: Text('Cash')),
                  DropdownMenuItem(
                    value: 'bank_transfer',
                    child: Text('Bank Transfer'),
                  ),
                  DropdownMenuItem(value: 'mpesa', child: Text('M-Pesa')),
                  DropdownMenuItem(value: 'cheque', child: Text('Cheque')),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _method = v);
                },
              ),
              const SizedBox(height: 14),
              TextField(
                controller: _refCtrl,
                decoration: const InputDecoration(
                  labelText: 'Reference Number',
                  hintText: 'e.g. TRN12345678',
                ),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: _notesCtrl,
                decoration: const InputDecoration(
                  labelText: 'Notes',
                  hintText: 'Optional payment notes',
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 12),
                Text(_error!, style: TextStyle(color: colors.error)),
              ],
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.of(context).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _submitting ? null : _submit,
          child: Text(_submitting ? 'Submitting...' : 'Submit Payment'),
        ),
      ],
    );
  }
}
