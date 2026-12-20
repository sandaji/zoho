import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../widgets/app_shell.dart';
import 'finance_models.dart';

class FinanceReconciliationScreen extends ConsumerStatefulWidget {
  const FinanceReconciliationScreen({super.key});

  @override
  ConsumerState<FinanceReconciliationScreen> createState() =>
      _FinanceReconciliationScreenState();
}

class _FinanceReconciliationScreenState
    extends ConsumerState<FinanceReconciliationScreen> {
  String? _selectedAccountId;
  final _filenameCtrl = TextEditingController(text: 'statement.csv');
  final _csvCtrl = TextEditingController();
  bool _uploading = false;

  static final _currency = NumberFormat.currency(
    symbol: 'KES ',
    decimalDigits: 2,
  );

  @override
  void dispose() {
    _filenameCtrl.dispose();
    _csvCtrl.dispose();
    super.dispose();
  }

  Future<void> _importStatement() async {
    if (_selectedAccountId == null || _csvCtrl.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Select a bank account and paste CSV statement lines.'),
        ),
      );
      return;
    }

    setState(() => _uploading = true);
    try {
      final api = ref.read(apiClientProvider);
      final res = await api.post<dynamic>(
        '/finance/bank/import',
        data: {
          'accountId': _selectedAccountId,
          'fileContent': _csvCtrl.text.trim(),
          'filename': _filenameCtrl.text.trim().isEmpty
              ? 'statement.csv'
              : _filenameCtrl.text.trim(),
        },
      );
      final d = res.data as Map<String, dynamic>?;
      final msg = d != null
          ? 'Imported ${d['imported'] ?? 0} lines, ${d['duplicates'] ?? 0} duplicates skipped, ${d['autoMatched'] ?? 0} auto-matched'
          : 'Statement uploaded successfully';
      _csvCtrl.clear();
      ref.invalidate(bankAccountsProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to import statement: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final accountsAsync = ref.watch(bankAccountsProvider);
    final accounts = accountsAsync.value ?? const <BankAccountSummary>[];
    final colors = Theme.of(context).colorScheme;

    return AppShell(
      title: 'Bank Reconciliation',
      actions: [
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(bankAccountsProvider),
        ),
      ],
      child: RefreshIndicator(
        onRefresh: () async => ref.invalidate(bankAccountsProvider),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'Bank Reconciliation',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              'Upload bank statements and match transactions.',
              style: TextStyle(color: colors.onSurfaceVariant),
            ),
            const SizedBox(height: 20),

            // Upload card
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Import Statement (CSV)',
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Paste CSV rows in format: Date, Description, Amount',
                      style: TextStyle(
                        fontSize: 12,
                        color: colors.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: 16),
                    DropdownButtonFormField<String>(
                      initialValue: _selectedAccountId,
                      decoration: const InputDecoration(
                        labelText: 'Select Bank Account',
                        isDense: true,
                      ),
                      items: [
                        for (final a in accounts)
                          DropdownMenuItem(
                            value: a.id,
                            child: Text('${a.name} (${a.bankName})'),
                          ),
                      ],
                      onChanged: (v) => setState(() => _selectedAccountId = v),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _filenameCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Statement Filename',
                        isDense: true,
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _csvCtrl,
                      maxLines: 5,
                      decoration: const InputDecoration(
                        labelText: 'CSV Content',
                        hintText: '2026-12-01,Customer Payment,15000',
                        alignLabelWithHint: true,
                      ),
                    ),
                    const SizedBox(height: 16),
                    FilledButton.icon(
                      onPressed: _uploading ? null : _importStatement,
                      icon: _uploading
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.upload_file_outlined, size: 18),
                      label: Text(
                        _uploading ? 'Importing...' : 'Upload & Reconcile',
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 24),

            Text(
              'Bank Accounts',
              style: Theme.of(context).textTheme.titleLarge?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 12),
            accountsAsync.when(
              loading: () => const Center(
                child: Padding(
                  padding: EdgeInsets.all(32),
                  child: CircularProgressIndicator(),
                ),
              ),
              error: (err, _) => Text('Failed to load accounts: $err'),
              data: (rows) {
                if (rows.isEmpty) {
                  return Card(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(
                        'No bank accounts found.',
                        style: TextStyle(color: colors.onSurfaceVariant),
                      ),
                    ),
                  );
                }
                return LayoutBuilder(
                  builder: (context, constraints) {
                    final cols = constraints.maxWidth >= 900
                        ? 3
                        : constraints.maxWidth >= 560
                            ? 2
                            : 1;
                    const spacing = 12.0;
                    final w =
                        (constraints.maxWidth - spacing * (cols - 1)) / cols;
                    return Wrap(
                      spacing: spacing,
                      runSpacing: spacing,
                      children: [
                        for (final acc in rows)
                          SizedBox(
                            width: w,
                            child: Card(
                              child: InkWell(
                                borderRadius: BorderRadius.circular(12),
                                onTap: () => setState(
                                  () => _selectedAccountId = acc.id,
                                ),
                                child: Padding(
                                  padding: const EdgeInsets.all(16),
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        acc.name,
                                        style: Theme.of(context)
                                            .textTheme
                                            .titleMedium
                                            ?.copyWith(
                                              fontWeight: FontWeight.w700,
                                            ),
                                      ),
                                      Text(
                                        acc.bankName,
                                        style: TextStyle(
                                          fontSize: 12,
                                          color: colors.onSurfaceVariant,
                                        ),
                                      ),
                                      const SizedBox(height: 12),
                                      Text(
                                        _currency.format(acc.balance),
                                        style: Theme.of(context)
                                            .textTheme
                                            .titleLarge
                                            ?.copyWith(
                                              fontWeight: FontWeight.w700,
                                              color: colors.primary,
                                            ),
                                      ),
                                      Text(
                                        'Current Balance',
                                        style: TextStyle(
                                          fontSize: 11,
                                          color: colors.onSurfaceVariant,
                                        ),
                                      ),
                                    ],
                                  ),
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
          ],
        ),
      ),
    );
  }
}
