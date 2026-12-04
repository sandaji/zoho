import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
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
  final response =
      await api.get<Map<String, dynamic>>('/dashboard/summary');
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
        error: (e, _) => Center(child: Text('Failed to load dashboard: $e')),
        data: (summary) => RefreshIndicator(
          onRefresh: () => ref.refresh(dashboardProvider.future),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              // KPI cards
              _KpiRow(summary: summary),
              const SizedBox(height: 20),

              // Sales chart
              Text('Last 7 Days',
                  style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 8),
              SizedBox(
                height: 200,
                child: _SalesBarChart(stats: summary.dailyStats),
              ),
              const SizedBox(height: 24),

              // Quick actions
              Text('Quick Actions',
                  style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 8),
              _QuickActions(),
            ],
          ),
        ),
      ),
    );
  }
}

// ── KPI row ───────────────────────────────────────────────────────────────────

class _KpiRow extends StatelessWidget {
  final DashboardSummary summary;
  const _KpiRow({required this.summary});

  @override
  Widget build(BuildContext context) {
    final fmt = NumberFormat.compact(locale: 'en');
    return Row(
      children: [
        Expanded(
          child: _KpiCard(
            label: "Today",
            value: "${AppConfig.currencySymbol} ${fmt.format(summary.todaySales)}",
            icon: Icons.today,
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: _KpiCard(
            label: "This Week",
            value: "${AppConfig.currencySymbol} ${fmt.format(summary.weekSales)}",
            icon: Icons.calendar_view_week,
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: _KpiCard(
            label: "This Month",
            value: "${AppConfig.currencySymbol} ${fmt.format(summary.monthSales)}",
            icon: Icons.calendar_month,
          ),
        ),
      ],
    );
  }
}

class _KpiCard extends StatelessWidget {
  final String label;
  final String value;
  final IconData icon;
  const _KpiCard(
      {required this.label, required this.value, required this.icon});

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon,
                size: 20, color: Theme.of(context).colorScheme.primary),
            const SizedBox(height: 8),
            Text(value,
                style: Theme.of(context)
                    .textTheme
                    .titleSmall!
                    .copyWith(fontWeight: FontWeight.bold)),
            const SizedBox(height: 2),
            Text(label,
                style: Theme.of(context).textTheme.bodySmall),
          ],
        ),
      ),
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

    final maxY = stats.map((s) => s.total).fold(0.0, (a, b) => a > b ? a : b);
    final color = Theme.of(context).colorScheme.primary;
    final dayFmt = DateFormat('E');

    return BarChart(
      BarChartData(
        maxY: maxY * 1.2,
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
        gridData: const FlGridData(show: false),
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
                    width: 18,
                    borderRadius: const BorderRadius.vertical(
                        top: Radius.circular(4)),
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
  @override
  Widget build(BuildContext context) {
    final actions = [
      (icon: Icons.point_of_sale, label: 'New Sale', route: '/products'),
      (icon: Icons.request_quote_outlined, label: 'Quotations', route: '/quotations'),
    ];

    return Wrap(
      spacing: 10,
      runSpacing: 10,
      children: actions
          .map(
            (a) => ActionChip(
              avatar: Icon(a.icon, size: 18),
              label: Text(a.label),
              onPressed: () => context.go(a.route),
            ),
          )
          .toList(),
    );
  }
}
