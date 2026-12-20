import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import '../auth/auth_controller.dart';
import 'finance_models.dart';

const _expenseStatuses = <String>[
  'ALL',
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'POSTED',
  'CANCELLED',
];

class FinanceExpensesScreen extends ConsumerStatefulWidget {
  const FinanceExpensesScreen({super.key});

  @override
  ConsumerState<FinanceExpensesScreen> createState() =>
      _FinanceExpensesScreenState();
}

class _FinanceExpensesScreenState extends ConsumerState<FinanceExpensesScreen> {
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
      case 'POSTED':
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
        status.replaceAll('_', ' '),
        style: TextStyle(color: fg, fontSize: 11, fontWeight: FontWeight.w700),
      ),
    );
  }

  Future<void> _openCreateDialog() async {
    final created = await showDialog<bool>(
      context: context,
      builder: (_) => const _SubmitExpenseDialog(),
    );
    if (created == true && mounted) {
      ref.invalidate(expenseReportsProvider);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Expense report submitted')),
      );
    }
  }

  Future<void> _updateStatus(ExpenseReportModel r, String status) async {
    try {
      final api = ref.read(apiClientProvider);
      if (status == 'POSTED') {
        await api.post<dynamic>('/finance/expenses/${r.id}/post');
      } else {
        await api.patch<dynamic>(
          '/finance/expenses/${r.id}/status',
          data: {'status': status},
        );
      }
      ref.invalidate(expenseReportsProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('${r.expenseNumber} marked $status')),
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
    final canViewAll = user?.isAdmin == true ||
        (user?.permissions.contains('finance.expense.view_all') ?? false);
    final expensesAsync = ref.watch(expenseReportsProvider);
    final colors = Theme.of(context).colorScheme;
    final query = _searchCtrl.text.trim().toLowerCase();

    return AppShell(
      title: 'Expense Reports',
      actions: [
        TextButton.icon(
          onPressed: _openCreateDialog,
          icon: const Icon(Icons.add, size: 18),
          label: const Text('Submit Expense'),
        ),
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(expenseReportsProvider),
        ),
      ],
      child: RefreshIndicator(
        onRefresh: () async => ref.invalidate(expenseReportsProvider),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'Expense Reports',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              canViewAll
                  ? 'All employee expense submissions, across the company.'
                  : 'Your submitted expenses and their approval status.',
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
                      hintText: 'Search by expense number or employee...',
                      prefixIcon: Icon(Icons.search),
                      isDense: true,
                    ),
                  ),
                ),
                SizedBox(
                  width: 200,
                  child: DropdownButtonFormField<String>(
                    initialValue: _statusFilter,
                    decoration: const InputDecoration(
                      labelText: 'Status',
                      isDense: true,
                    ),
                    items: [
                      for (final s in _expenseStatuses)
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
            expensesAsync.when(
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
                    'Failed to load expense reports: $err',
                    style: TextStyle(color: colors.onErrorContainer),
                  ),
                ),
              ),
              data: (rows) {
                final filtered = rows.where((r) {
                  if (_statusFilter != 'ALL' && r.status != _statusFilter) {
                    return false;
                  }
                  if (query.isEmpty) return true;
                  return r.expenseNumber.toLowerCase().contains(query) ||
                      r.employeeName.toLowerCase().contains(query) ||
                      r.employeeEmail.toLowerCase().contains(query);
                }).toList();

                return AppDataTable<ExpenseReportModel>(
                  rows: filtered,
                  emptyIcon: Icons.receipt_outlined,
                  emptyMessage: 'No expense reports found.',
                  columns: [
                    AppTableColumn(
                      label: 'Expense #',
                      sortKey: (r) => r.expenseNumber,
                      cellBuilder: (r) => Text(
                        r.expenseNumber,
                        style: TextStyle(
                          fontWeight: FontWeight.w600,
                          color: colors.primary,
                        ),
                      ),
                    ),
                    if (canViewAll)
                      AppTableColumn(
                        label: 'Employee',
                        sortKey: (r) => r.employeeName.toLowerCase(),
                        cellBuilder: (r) => Text(
                          r.employeeName.isNotEmpty
                              ? r.employeeName
                              : r.employeeEmail,
                        ),
                      ),
                    AppTableColumn(
                      label: 'Department',
                      cellBuilder: (r) => Text(r.departmentName),
                    ),
                    AppTableColumn(
                      label: 'Amount',
                      numeric: true,
                      sortKey: (r) => r.totalAmount,
                      cellBuilder: (r) => Text(
                        _currency.format(r.totalAmount),
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Status',
                      sortKey: (r) => r.status,
                      cellBuilder: (r) => _statusBadge(r.status),
                    ),
                    AppTableColumn(
                      label: 'Actions',
                      cellBuilder: (r) {
                        if (r.status == 'SUBMITTED' && canViewAll) {
                          return Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              TextButton(
                                onPressed: () => _updateStatus(r, 'APPROVED'),
                                child: const Text('Approve'),
                              ),
                              TextButton(
                                onPressed: () => _updateStatus(r, 'REJECTED'),
                                child: Text(
                                  'Reject',
                                  style: TextStyle(color: colors.error),
                                ),
                              ),
                            ],
                          );
                        }
                        if (r.status == 'APPROVED' && canViewAll) {
                          return TextButton(
                            onPressed: () => _updateStatus(r, 'POSTED'),
                            child: const Text('Post to GL'),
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

class _SubmitExpenseDialog extends ConsumerStatefulWidget {
  const _SubmitExpenseDialog();

  @override
  ConsumerState<_SubmitExpenseDialog> createState() =>
      _SubmitExpenseDialogState();
}

class _SubmitExpenseDialogState extends ConsumerState<_SubmitExpenseDialog> {
  final _vendorCtrl = TextEditingController();
  final _categoryCtrl = TextEditingController(text: 'Transport');
  final _amountCtrl = TextEditingController();
  final _descCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();
  bool _submitting = false;
  String? _error;

  @override
  void dispose() {
    _vendorCtrl.dispose();
    _categoryCtrl.dispose();
    _amountCtrl.dispose();
    _descCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final amount = double.tryParse(_amountCtrl.text.trim()) ?? 0;
    if (_vendorCtrl.text.trim().isEmpty || amount <= 0) {
      setState(() => _error = 'Enter vendor and a valid amount.');
      return;
    }

    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      final api = ref.read(apiClientProvider);
      await api.post<dynamic>(
        '/finance/expenses',
        data: {
          'status': 'SUBMITTED',
          if (_notesCtrl.text.trim().isNotEmpty) 'notes': _notesCtrl.text.trim(),
          'items': [
            ExpenseItemModel(
              expenseDate: DateTime.now().toIso8601String().split('T').first,
              vendor: _vendorCtrl.text.trim(),
              category: _categoryCtrl.text.trim().isEmpty
                  ? 'Other'
                  : _categoryCtrl.text.trim(),
              amount: amount,
              description: _descCtrl.text.trim(),
            ).toJson(),
          ],
        },
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _submitting = false;
          _error = 'Failed to submit expense: $e';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return AlertDialog(
      title: const Text('Submit Expense Report'),
      content: SizedBox(
        width: 400,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: _vendorCtrl,
                decoration: const InputDecoration(labelText: 'Vendor'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _categoryCtrl,
                decoration: const InputDecoration(labelText: 'Category'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _amountCtrl,
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                decoration: const InputDecoration(labelText: 'Amount (KES)'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _descCtrl,
                decoration: const InputDecoration(labelText: 'Description'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _notesCtrl,
                decoration: const InputDecoration(
                  labelText: 'Notes (optional)',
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
          child: Text(_submitting ? 'Submitting...' : 'Submit'),
        ),
      ],
    );
  }
}
