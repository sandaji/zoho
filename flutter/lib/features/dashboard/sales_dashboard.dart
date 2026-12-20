import 'package:fl_chart/fl_chart.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../core/api_client.dart';
import '../../core/config.dart';
import '../../widgets/app_shell.dart';

// ── Models ────────────────────────────────────────────────────────────────────

class DashboardSummary {
  final double todaySales;
  final double weekSales;
  final double monthSales;
  final int totalInvoices;
  final int pendingQuotations;
  final List<DailyStat> dailyStats;

  const DashboardSummary({
    required this.todaySales,
    required this.weekSales,
    required this.monthSales,
    required this.totalInvoices,
    required this.pendingQuotations,
    required this.dailyStats,
  });

  factory DashboardSummary.fromJson(Map<String, dynamic> json) {
    return DashboardSummary(
      todaySales: (json['today_sales'] as num).toDouble(),
      weekSales: (json['week_sales'] as num).toDouble(),
      monthSales: (json['month_sales'] as num).toDouble(),
      totalInvoices: json['total_invoices'] as int,
      pendingQuotations: json['pending_quotations'] as int,
      dailyStats: (json['daily_stats'] as List? ?? [])
          .map((e) => DailyStat.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class DailyStat {
  final DateTime date;
  final double total;

  const DailyStat({required this.date, required this.total});

  factory DailyStat.fromJson(Map<String, dynamic> json) => DailyStat(
    date: DateTime.parse(json['date'] as String),
    total: (json['total'] as num).toDouble(),
  );
}

// ── Provider ──────────────────────────────────────────────────────────────────

final dashboardProvider = FutureProvider<DashboardSummary>((ref) async {
  final api = ref.watch(apiClientProvider);
  final response = await api.get<Map<String, dynamic>>('/dashboard/summary');
  return DashboardSummary.fromJson(response.data!);
});

// ── Screen ────────────────────────────────────────────────────────────────────

class SalesDashboard extends ConsumerWidget {
  const SalesDashboard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final async = ref.watch(dashboardProvider);

    return AppShell(
      title: 'Dashboard',
      actions: [
        IconButton(
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(dashboardProvider),
        ),
      ],
      child: async.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (_, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  Icons.cloud_off_outlined,
                  size: 40,
                  color: Theme.of(context).colorScheme.outline,
                ),
                const SizedBox(height: 12),
                Text(
                  'Dashboard is unavailable',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 6),
                Text(
                  'Check your connection and try again.',
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
                const SizedBox(height: 16),
                FilledButton.tonalIcon(
                  onPressed: () => ref.invalidate(dashboardProvider),
                  icon: const Icon(Icons.refresh),
                  label: const Text('Try again'),
                ),
              ],
            ),
          ),
        ),
        data: (summary) => RefreshIndicator(
          onRefresh: () => ref.refresh(dashboardProvider.future),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'Sales overview',
                    style: Theme.of(context).textTheme.titleLarge
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  Text(
                    DateFormat('EEE, d MMM').format(DateTime.now()),
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: Theme.of(context).colorScheme.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              _KpiGrid(summary: summary),
              const SizedBox(height: 28),
              _SectionHeading(
                title: 'Sales trend',
                subtitle: 'Daily revenue · last 7 days',
              ),
              const SizedBox(height: 12),
              Card(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 18, 16, 12),
                  child: SizedBox(
                    height: 210,
                    child: _SalesBarChart(stats: summary.dailyStats),
                  ),
                ),
              ),
              const SizedBox(height: 28),
              _SectionHeading(
                title: 'Quick actions',
                subtitle: 'Jump back into your workflow',
              ),
              const SizedBox(height: 12),
              const _QuickActions(),
            ],
          ),
        ),
      ),
    );
  }
}

// ── KPI cards ─────────────────────────────────────────────────────────────────

class _KpiGrid extends StatelessWidget {
  final DashboardSummary summary;
  const _KpiGrid({required this.summary});

  @override
  Widget build(BuildContext context) {
    final fmt = NumberFormat.compact(locale: 'en');
    final metrics = [
      _Metric(
        label: "Today's sales",
        value: '${AppConfig.currencySymbol} ${fmt.format(summary.todaySales)}',
        icon: Icons.today_outlined,
      ),
      _Metric(
        label: 'This week',
        value: '${AppConfig.currencySymbol} ${fmt.format(summary.weekSales)}',
        icon: Icons.calendar_view_week_outlined,
      ),
      _Metric(
        label: 'This month',
        value: '${AppConfig.currencySymbol} ${fmt.format(summary.monthSales)}',
        icon: Icons.calendar_month_outlined,
      ),
      _Metric(
        label: 'Invoices issued',
        value: NumberFormat.decimalPattern().format(summary.totalInvoices),
        icon: Icons.receipt_long_outlined,
      ),
      _Metric(
        label: 'Open quotations',
        value: NumberFormat.decimalPattern().format(summary.pendingQuotations),
        icon: Icons.request_quote_outlined,
      ),
    ];

    return LayoutBuilder(
      builder: (context, constraints) {
        final columns = constraints.maxWidth >= 1100
            ? 5
            : constraints.maxWidth >= 760
            ? 3
            : 2;
        const spacing = 12.0;
        final width =
            (constraints.maxWidth - spacing * (columns - 1)) / columns;

        return Wrap(
          spacing: spacing,
          runSpacing: spacing,
          children: metrics
              .map(
                (metric) => SizedBox(
                  width: width,
                  child: _KpiCard(metric: metric),
                ),
              )
              .toList(),
        );
      },
    );
  }
}

class _Metric {
  final String label;
  final String value;
  final IconData icon;
  const _Metric({required this.label, required this.value, required this.icon});
}

class _KpiCard extends StatelessWidget {
  final _Metric metric;
  const _KpiCard({required this.metric});

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.all(9),
              decoration: BoxDecoration(
                color: Theme.of(context).colorScheme.primaryContainer,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(
                metric.icon,
                size: 19,
                color: Theme.of(context).colorScheme.primary,
              ),
            ),
            const SizedBox(height: 16),
            Text(
              metric.value,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w700,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
            const SizedBox(height: 4),
            Text(
              metric.label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: Theme.of(context).colorScheme.onSurfaceVariant,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SectionHeading extends StatelessWidget {
  final String title;
  final String subtitle;
  const _SectionHeading({required this.title, required this.subtitle});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: Theme.of(context).textTheme.titleMedium
              ?.copyWith(fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 2),
        Text(
          subtitle,
          style: Theme.of(context).textTheme.bodySmall
              ?.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant),
        ),
      ],
    );
  }
}

// ── Bar chart ─────────────────────────────────────────────────────────────────

class _SalesBarChart extends StatelessWidget {
  final List<DailyStat> stats;
  const _SalesBarChart({required this.stats});

  @override
  Widget build(BuildContext context) {
    if (stats.isEmpty) {
      return const Center(child: Text('No data'));
    }

    final highestValue = stats
        .map((s) => s.total)
        .fold(0.0, (a, b) => a > b ? a : b);
    final maxY = highestValue > 0 ? highestValue * 1.2 : 1.0;
    final color = Theme.of(context).colorScheme.primary;
    final dayFmt = DateFormat('E');

    return BarChart(
      BarChartData(
        maxY: maxY,
        barTouchData: BarTouchData(enabled: true),
        titlesData: FlTitlesData(
          leftTitles: const AxisTitles(
            sideTitles: SideTitles(showTitles: false),
          ),
          rightTitles: const AxisTitles(
            sideTitles: SideTitles(showTitles: false),
          ),
          topTitles: const AxisTitles(
            sideTitles: SideTitles(showTitles: false),
          ),
          bottomTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              getTitlesWidget: (value, meta) {
                final i = value.toInt();
                if (i < 0 || i >= stats.length) {
                  return const SizedBox.shrink();
                }
                return Text(
                  dayFmt.format(stats[i].date),
                  style: Theme.of(context).textTheme.labelSmall,
                );
              },
            ),
          ),
        ),
        borderData: FlBorderData(show: false),
        gridData: FlGridData(
          show: true,
          drawVerticalLine: false,
          getDrawingHorizontalLine: (_) => FlLine(
            color: Theme.of(context).colorScheme.outlineVariant
                .withValues(alpha: 0.5),
            strokeWidth: 1,
          ),
        ),
        barGroups: stats
            .asMap()
            .entries
            .map(
              (e) => BarChartGroupData(
                x: e.key,
                barRods: [
                  BarChartRodData(
                    toY: e.value.total,
                    color: color,
                    width: 22,
                    borderRadius: const BorderRadius.vertical(
                      top: Radius.circular(4),
                    ),
                  ),
                ],
              ),
            )
            .toList(),
      ),
    );
  }
}

// ── Quick actions ─────────────────────────────────────────────────────────────

class _QuickActions extends StatelessWidget {
  const _QuickActions();

  @override
  Widget build(BuildContext context) {
    final actions = [
      (icon: Icons.point_of_sale, label: 'New Sale', route: '/products'),
      (
        icon: Icons.receipt_long_outlined,
        label: 'Transactions',
        route: '/pos/transactions',
      ),
    ];

    return Wrap(
      spacing: 10,
      runSpacing: 10,
      children: actions.map((a) {
        if (a.route == '/products') {
          return FilledButton.icon(
            icon: Icon(a.icon),
            label: Text(a.label),
            onPressed: () => context.go(a.route),
          );
        }
        return OutlinedButton.icon(
          icon: Icon(a.icon),
          label: Text(a.label),
          onPressed: () => context.go(a.route),
        );
      }).toList(),
    );
  }
}
