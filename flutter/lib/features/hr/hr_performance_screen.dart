import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../widgets/app_shell.dart';
import 'hr_models.dart';

class HrPerformanceScreen extends ConsumerWidget {
  const HrPerformanceScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final goalsAsync = ref.watch(performanceGoalsProvider);
    final colors = Theme.of(context).colorScheme;

    return AppShell(
      title: 'Performance',
      actions: [
        IconButton(
          tooltip: 'Back to HR',
          icon: const Icon(Icons.arrow_back),
          onPressed: () => context.go('/hr'),
        ),
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(performanceGoalsProvider),
        ),
      ],
      child: RefreshIndicator(
        onRefresh: () async => ref.invalidate(performanceGoalsProvider),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'Performance',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              'Track objectives, key results, and employee growth.',
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: colors.onSurfaceVariant,
                  ),
            ),
            const SizedBox(height: 20),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Core Objectives',
                              style: Theme.of(context)
                                  .textTheme
                                  .titleMedium
                                  ?.copyWith(fontWeight: FontWeight.w700),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              'Active goals and key results for this period.',
                              style: Theme.of(context)
                                  .textTheme
                                  .bodySmall
                                  ?.copyWith(color: colors.onSurfaceVariant),
                            ),
                          ],
                        ),
                        Icon(Icons.track_changes_outlined,
                            color: colors.onSurfaceVariant),
                      ],
                    ),
                    const SizedBox(height: 20),
                    goalsAsync.when(
                      loading: () => const Center(
                        child: Padding(
                          padding: EdgeInsets.all(32),
                          child: CircularProgressIndicator(),
                        ),
                      ),
                      error: (err, _) => Text(
                        'Failed to load goals: $err',
                        style: TextStyle(color: colors.error),
                      ),
                      data: (goals) {
                        if (goals.isEmpty) {
                          return Padding(
                            padding: const EdgeInsets.symmetric(vertical: 28),
                            child: Center(
                              child: Text(
                                'No active goals found.',
                                style:
                                    TextStyle(color: colors.onSurfaceVariant),
                              ),
                            ),
                          );
                        }
                        return Column(
                          children: [
                            for (final g in goals) ...[
                              _GoalRow(goal: g),
                              if (g != goals.last) const Divider(height: 24),
                            ],
                          ],
                        );
                      },
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 20),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Recent Evaluations',
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Completed performance check-ins and formal reviews.',
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                            color: colors.onSurfaceVariant,
                          ),
                    ),
                    const SizedBox(height: 24),
                    Center(
                      child: Text(
                        'No evaluations recorded yet.',
                        style: TextStyle(color: colors.onSurfaceVariant),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _GoalRow extends StatelessWidget {
  final PerformanceGoal goal;

  const _GoalRow({required this.goal});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final (icon, iconColor) = switch (goal.status.toUpperCase()) {
      'COMPLETED' => (Icons.check_circle_outline, const Color(0xFF22C55E)),
      'IN_PROGRESS' => (Icons.schedule_outlined, const Color(0xFF3B82F6)),
      'OVERDUE' => (Icons.error_outline, colors.error),
      _ => (Icons.schedule_outlined, colors.onSurfaceVariant),
    };

    final pct = (goal.progress / 100).clamp(0.0, 1.0);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Icon(icon, size: 18, color: iconColor),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                goal.title,
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
            ),
            Text(
              '${goal.progress.round()}%',
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        ClipRRect(
          borderRadius: BorderRadius.circular(999),
          child: LinearProgressIndicator(value: pct, minHeight: 7),
        ),
        const SizedBox(height: 6),
        Text(
          goal.targetDate != null && goal.targetDate!.isNotEmpty
              ? 'Due: ${goal.targetDate!.split('T').first}'
              : 'No target date',
          style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: colors.onSurfaceVariant,
              ),
        ),
      ],
    );
  }
}
