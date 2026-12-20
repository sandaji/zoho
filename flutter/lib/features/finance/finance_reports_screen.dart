import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'finance_models.dart';

class FinanceReportsScreen extends ConsumerStatefulWidget {
  const FinanceReportsScreen({super.key});

  @override
  ConsumerState<FinanceReportsScreen> createState() =>
      _FinanceReportsScreenState();
}

class _FinanceReportsScreenState extends ConsumerState<FinanceReportsScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabCtrl;

  static final _currency = NumberFormat.currency(
    symbol: 'KES ',
    decimalDigits: 2,
  );
  static final _dateFmt = DateFormat('MMM d, yyyy');

  @override
  void initState() {
    super.initState();
    _tabCtrl = TabController(length: 3, vsync: this);
  }

  @override
  void dispose() {
    _tabCtrl.dispose();
    super.dispose();
  }

  void _refreshAll() {
    ref.invalidate(profitLossReportProvider);
    ref.invalidate(balanceSheetReportProvider);
    ref.invalidate(cashFlowReportProvider);
  }

  String _fmtDate(String raw) {
    final dt = DateTime.tryParse(raw);
    if (dt == null) return raw.isEmpty ? '-' : raw.split('T').first;
    return _dateFmt.format(dt);
  }

  @override
  Widget build(BuildContext context) {
    return AppShell(
      title: 'Financial Reports',
      actions: [
        IconButton(
          tooltip: 'Refresh Reports',
          icon: const Icon(Icons.refresh),
          onPressed: _refreshAll,
        ),
      ],
      bottom: TabBar(
        controller: _tabCtrl,
        tabs: const [
          Tab(text: 'Profit & Loss'),
          Tab(text: 'Balance Sheet'),
          Tab(text: 'Cash Flow'),
        ],
      ),
      child: TabBarView(
        controller: _tabCtrl,
        children: [
          _ProfitLossTab(currency: _currency),
          _BalanceSheetTab(currency: _currency),
          _CashFlowTab(currency: _currency, fmtDate: _fmtDate),
        ],
      ),
    );
  }
}

class _ProfitLossTab extends ConsumerWidget {
  final NumberFormat currency;
  const _ProfitLossTab({required this.currency});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final async = ref.watch(profitLossReportProvider);
    final colors = Theme.of(context).colorScheme;

    return async.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (err, _) => Padding(
        padding: const EdgeInsets.all(24),
        child: Text(
          'Failed to load Profit & Loss: $err',
          style: TextStyle(color: colors.error),
        ),
      ),
      data: (data) => ListView(
        padding: const EdgeInsets.all(24),
        children: [
          _SummaryRow(
            cards: [
              _ReportCard(
                'Total Revenue',
                currency.format(data.totalRevenue),
                Colors.green.shade300,
              ),
              _ReportCard(
                'Total Expenses',
                currency.format(data.totalExpenses),
                Colors.red.shade300,
              ),
              _ReportCard(
                'Net Income',
                currency.format(data.netIncome),
                data.netIncome >= 0
                    ? Colors.green.shade300
                    : Colors.red.shade300,
              ),
            ],
          ),
          const SizedBox(height: 20),
          Text(
            'Revenue (Income)',
            style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
          ),
          const SizedBox(height: 8),
          AppDataTable<ReportAccountItem>(
            rows: data.revenueItems,
            emptyMessage: 'No revenue transactions.',
            columns: [
              AppTableColumn(
                label: 'Code',
                cellBuilder: (a) => Text(
                  a.accountCode,
                  style: const TextStyle(fontFamily: 'monospace'),
                ),
              ),
              AppTableColumn(
                label: 'Account Name',
                cellBuilder: (a) => Text(a.accountName),
              ),
              AppTableColumn(
                label: 'Amount',
                numeric: true,
                cellBuilder: (a) => Text(currency.format(a.amount)),
              ),
            ],
          ),
          const SizedBox(height: 20),
          Text(
            'Expenses',
            style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
          ),
          const SizedBox(height: 8),
          AppDataTable<ReportAccountItem>(
            rows: data.expenseItems,
            emptyMessage: 'No expense transactions.',
            columns: [
              AppTableColumn(
                label: 'Code',
                cellBuilder: (a) => Text(
                  a.accountCode,
                  style: const TextStyle(fontFamily: 'monospace'),
                ),
              ),
              AppTableColumn(
                label: 'Account Name',
                cellBuilder: (a) => Text(a.accountName),
              ),
              AppTableColumn(
                label: 'Amount',
                numeric: true,
                cellBuilder: (a) => Text(currency.format(a.amount)),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _BalanceSheetTab extends ConsumerWidget {
  final NumberFormat currency;
  const _BalanceSheetTab({required this.currency});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final async = ref.watch(balanceSheetReportProvider);
    final colors = Theme.of(context).colorScheme;

    return async.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (err, _) => Padding(
        padding: const EdgeInsets.all(24),
        child: Text(
          'Failed to load Balance Sheet: $err',
          style: TextStyle(color: colors.error),
        ),
      ),
      data: (data) => ListView(
        padding: const EdgeInsets.all(24),
        children: [
          _SummaryRow(
            cards: [
              _ReportCard(
                'Total Assets',
                currency.format(data.totalAssets),
                Colors.blue.shade300,
              ),
              _ReportCard(
                'Total Liabilities',
                currency.format(data.totalLiabilities),
                Colors.amber.shade300,
              ),
              _ReportCard(
                'Total Equity',
                currency.format(data.totalEquity),
                Colors.green.shade300,
              ),
            ],
          ),
          const SizedBox(height: 20),
          _BsSection('Assets', data.assets, currency),
          const SizedBox(height: 20),
          _BsSection('Liabilities', data.liabilities, currency),
          const SizedBox(height: 20),
          _BsSection('Equity', data.equity, currency),
        ],
      ),
    );
  }
}

class _BsSection extends StatelessWidget {
  final String title;
  final List<ReportAccountItem> rows;
  final NumberFormat currency;
  const _BsSection(this.title, this.rows, this.currency);

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: Theme.of(context).textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w700,
              ),
        ),
        const SizedBox(height: 8),
        AppDataTable<ReportAccountItem>(
          rows: rows,
          emptyMessage: 'No active accounts.',
          columns: [
            AppTableColumn(
              label: 'Code',
              cellBuilder: (a) => Text(
                a.accountCode,
                style: const TextStyle(fontFamily: 'monospace'),
              ),
            ),
            AppTableColumn(
              label: 'Account Name',
              cellBuilder: (a) => Text(a.accountName),
            ),
            AppTableColumn(
              label: 'Balance',
              numeric: true,
              cellBuilder: (a) => Text(currency.format(a.amount)),
            ),
          ],
        ),
      ],
    );
  }
}

class _CashFlowTab extends ConsumerWidget {
  final NumberFormat currency;
  final String Function(String) fmtDate;
  const _CashFlowTab({required this.currency, required this.fmtDate});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final async = ref.watch(cashFlowReportProvider);
    final colors = Theme.of(context).colorScheme;

    return async.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (err, _) => Padding(
        padding: const EdgeInsets.all(24),
        child: Text(
          'Failed to load Cash Flow: $err',
          style: TextStyle(color: colors.error),
        ),
      ),
      data: (data) => ListView(
        padding: const EdgeInsets.all(24),
        children: [
          _SummaryRow(
            cards: [
              _ReportCard(
                'Total Cash In',
                currency.format(data.cashIn),
                Colors.green.shade300,
              ),
              _ReportCard(
                'Total Cash Out',
                currency.format(data.cashOut),
                Colors.red.shade300,
              ),
              _ReportCard(
                'Net Change in Cash',
                currency.format(data.netChange),
                data.netChange >= 0
                    ? Colors.green.shade300
                    : Colors.red.shade300,
              ),
            ],
          ),
          const SizedBox(height: 20),
          AppDataTable<CashFlowEntryItem>(
            rows: data.details,
            emptyMessage: 'No cash transactions found.',
            columns: [
              AppTableColumn(
                label: 'Date',
                sortKey: (e) => e.date,
                cellBuilder: (e) => Text(fmtDate(e.date)),
              ),
              AppTableColumn(
                label: 'Description',
                cellBuilder: (e) => Text(e.description),
              ),
              AppTableColumn(
                label: 'Account',
                cellBuilder: (e) => Text(e.account),
              ),
              AppTableColumn(
                label: 'Amount',
                numeric: true,
                sortKey: (e) => e.amount,
                cellBuilder: (e) => Text(
                  currency.format(e.amount),
                  style: TextStyle(
                    fontWeight: FontWeight.w600,
                    color: e.amount >= 0
                        ? Colors.green.shade300
                        : Colors.red.shade300,
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _SummaryRow extends StatelessWidget {
  final List<_ReportCard> cards;
  const _SummaryRow({required this.cards});

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final cols = constraints.maxWidth >= 720 ? cards.length : 1;
        const spacing = 12.0;
        final w = (constraints.maxWidth - spacing * (cols - 1)) / cols;
        return Wrap(
          spacing: spacing,
          runSpacing: spacing,
          children: [
            for (final c in cards) SizedBox(width: w, child: c),
          ],
        );
      },
    );
  }
}

class _ReportCard extends StatelessWidget {
  final String label;
  final String value;
  final Color color;
  const _ReportCard(this.label, this.value, this.color);

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label.toUpperCase(),
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: colors.onSurfaceVariant,
                    letterSpacing: 0.6,
                    fontWeight: FontWeight.w600,
                  ),
            ),
            const SizedBox(height: 8),
            Text(
              value,
              style: Theme.of(context).textTheme.titleLarge?.copyWith(
                    fontWeight: FontWeight.w700,
                    color: color,
                  ),
            ),
          ],
        ),
      ),
    );
  }
}
