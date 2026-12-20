import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../widgets/app_shell.dart';
import 'finance_models.dart';

class FinanceSettingsScreen extends ConsumerStatefulWidget {
  const FinanceSettingsScreen({super.key});

  @override
  ConsumerState<FinanceSettingsScreen> createState() =>
      _FinanceSettingsScreenState();
}

class _FinanceSettingsScreenState extends ConsumerState<FinanceSettingsScreen> {
  int _year = DateTime.now().year;
  bool _busy = false;
  String? _busyPeriodId;

  static final _currency = NumberFormat.currency(
    symbol: 'KES ',
    decimalDigits: 0,
  );
  static final _dateFmt = DateFormat('MMM dd, yyyy');

  String _fmtDate(String raw) {
    final dt = DateTime.tryParse(raw);
    if (dt == null) return raw.isEmpty ? '-' : raw.split('T').first;
    return _dateFmt.format(dt);
  }

  Future<void> _initializeYear() async {
    setState(() => _busy = true);
    try {
      final api = ref.read(apiClientProvider);
      await api.post<dynamic>(
        '/finance/periods/initialize',
        data: {'year': _year},
      );
      ref.invalidate(fiscalPeriodsProvider(_year));
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Fiscal Year $_year initialized')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Initialization failed: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _toggleLock(FiscalPeriodModel p) async {
    final action = p.isLocked ? 'unlock' : 'lock';
    setState(() => _busyPeriodId = p.id);
    try {
      final api = ref.read(apiClientProvider);
      await api.post<dynamic>('/finance/periods/${p.id}/$action');
      ref.invalidate(fiscalPeriodsProvider(_year));
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Period ${p.name} ${action}ed.')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to $action period: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _busyPeriodId = null);
    }
  }

  Future<void> _openCreateBudget() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => _CreateBudgetDialog(fiscalYear: _year),
    );
    if (ok == true && mounted) {
      ref.invalidate(budgetsProvider(_year));
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Budget created successfully!')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final periodsAsync = ref.watch(fiscalPeriodsProvider(_year));
    final budgetsAsync = ref.watch(budgetsProvider(_year));
    final colors = Theme.of(context).colorScheme;

    return AppShell(
      title: 'Finance Settings',
      actions: [
        TextButton.icon(
          onPressed: _openCreateBudget,
          icon: const Icon(Icons.add, size: 18),
          label: const Text('New Budget'),
        ),
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () {
            ref.invalidate(fiscalPeriodsProvider(_year));
            ref.invalidate(budgetsProvider(_year));
          },
        ),
      ],
      child: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(fiscalPeriodsProvider(_year));
          ref.invalidate(budgetsProvider(_year));
        },
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'Fiscal Periods & Budgets',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              'Manage accounting periods, open/close years, and maintain budgets.',
              style: TextStyle(color: colors.onSurfaceVariant),
            ),
            const SizedBox(height: 20),

            // Year controls
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    IconButton(
                      tooltip: 'Previous Year',
                      onPressed: () => setState(() => _year--),
                      icon: const Icon(Icons.chevron_left),
                    ),
                    Text(
                      'Fiscal Year $_year',
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                    ),
                    IconButton(
                      tooltip: 'Next Year',
                      onPressed: () => setState(() => _year++),
                      icon: const Icon(Icons.chevron_right),
                    ),
                    const SizedBox(width: 12),
                    FilledButton.icon(
                      onPressed: _busy ? null : _initializeYear,
                      icon: const Icon(Icons.add, size: 18),
                      label: Text(_busy ? 'Initializing...' : 'Initialize Year'),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 20),

            // Periods grid
            Text(
              'Accounting Periods',
              style: Theme.of(context).textTheme.titleLarge?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 12),
            periodsAsync.when(
              loading: () => const Center(
                child: Padding(
                  padding: EdgeInsets.all(32),
                  child: CircularProgressIndicator(),
                ),
              ),
              error: (err, _) => Text(
                'Failed to load periods: $err',
                style: TextStyle(color: colors.error),
              ),
              data: (periods) {
                if (periods.isEmpty) {
                  return Card(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(
                        'No fiscal periods found for $_year. Tap "Initialize Year" to generate 12 monthly periods.',
                        style: TextStyle(color: colors.onSurfaceVariant),
                      ),
                    ),
                  );
                }
                return LayoutBuilder(
                  builder: (context, constraints) {
                    final cols = constraints.maxWidth >= 780 ? 2 : 1;
                    const spacing = 12.0;
                    final w =
                        (constraints.maxWidth - spacing * (cols - 1)) / cols;
                    return Wrap(
                      spacing: spacing,
                      runSpacing: spacing,
                      children: [
                        for (var i = 0; i < periods.length; i++)
                          SizedBox(
                            width: w,
                            child: Card(
                              child: ListTile(
                                leading: CircleAvatar(
                                  backgroundColor:
                                      colors.primary.withValues(alpha: 0.14),
                                  child: Text(
                                    '${i + 1}',
                                    style: TextStyle(
                                      color: colors.primary,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                                title: Text(
                                  periods[i].name,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                subtitle: Text(
                                  '${_fmtDate(periods[i].startDate)} - ${_fmtDate(periods[i].endDate)}',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: colors.onSurfaceVariant,
                                  ),
                                ),
                                trailing: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 8,
                                        vertical: 3,
                                      ),
                                      decoration: BoxDecoration(
                                        color: periods[i].isLocked
                                            ? Colors.amber
                                                .withValues(alpha: 0.16)
                                            : Colors.blue
                                                .withValues(alpha: 0.16),
                                        borderRadius:
                                            BorderRadius.circular(999),
                                      ),
                                      child: Text(
                                        periods[i].status.toUpperCase(),
                                        style: TextStyle(
                                          fontSize: 10,
                                          fontWeight: FontWeight.w700,
                                          color: periods[i].isLocked
                                              ? Colors.amber.shade300
                                              : Colors.blue.shade300,
                                        ),
                                      ),
                                    ),
                                    IconButton(
                                      tooltip: periods[i].isLocked
                                          ? 'Unlock'
                                          : 'Lock',
                                      onPressed: _busyPeriodId == periods[i].id
                                          ? null
                                          : () => _toggleLock(periods[i]),
                                      icon: _busyPeriodId == periods[i].id
                                          ? const SizedBox(
                                              width: 16,
                                              height: 16,
                                              child: CircularProgressIndicator(
                                                strokeWidth: 2,
                                              ),
                                            )
                                          : Icon(
                                              periods[i].isLocked
                                                  ? Icons.lock_outline
                                                  : Icons.lock_open_outlined,
                                              size: 18,
                                            ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                      ],
                    );
                  },
                );
              },
            ),
            const SizedBox(height: 24),

            // Budgets section
            Text(
              'Budget Overview',
              style: Theme.of(context).textTheme.titleLarge?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 12),
            budgetsAsync.when(
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (err, _) => Text('Failed to load budgets: $err'),
              data: (budgets) {
                if (budgets.isEmpty) {
                  return Card(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(
                        'No budgets created yet for $_year.',
                        style: TextStyle(color: colors.onSurfaceVariant),
                      ),
                    ),
                  );
                }
                return Column(
                  children: [
                    for (final b in budgets)
                      Card(
                        margin: const EdgeInsets.only(bottom: 10),
                        child: ListTile(
                          title: Text(
                            b.budgetName,
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          subtitle: Text(
                            '${b.accountCode} · ${b.accountName}\n'
                            'Budgeted: ${_currency.format(b.budgetedAmount)} · '
                            'Actual: ${_currency.format(b.actualAmount)} · '
                            'Variance: ${_currency.format(b.variance)} (${b.variancePercent}%)',
                          ),
                          trailing: Text(
                            b.status.toUpperCase(),
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              color: colors.onSurfaceVariant,
                            ),
                          ),
                          isThreeLine: true,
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

class _CreateBudgetDialog extends ConsumerStatefulWidget {
  final int fiscalYear;
  const _CreateBudgetDialog({required this.fiscalYear});

  @override
  ConsumerState<_CreateBudgetDialog> createState() =>
      _CreateBudgetDialogState();
}

class _CreateBudgetDialogState extends ConsumerState<_CreateBudgetDialog> {
  final _nameCtrl = TextEditingController();
  final _accountCtrl = TextEditingController();
  final _budgetedCtrl = TextEditingController();
  final _actualCtrl = TextEditingController(text: '0');
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _nameCtrl.dispose();
    _accountCtrl.dispose();
    _budgetedCtrl.dispose();
    _actualCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final budgeted = double.tryParse(_budgetedCtrl.text.trim()) ?? 0;
    if (_nameCtrl.text.trim().isEmpty ||
        _accountCtrl.text.trim().isEmpty ||
        budgeted <= 0) {
      setState(() => _error = 'Fill in name, account ID, and amount.');
      return;
    }

    setState(() {
      _busy = true;
      _error = null;
    });

    try {
      final api = ref.read(apiClientProvider);
      await api.post<dynamic>(
        '/finance/budgets',
        data: {
          'budgetName': _nameCtrl.text.trim(),
          'fiscalYear': widget.fiscalYear,
          'accountId': _accountCtrl.text.trim(),
          'budgetedAmount': budgeted,
          'actualAmount': double.tryParse(_actualCtrl.text.trim()) ?? 0,
          'periodStart': '${widget.fiscalYear}-01-01',
          'periodEnd': '${widget.fiscalYear}-12-31',
          'periodType': 'monthly',
          'status': 'draft',
        },
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = 'Failed to create budget: $e';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return AlertDialog(
      title: Text('Create Budget (${widget.fiscalYear})'),
      content: SizedBox(
        width: 400,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _nameCtrl,
              decoration: const InputDecoration(labelText: 'Budget Name'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _accountCtrl,
              decoration: const InputDecoration(labelText: 'Account ID'),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _budgetedCtrl,
                    keyboardType:
                        const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(labelText: 'Budgeted'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextField(
                    controller: _actualCtrl,
                    keyboardType:
                        const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(labelText: 'Actual'),
                  ),
                ),
              ],
            ),
            if (_error != null) ...[
              const SizedBox(height: 10),
              Text(_error!, style: TextStyle(color: colors.error)),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _busy ? null : () => Navigator.of(context).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _busy ? null : _submit,
          child: Text(_busy ? 'Saving...' : 'Save Budget'),
        ),
      ],
    );
  }
}
