import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'finance_models.dart';

class FinanceTransactionsScreen extends ConsumerStatefulWidget {
  const FinanceTransactionsScreen({super.key});

  @override
  ConsumerState<FinanceTransactionsScreen> createState() =>
      _FinanceTransactionsScreenState();
}

class _FinanceTransactionsScreenState
    extends ConsumerState<FinanceTransactionsScreen> {
  final _searchCtrl = TextEditingController();
  static final _currency = NumberFormat.currency(
    symbol: 'KSh ',
    decimalDigits: 0,
  );

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final txAsync = ref.watch(financeTransactionsProvider);
    final colors = Theme.of(context).colorScheme;
    final query = _searchCtrl.text.trim().toLowerCase();

    return AppShell(
      title: 'Transactions',
      actions: [
        IconButton(
          tooltip: 'Back to Finance',
          icon: const Icon(Icons.arrow_back),
          onPressed: () => context.go('/finance'),
        ),
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(financeTransactionsProvider),
        ),
      ],
      child: RefreshIndicator(
        onRefresh: () async => ref.invalidate(financeTransactionsProvider),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'Transactions',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _searchCtrl,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(
                hintText: 'Search description, category, or reference...',
                prefixIcon: Icon(Icons.search),
              ),
            ),
            const SizedBox(height: 18),
            txAsync.when(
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
                    'Failed to load transactions: $err',
                    style: TextStyle(color: colors.onErrorContainer),
                  ),
                ),
              ),
              data: (rows) {
                final filtered = rows.where((t) {
                  if (query.isEmpty) return true;
                  return t.description.toLowerCase().contains(query) ||
                      t.category.toLowerCase().contains(query) ||
                      t.reference.toLowerCase().contains(query);
                }).toList();

                return AppDataTable<FinanceTransaction>(
                  rows: filtered,
                  emptyIcon: Icons.receipt_long_outlined,
                  emptyMessage: 'No matching transactions.',
                  columns: [
                    AppTableColumn(
                      label: 'Date',
                      sortKey: (t) => t.date,
                      cellBuilder: (t) => Text(t.date.split('T').first),
                    ),
                    AppTableColumn(
                      label: 'Description',
                      sortKey: (t) => t.description.toLowerCase(),
                      cellBuilder: (t) => Text(
                        t.description,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Category',
                      cellBuilder: (t) => Text(
                        t.category,
                        style: TextStyle(color: colors.onSurfaceVariant),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Type',
                      cellBuilder: (t) => Text(t.type),
                    ),
                    AppTableColumn(
                      label: 'Reference',
                      cellBuilder: (t) => Text(
                        t.reference,
                        style: TextStyle(
                          fontFamily: 'monospace',
                          color: colors.onSurfaceVariant,
                        ),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Amount',
                      numeric: true,
                      sortKey: (t) => t.amount,
                      cellBuilder: (t) => Text(
                        currencyFormat(_currency, t.amount),
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Status',
                      cellBuilder: (t) => Text(
                        t.status.toUpperCase(),
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                              color: colors.onSurfaceVariant,
                            ),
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

  String currencyFormat(NumberFormat fmt, double v) => fmt.format(v);
}
