import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../widgets/app_shell.dart';
import 'hr_models.dart';

class HrDashboardScreen extends ConsumerWidget {
  const HrDashboardScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final statsAsync = ref.watch(hrStatsProvider);
    final stats = statsAsync.value ?? const HrStats();
    final colors = Theme.of(context).colorScheme;

    final modules = [
      _HrModuleTileData(
        title: 'Recruitment',
        description: 'Manage job postings, applicants, and interviews.',
        icon: Icons.work_outline,
        route: '/hr/recruitment',
        color: const Color(0xFF3B82F6),
        badge: '${stats.activeJobPostings} Active Postings',
      ),
      _HrModuleTileData(
        title: 'Performance',
        description: 'Track employee goals and record evaluations.',
        icon: Icons.trending_up,
        route: '/hr/performance',
        color: const Color(0xFF22C55E),
        badge: '${stats.upcomingEvaluations} Pending Reviews',
      ),
      _HrModuleTileData(
        title: 'Benefits',
        description: 'Manage employee benefit programs and enrollments.',
        icon: Icons.favorite_outline,
        route: '/hr/benefits',
        color: const Color(0xFFF43F5E),
        badge: 'Benefit Plans',
      ),
      _HrModuleTileData(
        title: 'Leave Management',
        description: 'Approve time-off requests and track balances.',
        icon: Icons.calendar_today_outlined,
        route: '/hr/leave',
        color: const Color(0xFFF59E0B),
        badge: '${stats.pendingLeaveRequests} Pending Requests',
      ),
      _HrModuleTileData(
        title: 'Attendance',
        description: 'Clock in/out and review monthly attendance logs.',
        icon: Icons.access_time_outlined,
        route: '/hr/attendance',
        color: const Color(0xFF06B6D4),
        badge: 'Daily Tracking',
      ),
      _HrModuleTileData(
        title: 'Employee Directory',
        description: 'View and manage employee profiles and departments.',
        icon: Icons.groups_outlined,
        route: '/hr/employees',
        color: const Color(0xFFA855F7),
        badge: '${stats.totalEmployees} Total Staff',
      ),
      _HrModuleTileData(
        title: 'Reports & Analytics',
        description: 'Generate insights and preview HR reports.',
        icon: Icons.bar_chart_outlined,
        route: '/hr/reports',
        color: const Color(0xFF6366F1),
        badge: '4 Report Types',
      ),
    ];

    return AppShell(
      title: 'HR Management',
      actions: [
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(hrStatsProvider),
        ),
        const SizedBox(width: 8),
        FilledButton.icon(
          onPressed: () => context.go('/hr/recruitment'),
          icon: const Icon(Icons.person_add_outlined, size: 18),
          label: const Text('New Job Posting'),
        ),
        const SizedBox(width: 12),
      ],
      child: RefreshIndicator(
        onRefresh: () async => ref.invalidate(hrStatsProvider),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'HR Management',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              "Oversee your organization's human resources and talent.",
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: colors.onSurfaceVariant,
                  ),
            ),
            if (statsAsync.hasError) ...[
              const SizedBox(height: 16),
              Card(
                color: colors.errorContainer,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(
                    'Failed to load live HR stats. Pull down to retry.',
                    style: TextStyle(color: colors.onErrorContainer),
                  ),
                ),
              ),
            ],
            const SizedBox(height: 20),

            // 4 KPI Cards
            LayoutBuilder(
              builder: (context, constraints) {
                final cols = constraints.maxWidth >= 900
                    ? 4
                    : constraints.maxWidth >= 520
                        ? 2
                        : 1;
                final spacing = 16.0;
                final itemWidth =
                    (constraints.maxWidth - spacing * (cols - 1)) / cols;
                return Wrap(
                  spacing: spacing,
                  runSpacing: spacing,
                  children: [
                    _KpiCard(
                      width: itemWidth,
                      title: 'Total Employees',
                      value: '${stats.totalEmployees}',
                      subtitle: 'Active organization staff',
                      icon: Icons.groups_outlined,
                    ),
                    _KpiCard(
                      width: itemWidth,
                      title: 'Pending Leaves',
                      value: '${stats.pendingLeaveRequests}',
                      subtitle: 'Requires attention',
                      icon: Icons.calendar_today_outlined,
                    ),
                    _KpiCard(
                      width: itemWidth,
                      title: 'Open Positions',
                      value: '${stats.activeJobPostings}',
                      subtitle: 'Active job postings',
                      icon: Icons.work_outline,
                    ),
                    _KpiCard(
                      width: itemWidth,
                      title: 'Performance Reviews',
                      value: '${stats.upcomingEvaluations}',
                      subtitle: 'Upcoming evaluations',
                      icon: Icons.emoji_events_outlined,
                    ),
                  ],
                );
              },
            ),
            const SizedBox(height: 24),

            // Module Cards
            LayoutBuilder(
              builder: (context, constraints) {
                final cols = constraints.maxWidth >= 960
                    ? 3
                    : constraints.maxWidth >= 600
                        ? 2
                        : 1;
                final spacing = 16.0;
                final itemWidth =
                    (constraints.maxWidth - spacing * (cols - 1)) / cols;
                return Wrap(
                  spacing: spacing,
                  runSpacing: spacing,
                  children: [
                    for (final m in modules)
                      SizedBox(
                        width: itemWidth,
                        child: _ModuleCard(data: m),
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

class _KpiCard extends StatelessWidget {
  final double width;
  final String title;
  final String value;
  final String subtitle;
  final IconData icon;

  const _KpiCard({
    required this.width,
    required this.title,
    required this.value,
    required this.subtitle,
    required this.icon,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return SizedBox(
      width: width,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Text(
                      title,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                            color: colors.onSurfaceVariant,
                            fontWeight: FontWeight.w600,
                          ),
                    ),
                  ),
                  Icon(icon, size: 18, color: colors.onSurfaceVariant),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                value,
                style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
              const SizedBox(height: 4),
              Text(
                subtitle,
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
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

class _HrModuleTileData {
  final String title;
  final String description;
  final IconData icon;
  final String route;
  final Color color;
  final String badge;

  const _HrModuleTileData({
    required this.title,
    required this.description,
    required this.icon,
    required this.route,
    required this.color,
    required this.badge,
  });
}

class _ModuleCard extends StatelessWidget {
  final _HrModuleTileData data;

  const _ModuleCard({required this.data});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => context.go(data.route),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: data.color,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Icon(data.icon, color: Colors.white, size: 22),
              ),
              const SizedBox(height: 14),
              Text(
                data.title,
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
              const SizedBox(height: 6),
              Text(
                data.description,
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
              ),
              const SizedBox(height: 14),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: colors.primaryContainer.withValues(alpha: 0.45),
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  data.badge,
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: colors.primary,
                        fontWeight: FontWeight.w600,
                      ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
