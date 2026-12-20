import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'finance_models.dart';

class _AgingRow {
  final String label;
  final double amount;
  final bool isTotal;
  const _AgingRow(this.label, this.amount, {this.isTotal = false});
}

class FinanceAgingScreen extends ConsumerWidget {
  const FinanceAgingScreen({super.key});

  static final _currency = NumberFormat.currency(
    symbol: 'KSh ',
    decimalDigits: 2,
  );

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final agingAsync = ref.watch(arAgingReportProvider);
    final colors = Theme.of(context).colorScheme;

    return AppShell(
      title: 'Aging Report',
      actions: [
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(arAgingReportProvider),
        ),
      ],
      child: RefreshIndicator(
        onRefresh: () async => ref.invalidate(arAgingReportProvider),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'Receivables Aging Report',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              'Outstanding customer balances grouped by days past due.',
              style: TextStyle(color: colors.onSurfaceVariant),
            ),
            const SizedBox(height: 20),
            agingAsync.when(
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
                    'Could not load the aging report: $err',
                    style: TextStyle(color: colors.onErrorContainer),
                  ),
                ),
              ),
              data: (report) {
                final rows = <_AgingRow>[
                  _AgingRow('Not yet due', report.current),
                  _AgingRow('1-30 days', report.days1To30),
                  _AgingRow('31-60 days', report.days31To60),
                  _AgingRow('61-90 days', report.days61To90),
                  _AgingRow('Over 90 days', report.over90Days),
                  _AgingRow('Total outstanding', report.total, isTotal: true),
                ];

                return AppDataTable<_AgingRow>(
                  rows: rows,
                  initialRowsPerPage: 10,
                  columns: [
                    AppTableColumn(
                      label: 'Aging Bucket',
                      cellBuilder: (r) => Text(
                        r.label,
                        style: TextStyle(
                          fontWeight:
                              r.isTotal ? FontWeight.w700 : FontWeight.w500,
                        ),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Amount',
                      numeric: true,
                      cellBuilder: (r) => Text(
                        _currency.format(r.amount),
                        style: TextStyle(
                          fontWeight:
                              r.isTotal ? FontWeight.w700 : FontWeight.w500,
                          color: r.isTotal
                              ? colors.primary
                              : (r.label == 'Over 90 days' && r.amount > 0
                                  ? Colors.red.shade300
                                  : null),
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
}
