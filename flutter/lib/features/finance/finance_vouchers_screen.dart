import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import '../auth/auth_controller.dart';
import 'finance_models.dart';

const _voucherStatuses = <String>[
  'ALL',
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'PAID',
  'CANCELLED',
];

const _voucherCategories = <String>[
  'Rent',
  'Utilities',
  'Fuel & Transport',
  'Repairs & Maintenance',
  'Professional Services',
  'Office Supplies',
  'Marketing',
  'Taxes & Licences',
  'Other',
];

class FinanceVouchersScreen extends ConsumerStatefulWidget {
  const FinanceVouchersScreen({super.key});

  @override
  ConsumerState<FinanceVouchersScreen> createState() =>
      _FinanceVouchersScreenState();
}

class _FinanceVouchersScreenState extends ConsumerState<FinanceVouchersScreen> {
  final _searchCtrl = TextEditingController();
  String _statusFilter = 'ALL';

  static final _currency = NumberFormat.currency(
    symbol: 'KES ',
    decimalDigits: 2,
  );

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Widget _statusBadge(String status) {
    Color bg;
    Color fg;
    switch (status) {
      case 'SUBMITTED':
        bg = Colors.blue.withValues(alpha: 0.16);
        fg = Colors.blue.shade300;
        break;
      case 'APPROVED':
        bg = Colors.green.withValues(alpha: 0.16);
        fg = Colors.green.shade300;
        break;
      case 'REJECTED':
        bg = Colors.red.withValues(alpha: 0.16);
        fg = Colors.red.shade300;
        break;
      case 'PAID':
        bg = Colors.teal.withValues(alpha: 0.16);
        fg = Colors.teal.shade300;
        break;
      default:
        bg = Colors.grey.withValues(alpha: 0.16);
        fg = Colors.grey.shade300;
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        status,
        style: TextStyle(color: fg, fontSize: 11, fontWeight: FontWeight.w700),
      ),
    );
  }

  Future<void> _openCreateDialog() async {
    final created = await showDialog<bool>(
      context: context,
      builder: (_) => const _NewVoucherDialog(),
    );
    if (created == true && mounted) {
      ref.invalidate(paymentVouchersProvider);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Payment voucher created')),
      );
    }
  }

  Future<void> _runAction(PaymentVoucherModel v, String action) async {
    try {
      final api = ref.read(apiClientProvider);
      if (action == 'PAID') {
        await api.post<dynamic>('/finance/vouchers/${v.id}/pay');
      } else {
        await api.patch<dynamic>(
          '/finance/vouchers/${v.id}/status',
          data: {'status': action},
        );
      }
      ref.invalidate(paymentVouchersProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('${v.voucherNumber} updated to $action')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Action failed: $e')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    final perms = user?.permissions ?? const <String>[];
    final seesAll = user?.isAdmin == true ||
        perms.contains('finance.voucher.view_all') ||
        perms.contains('finance.voucher.pay') ||
        perms.any((p) => p.startsWith('finance.voucher.approve_'));
    final canCreate =
        user?.isAdmin == true || perms.contains('finance.voucher.create');

    final vouchersAsync = ref.watch(paymentVouchersProvider);
    final colors = Theme.of(context).colorScheme;
    final query = _searchCtrl.text.trim().toLowerCase();

    return AppShell(
      title: 'Payment Vouchers',
      actions: [
        if (canCreate)
          TextButton.icon(
            onPressed: _openCreateDialog,
            icon: const Icon(Icons.add, size: 18),
            label: const Text('New Voucher'),
          ),
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(paymentVouchersProvider),
        ),
      ],
      child: RefreshIndicator(
        onRefresh: () async => ref.invalidate(paymentVouchersProvider),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'Payment Vouchers',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              seesAll
                  ? 'Money going out of the business — raised, approved and paid here.'
                  : 'Payments you have raised and where they are in approval.',
              style: TextStyle(color: colors.onSurfaceVariant),
            ),
            const SizedBox(height: 18),
            Wrap(
              spacing: 12,
              runSpacing: 12,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                SizedBox(
                  width: 320,
                  child: TextField(
                    controller: _searchCtrl,
                    onChanged: (_) => setState(() {}),
                    decoration: const InputDecoration(
                      hintText: 'Search by voucher number or payee...',
                      prefixIcon: Icon(Icons.search),
                      isDense: true,
                    ),
                  ),
                ),
                SizedBox(
                  width: 220,
                  child: DropdownButtonFormField<String>(
                    initialValue: _statusFilter,
                    decoration: const InputDecoration(
                      labelText: 'Status',
                      isDense: true,
                    ),
                    items: [
                      for (final s in _voucherStatuses)
                        DropdownMenuItem(
                          value: s,
                          child: Text(s == 'ALL' ? 'All Statuses' : s),
                        ),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _statusFilter = v);
                    },
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            vouchersAsync.when(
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
                    'Failed to load payment vouchers: $err',
                    style: TextStyle(color: colors.onErrorContainer),
                  ),
                ),
              ),
              data: (rows) {
                final filtered = rows.where((v) {
                  if (_statusFilter != 'ALL' && v.status != _statusFilter) {
                    return false;
                  }
                  if (query.isEmpty) return true;
                  return v.voucherNumber.toLowerCase().contains(query) ||
                      v.payeeName.toLowerCase().contains(query);
                }).toList();

                return AppDataTable<PaymentVoucherModel>(
                  rows: filtered,
                  emptyIcon: Icons.request_quote_outlined,
                  emptyMessage: 'No payment vouchers found.',
                  columns: [
                    AppTableColumn(
                      label: 'Voucher #',
                      sortKey: (v) => v.voucherNumber,
                      cellBuilder: (v) => Text(
                        v.voucherNumber,
                        style: TextStyle(
                          fontWeight: FontWeight.w600,
                          color: colors.primary,
                        ),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Payee',
                      sortKey: (v) => v.payeeName.toLowerCase(),
                      cellBuilder: (v) => Text(v.payeeName),
                    ),
                    AppTableColumn(
                      label: 'Category',
                      cellBuilder: (v) => Text(v.category),
                    ),
                    if (seesAll)
                      AppTableColumn(
                        label: 'Raised by',
                        cellBuilder: (v) => Text(
                          v.requestedByName.isNotEmpty
                              ? v.requestedByName
                              : (v.requestedByEmail.isNotEmpty
                                  ? v.requestedByEmail
                                  : '-'),
                        ),
                      ),
                    AppTableColumn(
                      label: 'Amount',
                      numeric: true,
                      sortKey: (v) => v.amount,
                      cellBuilder: (v) => Text(
                        _currency.format(v.amount),
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Status',
                      sortKey: (v) => v.status,
                      cellBuilder: (v) => _statusBadge(v.status),
                    ),
                    AppTableColumn(
                      label: 'Actions',
                      cellBuilder: (v) {
                        if (v.status == 'SUBMITTED' && seesAll) {
                          return Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              TextButton(
                                onPressed: () => _runAction(v, 'APPROVED'),
                                child: const Text('Approve'),
                              ),
                              TextButton(
                                onPressed: () => _runAction(v, 'REJECTED'),
                                child: Text(
                                  'Reject',
                                  style: TextStyle(color: colors.error),
                                ),
                              ),
                            ],
                          );
                        }
                        if (v.status == 'APPROVED' && seesAll) {
                          return TextButton(
                            onPressed: () => _runAction(v, 'PAID'),
                            child: const Text('Mark Paid'),
                          );
                        }
                        return Text(
                          '—',
                          style: TextStyle(color: colors.onSurfaceVariant),
                        );
                      },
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

class _NewVoucherDialog extends ConsumerStatefulWidget {
  const _NewVoucherDialog();

  @override
  ConsumerState<_NewVoucherDialog> createState() => _NewVoucherDialogState();
}

class _NewVoucherDialogState extends ConsumerState<_NewVoucherDialog> {
  final _payeeCtrl = TextEditingController();
  final _descCtrl = TextEditingController();
  final _amountCtrl = TextEditingController();
  final _refCtrl = TextEditingController();
  String _category = _voucherCategories.first;
  String _method = 'bank_transfer';
  bool _submitting = false;
  String? _error;

  @override
  void dispose() {
    _payeeCtrl.dispose();
    _descCtrl.dispose();
    _amountCtrl.dispose();
    _refCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final amount = double.tryParse(_amountCtrl.text.trim()) ?? 0;
    if (_payeeCtrl.text.trim().isEmpty || amount <= 0) {
      setState(() => _error = 'Enter payee and a valid amount.');
      return;
    }

    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      final api = ref.read(apiClientProvider);
      await api.post<dynamic>(
        '/finance/vouchers',
        data: {
          'payeeName': _payeeCtrl.text.trim(),
          'category': _category,
          'description': _descCtrl.text.trim(),
          'amount': amount,
          'paymentMethod': _method,
          if (_refCtrl.text.trim().isNotEmpty)
            'referenceNo': _refCtrl.text.trim(),
          'paymentDate': DateTime.now().toIso8601String().split('T').first,
          'status': 'SUBMITTED',
        },
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _submitting = false;
          _error = 'Failed to create voucher: $e';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return AlertDialog(
      title: const Text('New Payment Voucher'),
      content: SizedBox(
        width: 420,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: _payeeCtrl,
                decoration: const InputDecoration(labelText: 'Payee Name'),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _category,
                decoration: const InputDecoration(labelText: 'Category'),
                items: [
                  for (final c in _voucherCategories)
                    DropdownMenuItem(value: c, child: Text(c)),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _category = v);
                },
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _amountCtrl,
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                decoration: const InputDecoration(labelText: 'Amount (KES)'),
              ),
              const SizedBox(height: 12),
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
                  DropdownMenuItem(value: 'card', child: Text('Card')),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _method = v);
                },
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _descCtrl,
                decoration: const InputDecoration(labelText: 'Description'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _refCtrl,
                decoration: const InputDecoration(
                  labelText: 'Reference (optional)',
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
          child: Text(_submitting ? 'Submitting...' : 'Submit Voucher'),
        ),
      ],
    );
  }
}
