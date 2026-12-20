import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'finance_models.dart';

enum _ApFilter { all, outstanding, partial, paid }

class FinanceApScreen extends ConsumerStatefulWidget {
  const FinanceApScreen({super.key});

  @override
  ConsumerState<FinanceApScreen> createState() => _FinanceApScreenState();
}

class _FinanceApScreenState extends ConsumerState<FinanceApScreen> {
  final _searchCtrl = TextEditingController();
  _ApFilter _filter = _ApFilter.all;

  static final _currency = NumberFormat.currency(
    symbol: 'KES ',
    decimalDigits: 0,
  );
  static final _dateFmt = DateFormat('MMM dd, yyyy');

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

  Future<void> _openRecordPaymentPicker(List<PayableItem> allRows) async {
    final openRows =
        allRows.where((ap) => ap.status != 'paid' && ap.balance > 0).toList();
    final selected = await showDialog<PayableItem>(
      context: context,
      builder: (ctx) => _OpenBillPickerDialog(
        bills: openRows,
        currency: _currency,
      ),
    );
    if (selected != null && mounted) {
      await _openPaymentDialog(selected);
    }
  }

  Future<void> _openPaymentDialog(PayableItem ap) async {
    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => _RecordApPaymentDialog(ap: ap, currency: _currency),
    );
    if (saved == true && mounted) {
      ref.invalidate(payablesProvider);
      ref.invalidate(financialSummaryProvider);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Payment recorded successfully')),
      );
    }
  }

  Widget _buildStatusBadge(PayableItem ap) {
    Color bg;
    Color fg;
    String label;

    switch (ap.status) {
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
        if (ap.isOverdue) {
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
        label = ap.status;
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
    final apAsync = ref.watch(payablesProvider);
    final allRows = apAsync.value ?? const <PayableItem>[];
    final colors = Theme.of(context).colorScheme;
    final query = _searchCtrl.text.trim().toLowerCase();

    final openBills = allRows.where((ap) => ap.status != 'paid').toList();
    final totalPayable =
        openBills.fold<double>(0, (sum, ap) => sum + ap.balance);
    final overdueBills = openBills.where((ap) => ap.isOverdue).toList();
    final overdueAmount =
        overdueBills.fold<double>(0, (sum, ap) => sum + ap.balance);
    final partialCount = allRows.where((ap) => ap.status == 'partial').length;

    return AppShell(
      title: 'Accounts Payable',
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
          onPressed: () => ref.invalidate(payablesProvider),
        ),
      ],
      child: RefreshIndicator(
        onRefresh: () async => ref.invalidate(payablesProvider),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'Accounts Payable',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              'Manage vendor bills, purchase orders, and outgoing payments.',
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
                      value: _currency.format(totalPayable),
                      subtitle: '${openBills.length} active bills',
                    ),
                    _KpiCard(
                      width: width,
                      title: 'OVERDUE BILLS',
                      value: '${overdueBills.length}',
                      subtitle: '${_currency.format(overdueAmount)} at risk',
                      valueColor:
                          overdueBills.isNotEmpty ? Colors.red.shade300 : null,
                    ),
                    _KpiCard(
                      width: width,
                      title: 'PARTIALLY PAID',
                      value: '$partialCount',
                      subtitle: 'Awaiting balance',
                      valueColor:
                          partialCount > 0 ? Colors.amber.shade300 : null,
                    ),
                    _KpiCard(
                      width: width,
                      title: 'PAYMENT CYCLE',
                      value: '30 Days',
                      subtitle: 'Standard terms',
                    ),
                  ],
                );
              },
            ),
            const SizedBox(height: 20),

            // Search + Status Filter Chips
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
                      hintText: 'Search by vendor or bill number...',
                      prefixIcon: Icon(Icons.search),
                      isDense: true,
                    ),
                  ),
                ),
                for (final f in _ApFilter.values)
                  ChoiceChip(
                    label: Text(
                      '${f.name[0].toUpperCase()}${f.name.substring(1)}',
                    ),
                    selected: _filter == f,
                    onSelected: (_) => setState(() => _filter = f),
                  ),
              ],
            ),
            const SizedBox(height: 16),

            apAsync.when(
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
                    'Failed to load payables: $err',
                    style: TextStyle(color: colors.onErrorContainer),
                  ),
                ),
              ),
              data: (rows) {
                final filtered = rows.where((ap) {
                  if (_filter != _ApFilter.all && ap.status != _filter.name) {
                    return false;
                  }
                  if (query.isEmpty) return true;
                  return ap.billNo.toLowerCase().contains(query) ||
                      ap.vendorName.toLowerCase().contains(query);
                }).toList();

                return AppDataTable<PayableItem>(
                  rows: filtered,
                  emptyIcon: Icons.call_made_outlined,
                  emptyMessage: _filter != _ApFilter.all
                      ? 'No bills with status "${_filter.name}".'
                      : 'No pending payables.',
                  columns: [
                    AppTableColumn(
                      label: 'Vendor',
                      sortKey: (ap) => ap.vendorName.toLowerCase(),
                      cellBuilder: (ap) => Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(
                            ap.vendorName,
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          Text(
                            ap.vendorEmail.isNotEmpty ? ap.vendorEmail : 'N/A',
                            style: TextStyle(
                              fontSize: 11,
                              color: colors.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                    AppTableColumn(
                      label: 'Bill Ref',
                      sortKey: (ap) => ap.billNo,
                      cellBuilder: (ap) => Text(
                        ap.billNo,
                        style: TextStyle(
                          fontFamily: 'monospace',
                          fontWeight: FontWeight.w600,
                          color: colors.onSurfaceVariant,
                        ),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Bill Date',
                      sortKey: (ap) => ap.billDate,
                      cellBuilder: (ap) => Text(_fmtDate(ap.billDate)),
                    ),
                    AppTableColumn(
                      label: 'Due Date',
                      sortKey: (ap) => ap.dueDate,
                      cellBuilder: (ap) => Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (ap.isOverdue) ...[
                            Container(
                              width: 7,
                              height: 7,
                              decoration: const BoxDecoration(
                                color: Colors.redAccent,
                                shape: BoxShape.circle,
                              ),
                            ),
                            const SizedBox(width: 6),
                          ],
                          Text(_fmtDate(ap.dueDate)),
                        ],
                      ),
                    ),
                    AppTableColumn(
                      label: 'Total',
                      numeric: true,
                      sortKey: (ap) => ap.totalAmount,
                      cellBuilder: (ap) => Text(_currency.format(ap.totalAmount)),
                    ),
                    AppTableColumn(
                      label: 'Balance',
                      numeric: true,
                      sortKey: (ap) => ap.balance,
                      cellBuilder: (ap) => Text(
                        _currency.format(ap.balance),
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Status',
                      sortKey: (ap) => ap.status,
                      cellBuilder: _buildStatusBadge,
                    ),
                    AppTableColumn(
                      label: 'Action',
                      cellBuilder: (ap) => ap.status == 'paid'
                          ? Text(
                              'Paid',
                              style: TextStyle(
                                fontSize: 12,
                                color: colors.onSurfaceVariant,
                              ),
                            )
                          : TextButton.icon(
                              onPressed: () => _openPaymentDialog(ap),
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

class _OpenBillPickerDialog extends StatefulWidget {
  final List<PayableItem> bills;
  final NumberFormat currency;

  const _OpenBillPickerDialog({
    required this.bills,
    required this.currency,
  });

  @override
  State<_OpenBillPickerDialog> createState() => _OpenBillPickerDialogState();
}

class _OpenBillPickerDialogState extends State<_OpenBillPickerDialog> {
  final _queryCtrl = TextEditingController();

  @override
  void dispose() {
    _queryCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final q = _queryCtrl.text.trim().toLowerCase();
    final filtered = widget.bills.where((ap) {
      if (q.isEmpty) return true;
      return ap.billNo.toLowerCase().contains(q) ||
          ap.vendorName.toLowerCase().contains(q);
    }).toList();

    return AlertDialog(
      title: const Text('Record Vendor Payment'),
      content: SizedBox(
        width: 420,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Choose the bill you are paying.'),
            const SizedBox(height: 12),
            TextField(
              controller: _queryCtrl,
              autofocus: true,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(
                hintText: 'Search vendor or bill number...',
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
                        child: Text('No open bills match.'),
                      ),
                    )
                  : ListView.separated(
                      shrinkWrap: true,
                      itemCount: filtered.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: (ctx, i) {
                        final ap = filtered[i];
                        return ListTile(
                          title: Text(
                            ap.vendorName,
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          subtitle: Text(
                            ap.billNo,
                            style: const TextStyle(fontFamily: 'monospace'),
                          ),
                          trailing: Text(
                            widget.currency.format(ap.balance),
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          onTap: () => Navigator.of(ctx).pop(ap),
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

class _RecordApPaymentDialog extends ConsumerStatefulWidget {
  final PayableItem ap;
  final NumberFormat currency;

  const _RecordApPaymentDialog({
    required this.ap,
    required this.currency,
  });

  @override
  ConsumerState<_RecordApPaymentDialog> createState() =>
      _RecordApPaymentDialogState();
}

class _RecordApPaymentDialogState
    extends ConsumerState<_RecordApPaymentDialog> {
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
        TextEditingController(text: widget.ap.balance.toStringAsFixed(0));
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
        '/finance/ap/payment',
        data: {
          'payableId': widget.ap.id,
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
      title: const Text('Record Vendor Payment'),
      content: SizedBox(
        width: 400,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Bill ${widget.ap.billNo} (${widget.ap.vendorName})',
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
                      'Remaining balance: ${widget.currency.format(widget.ap.balance)}',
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
