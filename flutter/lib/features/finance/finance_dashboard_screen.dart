import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'finance_models.dart';

class FinanceDashboardScreen extends ConsumerStatefulWidget {
  const FinanceDashboardScreen({super.key});

  @override
  ConsumerState<FinanceDashboardScreen> createState() =>
      _FinanceDashboardScreenState();
}

class _FinanceDashboardScreenState
    extends ConsumerState<FinanceDashboardScreen> {
  static final _currency = NumberFormat.currency(
    symbol: 'KSh ',
    decimalDigits: 0,
  );

  void _refreshAll() {
    ref.invalidate(financialSummaryProvider);
    ref.invalidate(financeTransactionsProvider);
    ref.invalidate(bankAccountsProvider);
    ref.invalidate(financeAlertsProvider);
    ref.invalidate(plPreviewProvider);
    ref.invalidate(taxSummaryProvider);
  }

  String _compact(double value) {
    final abs = value.abs();
    final sign = value < 0 ? '-' : '';
    if (abs >= 1e9) return '${sign}KSh ${(abs / 1e9).toStringAsFixed(1)}B';
    if (abs >= 1e6) return '${sign}KSh ${(abs / 1e6).toStringAsFixed(1)}M';
    if (abs >= 1e3) return '${sign}KSh ${(abs / 1e3).toStringAsFixed(1)}K';
    return _currency.format(value);
  }

  @override
  Widget build(BuildContext context) {
    final summaryAsync = ref.watch(financialSummaryProvider);
    final summary = summaryAsync.value ?? const FinancialSummary();
    final colors = Theme.of(context).colorScheme;
    final netAR = summary.accountsReceivable - summary.accountsPayable;

    return AppShell(
      title: 'Finance',
      actions: [
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: _refreshAll,
        ),
        const SizedBox(width: 8),
      ],
      child: DefaultTabController(
        length: 3,
        child: RefreshIndicator(
          onRefresh: () async => _refreshAll(),
          child: ListView(
            padding: const EdgeInsets.all(24),
            children: [
              Text(
                'Finance',
                style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
              const SizedBox(height: 4),
              Text(
                'General ledger, receivables, payables, banking, and tax summary.',
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
              ),
              if (summaryAsync.hasError) ...[
                const SizedBox(height: 14),
                Card(
                  color: colors.errorContainer,
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Text(
                      'Failed to load financial summary. Pull down or tap Refresh to retry.',
                      style: TextStyle(color: colors.onErrorContainer),
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 18),

              // 6 Executive Summary KPI Cards (matching web finance/page.tsx)
              LayoutBuilder(
                builder: (context, constraints) {
                  final cols = constraints.maxWidth >= 1050
                      ? 6
                      : constraints.maxWidth >= 680
                          ? 3
                          : 2;
                  const spacing = 12.0;
                  final width =
                      (constraints.maxWidth - spacing * (cols - 1)) / cols;
                  final expenseRatio = summary.revenue > 0
                      ? '${((summary.expenses / summary.revenue) * 100).toStringAsFixed(1)}% of rev'
                      : '—';
                  return Wrap(
                    spacing: spacing,
                    runSpacing: spacing,
                    children: [
                      _FinKpiCard(
                        width: width,
                        title: 'Revenue',
                        value: _compact(summary.revenue),
                        subtitle: '${summary.salesCount} sales',
                        icon: Icons.trending_up,
                        color: const Color(0xFF22C55E),
                      ),
                      _FinKpiCard(
                        width: width,
                        title: 'Expenses',
                        value: _compact(summary.expenses),
                        subtitle: expenseRatio,
                        icon: Icons.trending_down,
                        color: const Color(0xFFF43F5E),
                      ),
                      _FinKpiCard(
                        width: width,
                        title: 'Net Income',
                        value: _compact(summary.profit),
                        subtitle: '${summary.netMargin.toStringAsFixed(1)}% margin',
                        icon: Icons.attach_money,
                        color: const Color(0xFF38BDF8),
                      ),
                      _FinKpiCard(
                        width: width,
                        title: 'Cash Position',
                        value: _compact(summary.cashBalance),
                        subtitle: 'Bank accounts',
                        icon: Icons.account_balance_outlined,
                        color: colors.primary,
                      ),
                      _FinKpiCard(
                        width: width,
                        title: 'AR Outstanding',
                        value: _compact(summary.accountsReceivable),
                        subtitle: 'Owed to you',
                        icon: Icons.receipt_long_outlined,
                        color: const Color(0xFFF59E0B),
                      ),
                      _FinKpiCard(
                        width: width,
                        title: 'AP Outstanding',
                        value: _compact(summary.accountsPayable),
                        subtitle: 'Net ${netAR >= 0 ? '+' : ''}${_compact(netAR)}',
                        icon: Icons.description_outlined,
                        color: colors.onSurfaceVariant,
                      ),
                    ],
                  );
                },
              ),
              const SizedBox(height: 22),

              // Tabs matching web Finance page
              const TabBar(
                isScrollable: true,
                tabAlignment: TabAlignment.start,
                tabs: [
                  Tab(text: 'Overview'),
                  Tab(text: 'Banking & Tax'),
                  Tab(text: 'Performance'),
                ],
              ),
              const SizedBox(height: 16),

              SizedBox(
                height: 520,
                child: TabBarView(
                  children: [
                    _OverviewTab(currency: _currency),
                    _BankingTaxTab(currency: _currency),
                    _PerformanceTab(currency: _currency),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _OverviewTab extends ConsumerWidget {
  final NumberFormat currency;

  const _OverviewTab({required this.currency});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final alertsAsync = ref.watch(financeAlertsProvider);
    final txAsync = ref.watch(financeTransactionsProvider);
    final colors = Theme.of(context).colorScheme;
    final alerts = alertsAsync.value ?? const [];

    return ListView(
      children: [
        if (alerts.isNotEmpty) ...[
          for (final a in alerts.take(4))
            Card(
              margin: const EdgeInsets.only(bottom: 8),
              child: ListTile(
                dense: true,
                leading: Icon(
                  Icons.warning_amber_outlined,
                  color: a.severity == 'error'
                      ? colors.error
                      : const Color(0xFFF59E0B),
                ),
                title: Text(
                  a.title,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                subtitle: Text(a.message),
              ),
            ),
          const SizedBox(height: 12),
        ],
        Text(
          'Recent Transactions',
          style: Theme.of(context).textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w700,
              ),
        ),
        const SizedBox(height: 10),
        txAsync.when(
          loading: () => const Center(
            child: Padding(
              padding: EdgeInsets.all(32),
              child: CircularProgressIndicator(),
            ),
          ),
          error: (err, _) => Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Text(
                'Failed to load transactions: $err',
                style: TextStyle(color: colors.error),
              ),
            ),
          ),
          data: (rows) => AppDataTable<FinanceTransaction>(
            rows: rows,
            initialRowsPerPage: 10,
            emptyIcon: Icons.receipt_long_outlined,
            emptyMessage: 'No financial transactions found.',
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
                  currency.format(t.amount),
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
          ),
        ),
      ],
    );
  }
}

class _BankingTaxTab extends ConsumerWidget {
  final NumberFormat currency;

  const _BankingTaxTab({required this.currency});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final banksAsync = ref.watch(bankAccountsProvider);
    final taxAsync = ref.watch(taxSummaryProvider);
    final colors = Theme.of(context).colorScheme;
    final tax = taxAsync.value;

    return ListView(
      children: [
        Text(
          'Bank Accounts',
          style: Theme.of(context).textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w700,
              ),
        ),
        const SizedBox(height: 10),
        banksAsync.when(
          loading: () => const Center(
            child: Padding(
              padding: EdgeInsets.all(24),
              child: CircularProgressIndicator(),
            ),
          ),
          error: (err, _) => Text('Failed to load bank accounts: $err'),
          data: (accounts) {
            if (accounts.isEmpty) {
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
            return Column(
              children: [
                for (final acc in accounts)
                  Card(
                    margin: const EdgeInsets.only(bottom: 10),
                    child: ListTile(
                      leading: const Icon(Icons.account_balance_outlined),
                      title: Text(
                        acc.name,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      subtitle: Text(
                        [acc.bankName, acc.accountNumber]
                            .where((s) => s.isNotEmpty)
                            .join(' • '),
                      ),
                      trailing: Text(
                        currency.format(acc.balance),
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ),
              ],
            );
          },
        ),
        const SizedBox(height: 20),
        Text(
          'Tax Summary',
          style: Theme.of(context).textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w700,
              ),
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: tax == null
                ? Text(
                    'Tax summary unavailable.',
                    style: TextStyle(color: colors.onSurfaceVariant),
                  )
                : Column(
                    children: [
                      _MetricRow(
                        label: 'Tax Collected (Output)',
                        value: currency.format(tax.taxCollected),
                      ),
                      const Divider(height: 20),
                      _MetricRow(
                        label: 'Tax Paid (Input)',
                        value: currency.format(tax.taxPaid),
                      ),
                      const Divider(height: 20),
                      _MetricRow(
                        label: 'Net Tax Liability',
                        value: currency.format(tax.netTaxLiability),
                        bold: true,
                      ),
                    ],
                  ),
          ),
        ),
      ],
    );
  }
}

class _PerformanceTab extends ConsumerWidget {
  final NumberFormat currency;

  const _PerformanceTab({required this.currency});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final plAsync = ref.watch(plPreviewProvider);
    final colors = Theme.of(context).colorScheme;
    final pl = plAsync.value;

    return ListView(
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Profit & Loss Preview',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                ),
                const SizedBox(height: 16),
                if (plAsync.isLoading)
                  const Center(child: CircularProgressIndicator())
                else if (pl == null)
                  Text(
                    'P&L preview unavailable.',
                    style: TextStyle(color: colors.onSurfaceVariant),
                  )
                else ...[
                  _MetricRow(
                    label: 'Revenue',
                    value: currency.format(pl.revenue),
                  ),
                  const Divider(height: 20),
                  _MetricRow(
                    label: 'Gross Profit',
                    value: currency.format(pl.grossProfit),
                  ),
                  const Divider(height: 20),
                  _MetricRow(
                    label: 'Expenses',
                    value: currency.format(pl.expenses),
                  ),
                  const Divider(height: 20),
                  _MetricRow(
                    label: 'Net Income',
                    value: currency.format(pl.netIncome),
                    bold: true,
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _MetricRow extends StatelessWidget {
  final String label;
  final String value;
  final bool bold;

  const _MetricRow({
    required this.label,
    required this.value,
    this.bold = false,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: TextStyle(
            fontWeight: bold ? FontWeight.w700 : FontWeight.w500,
          ),
        ),
        Text(
          value,
          style: TextStyle(
            fontWeight: bold ? FontWeight.w700 : FontWeight.w600,
          ),
        ),
      ],
    );
  }
}

class _FinKpiCard extends StatelessWidget {
  final double width;
  final String title;
  final String value;
  final String subtitle;
  final IconData icon;
  final Color color;

  const _FinKpiCard({
    required this.width,
    required this.title,
    required this.value,
    required this.subtitle,
    required this.icon,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return SizedBox(
      width: width,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                            color: colors.onSurfaceVariant,
                            fontWeight: FontWeight.w600,
                          ),
                    ),
                  ),
                  Icon(icon, size: 16, color: color),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                value,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
              const SizedBox(height: 2),
              Text(
                subtitle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
