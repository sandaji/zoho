import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import '../auth/auth_controller.dart';
import 'finance_models.dart';

const _pettyCategories = <String>[
  'Transport',
  'Refreshments',
  'Stationery',
  'Cleaning & Sanitation',
  'Postage & Courier',
  'Minor Repairs',
  'Airtime & Data',
  'Other',
];

class FinancePettyCashScreen extends ConsumerStatefulWidget {
  const FinancePettyCashScreen({super.key});

  @override
  ConsumerState<FinancePettyCashScreen> createState() =>
      _FinancePettyCashScreenState();
}

class _FinancePettyCashScreenState
    extends ConsumerState<FinancePettyCashScreen> {
  String? _activeFundId;
  static final _currency = NumberFormat.currency(
    symbol: 'KES ',
    decimalDigits: 2,
  );
  static final _dateFmt = DateFormat('dd/MM/yyyy');

  String _fmtDate(String raw) {
    final dt = DateTime.tryParse(raw);
    if (dt == null) return raw.isEmpty ? '-' : raw.split('T').first;
    return _dateFmt.format(dt);
  }

  void _refresh(String? fundId) {
    ref.invalidate(pettyCashFundsProvider);
    if (fundId != null && fundId.isNotEmpty) {
      ref.invalidate(pettyCashFundDetailProvider(fundId));
    }
  }

  Future<void> _openCreateFund() async {
    final newId = await showDialog<String>(
      context: context,
      builder: (_) => const _CreateFundDialog(),
    );
    if (newId != null && mounted) {
      setState(() => _activeFundId = newId);
      _refresh(newId);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Fund created')),
      );
    }
  }

  Future<void> _openTopUp(PettyCashFundModel fund) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => _TopUpDialog(fund: fund),
    );
    if (ok == true && mounted) {
      _refresh(fund.id);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Fund topped up')),
      );
    }
  }

  Future<void> _openPayOut(PettyCashFundModel fund) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => _DisburseDialog(fund: fund, currency: _currency),
    );
    if (ok == true && mounted) {
      _refresh(fund.id);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Payment recorded')),
      );
    }
  }

  Future<void> _openVoid(
    PettyCashFundModel fund,
    PettyCashEntryModel entry,
  ) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => _VoidEntryDialog(entry: entry),
    );
    if (ok == true && mounted) {
      _refresh(fund.id);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Entry voided')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    final canManage = user?.isAdmin == true ||
        (user?.permissions.contains('finance.pettycash.manage') ?? false);
    final fundsAsync = ref.watch(pettyCashFundsProvider);
    final colors = Theme.of(context).colorScheme;

    return AppShell(
      title: 'Petty Cash',
      actions: [
        if (canManage)
          TextButton.icon(
            onPressed: _openCreateFund,
            icon: const Icon(Icons.add, size: 18),
            label: const Text('New Fund'),
          ),
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => _refresh(_activeFundId),
        ),
      ],
      child: fundsAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Padding(
          padding: const EdgeInsets.all(24),
          child: Card(
            color: colors.errorContainer,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Text(
                'Failed to load petty cash: $err',
                style: TextStyle(color: colors.onErrorContainer),
              ),
            ),
          ),
        ),
        data: (funds) {
          if (funds.isEmpty) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(32),
                child: Text(
                  canManage
                      ? 'No petty cash funds yet. Create one and name its custodian.'
                      : 'You are not the custodian of a petty cash fund.',
                  style: TextStyle(color: colors.onSurfaceVariant),
                ),
              ),
            );
          }

          final activeId = _activeFundId ?? funds.first.id;
          final detailAsync = ref.watch(pettyCashFundDetailProvider(activeId));

          return ListView(
            padding: const EdgeInsets.all(24),
            children: [
              Text(
                'Petty Cash',
                style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
              const SizedBox(height: 4),
              Text(
                canManage
                    ? 'Imprest funds held by custodians. Top up to restore the float.'
                    : 'Your petty cash float and every payment made from it.',
                style: TextStyle(color: colors.onSurfaceVariant),
              ),
              if (funds.length > 1) ...[
                const SizedBox(height: 16),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final f in funds)
                      ChoiceChip(
                        label: Text(f.name),
                        selected: f.id == activeId,
                        onSelected: (_) => setState(() => _activeFundId = f.id),
                      ),
                  ],
                ),
              ],
              const SizedBox(height: 20),
              detailAsync.when(
                loading: () => const Center(
                  child: Padding(
                    padding: EdgeInsets.all(48),
                    child: CircularProgressIndicator(),
                  ),
                ),
                error: (err, _) => Text('Failed to load fund: $err'),
                data: (fund) {
                  if (fund == null) return const SizedBox.shrink();
                  final isCustodian = fund.custodianId == user?.id;
                  final toReplenish =
                      (fund.imprestAmount - fund.balance).clamp(0.0, double.infinity);

                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      LayoutBuilder(
                        builder: (context, constraints) {
                          final cols = constraints.maxWidth >= 780 ? 3 : 1;
                          const spacing = 12.0;
                          final w =
                              (constraints.maxWidth - spacing * (cols - 1)) /
                                  cols;
                          return Wrap(
                            spacing: spacing,
                            runSpacing: spacing,
                            children: [
                              _FundCard(
                                width: w,
                                title: 'CASH ON HAND — ${fund.name.toUpperCase()}',
                                value: _currency.format(fund.balance),
                                subtitle: 'Custodian: ${fund.custodianName}',
                              ),
                              _FundCard(
                                width: w,
                                title: 'FLOAT',
                                value: _currency.format(fund.imprestAmount),
                                subtitle:
                                    'Max per payment ${_currency.format(fund.maxPerTransaction)}',
                              ),
                              _FundCard(
                                width: w,
                                title: 'TO REPLENISH',
                                value: _currency.format(toReplenish),
                                subtitle: 'Spent since last top-up',
                                valueColor: Colors.amber.shade300,
                              ),
                            ],
                          );
                        },
                      ),
                      const SizedBox(height: 16),
                      Wrap(
                        spacing: 12,
                        runSpacing: 8,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          if (isCustodian)
                            FilledButton.icon(
                              onPressed: () => _openPayOut(fund),
                              icon: const Icon(Icons.arrow_circle_up_outlined,
                                  size: 18),
                              label: const Text('Pay Out'),
                            ),
                          if (canManage && !isCustodian)
                            OutlinedButton.icon(
                              onPressed: () => _openTopUp(fund),
                              icon: const Icon(Icons.arrow_circle_down_outlined,
                                  size: 18),
                              label: const Text('Top Up'),
                            ),
                          if (canManage && isCustodian)
                            Text(
                              "You are this fund's custodian, so someone else must top it up or void entries.",
                              style: TextStyle(
                                fontSize: 12,
                                color: colors.onSurfaceVariant,
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 18),
                      AppDataTable<PettyCashEntryModel>(
                        rows: fund.entries,
                        emptyIcon: Icons.account_balance_wallet_outlined,
                        emptyMessage: 'No movements yet.',
                        columns: [
                          AppTableColumn(
                            label: 'Date',
                            sortKey: (e) => e.entryDate,
                            cellBuilder: (e) => Text(_fmtDate(e.entryDate)),
                          ),
                          AppTableColumn(
                            label: 'Entry #',
                            cellBuilder: (e) => Text(
                              e.entryNumber,
                              style: const TextStyle(
                                fontFamily: 'monospace',
                                fontSize: 12,
                              ),
                            ),
                          ),
                          AppTableColumn(
                            label: 'Details',
                            cellBuilder: (e) => Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Text(
                                  e.type == 'TOPUP'
                                      ? 'Top-up'
                                      : '${e.payee} · ${e.category}',
                                  style: TextStyle(
                                    fontWeight: FontWeight.w600,
                                    decoration: e.voidedAt != null
                                        ? TextDecoration.lineThrough
                                        : null,
                                  ),
                                ),
                                Text(
                                  e.description,
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: colors.onSurfaceVariant,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          AppTableColumn(
                            label: 'Recorded by',
                            cellBuilder: (e) => Text(e.recordedByName),
                          ),
                          AppTableColumn(
                            label: 'In',
                            numeric: true,
                            cellBuilder: (e) => Text(
                              e.type == 'TOPUP'
                                  ? _currency.format(e.amount)
                                  : '',
                              style: TextStyle(color: Colors.green.shade300),
                            ),
                          ),
                          AppTableColumn(
                            label: 'Out',
                            numeric: true,
                            cellBuilder: (e) => Text(
                              e.type == 'DISBURSEMENT'
                                  ? _currency.format(e.amount)
                                  : '',
                              style: TextStyle(color: Colors.red.shade300),
                            ),
                          ),
                          AppTableColumn(
                            label: 'Balance',
                            numeric: true,
                            cellBuilder: (e) => Text(
                              _currency.format(e.balanceAfter),
                              style:
                                  const TextStyle(fontWeight: FontWeight.w700),
                            ),
                          ),
                          if (canManage)
                            AppTableColumn(
                              label: 'Action',
                              cellBuilder: (e) =>
                                  (e.voidedAt == null &&
                                          e.recordedById != user?.id)
                                      ? IconButton(
                                          tooltip: 'Void entry',
                                          icon: Icon(
                                            Icons.block,
                                            size: 18,
                                            color: colors.error,
                                          ),
                                          onPressed: () => _openVoid(fund, e),
                                        )
                                      : const SizedBox.shrink(),
                            ),
                        ],
                      ),
                    ],
                  );
                },
              ),
            ],
          );
        },
      ),
    );
  }
}

class _FundCard extends StatelessWidget {
  final double width;
  final String title;
  final String value;
  final String subtitle;
  final Color? valueColor;

  const _FundCard({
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

class _CreateFundDialog extends ConsumerStatefulWidget {
  const _CreateFundDialog();

  @override
  ConsumerState<_CreateFundDialog> createState() => _CreateFundDialogState();
}

class _CreateFundDialogState extends ConsumerState<_CreateFundDialog> {
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _imprestCtrl = TextEditingController();
  final _maxCtrl = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _imprestCtrl.dispose();
    _maxCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final api = ref.read(apiClientProvider);
      final res = await api.post<dynamic>(
        '/finance/petty-cash/funds',
        data: {
          'name': _nameCtrl.text.trim(),
          'custodianEmail': _emailCtrl.text.trim(),
          'imprestAmount': double.tryParse(_imprestCtrl.text.trim()) ?? 0,
          'maxPerTransaction': double.tryParse(_maxCtrl.text.trim()) ?? 0,
        },
      );
      final id = (res.data as Map<String, dynamic>?)?['id']?.toString() ?? '';
      if (mounted) Navigator.of(context).pop(id);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = 'Failed to create fund: $e';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return AlertDialog(
      title: const Text('New Petty Cash Fund'),
      content: SizedBox(
        width: 400,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _nameCtrl,
              decoration: const InputDecoration(
                labelText: 'Fund name',
                hintText: 'e.g. Head Office Petty Cash',
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _emailCtrl,
              decoration: const InputDecoration(labelText: "Custodian's email"),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _imprestCtrl,
                    keyboardType:
                        const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(labelText: 'Float (KES)'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextField(
                    controller: _maxCtrl,
                    keyboardType:
                        const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(
                      labelText: 'Max / payment',
                    ),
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
          onPressed: _busy ? null : () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _busy ? null : _submit,
          child: Text(_busy ? 'Creating...' : 'Create'),
        ),
      ],
    );
  }
}

class _TopUpDialog extends ConsumerStatefulWidget {
  final PettyCashFundModel fund;
  const _TopUpDialog({required this.fund});

  @override
  ConsumerState<_TopUpDialog> createState() => _TopUpDialogState();
}

class _TopUpDialogState extends ConsumerState<_TopUpDialog> {
  late final TextEditingController _amountCtrl;
  final _descCtrl = TextEditingController();
  String _source = 'cash';
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final suggested = (widget.fund.imprestAmount - widget.fund.balance)
        .clamp(0.0, double.infinity);
    _amountCtrl = TextEditingController(text: suggested.toStringAsFixed(0));
  }

  @override
  void dispose() {
    _amountCtrl.dispose();
    _descCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final amount = double.tryParse(_amountCtrl.text.trim()) ?? 0;
    if (amount <= 0) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final api = ref.read(apiClientProvider);
      await api.post<dynamic>(
        '/finance/petty-cash/funds/${widget.fund.id}/topup',
        data: {
          'amount': amount,
          'source': _source,
          if (_descCtrl.text.trim().isNotEmpty)
            'description': _descCtrl.text.trim(),
        },
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = 'Top-up failed: $e';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return AlertDialog(
      title: Text('Top Up ${widget.fund.name}'),
      content: SizedBox(
        width: 380,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _amountCtrl,
              keyboardType:
                  const TextInputType.numberWithOptions(decimal: true),
              decoration: const InputDecoration(labelText: 'Amount (KES)'),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _source,
              decoration: const InputDecoration(labelText: 'Taken from'),
              items: const [
                DropdownMenuItem(value: 'cash', child: Text('Cash on hand')),
                DropdownMenuItem(value: 'bank', child: Text('Bank account')),
                DropdownMenuItem(value: 'mpesa', child: Text('M-Pesa')),
              ],
              onChanged: (v) {
                if (v != null) setState(() => _source = v);
              },
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _descCtrl,
              decoration: const InputDecoration(labelText: 'Note (optional)'),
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
          child: Text(_busy ? 'Topping up...' : 'Top Up'),
        ),
      ],
    );
  }
}

class _DisburseDialog extends ConsumerStatefulWidget {
  final PettyCashFundModel fund;
  final NumberFormat currency;

  const _DisburseDialog({required this.fund, required this.currency});

  @override
  ConsumerState<_DisburseDialog> createState() => _DisburseDialogState();
}

class _DisburseDialogState extends ConsumerState<_DisburseDialog> {
  final _amountCtrl = TextEditingController();
  final _payeeCtrl = TextEditingController();
  final _descCtrl = TextEditingController();
  final _receiptCtrl = TextEditingController();
  String _category = _pettyCategories.first;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _amountCtrl.dispose();
    _payeeCtrl.dispose();
    _descCtrl.dispose();
    _receiptCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final amount = double.tryParse(_amountCtrl.text.trim()) ?? 0;
    if (amount <= 0 ||
        _payeeCtrl.text.trim().isEmpty ||
        _descCtrl.text.trim().isEmpty) {
      setState(() => _error = 'Fill in amount, payee, and description.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final api = ref.read(apiClientProvider);
      await api.post<dynamic>(
        '/finance/petty-cash/funds/${widget.fund.id}/disburse',
        data: {
          'amount': amount,
          'payee': _payeeCtrl.text.trim(),
          'category': _category,
          'description': _descCtrl.text.trim(),
          if (_receiptCtrl.text.trim().isNotEmpty)
            'receiptRef': _receiptCtrl.text.trim(),
        },
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = 'Failed to record payment: $e';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return AlertDialog(
      title: const Text('Pay Out of Petty Cash'),
      content: SizedBox(
        width: 400,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Balance ${widget.currency.format(widget.fund.balance)} · limit ${widget.currency.format(widget.fund.maxPerTransaction)} per payment.',
                style: TextStyle(fontSize: 12, color: colors.onSurfaceVariant),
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
                initialValue: _category,
                decoration: const InputDecoration(labelText: 'Category'),
                items: [
                  for (final c in _pettyCategories)
                    DropdownMenuItem(value: c, child: Text(c)),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _category = v);
                },
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _payeeCtrl,
                decoration: const InputDecoration(labelText: 'Paid to'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _descCtrl,
                decoration: const InputDecoration(labelText: 'What was it for?'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _receiptCtrl,
                decoration: const InputDecoration(
                  labelText: 'Receipt / slip number (optional)',
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 10),
                Text(_error!, style: TextStyle(color: colors.error)),
              ],
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _busy ? null : () => Navigator.of(context).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _busy ? null : _submit,
          child: Text(_busy ? 'Recording...' : 'Record Payment'),
        ),
      ],
    );
  }
}

class _VoidEntryDialog extends ConsumerStatefulWidget {
  final PettyCashEntryModel entry;
  const _VoidEntryDialog({required this.entry});

  @override
  ConsumerState<_VoidEntryDialog> createState() => _VoidEntryDialogState();
}

class _VoidEntryDialogState extends ConsumerState<_VoidEntryDialog> {
  final _reasonCtrl = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _reasonCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_reasonCtrl.text.trim().isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final api = ref.read(apiClientProvider);
      await api.post<dynamic>(
        '/finance/petty-cash/entries/${widget.entry.id}/void',
        data: {'reason': _reasonCtrl.text.trim()},
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = 'Void failed: $e';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return AlertDialog(
      title: Text('Void ${widget.entry.entryNumber}'),
      content: SizedBox(
        width: 380,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text(
              'This reverses the entry in the ledger and puts the cash back. The original stays on record, marked void.',
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _reasonCtrl,
              decoration: const InputDecoration(labelText: 'Reason (required)'),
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
          style: FilledButton.styleFrom(backgroundColor: colors.error),
          onPressed: _busy ? null : _submit,
          child: Text(_busy ? 'Voiding...' : 'Void Entry'),
        ),
      ],
    );
  }
}
