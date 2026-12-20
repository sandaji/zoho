import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../widgets/app_shell.dart';
import 'hr_models.dart';

class HrAttendanceScreen extends ConsumerStatefulWidget {
  const HrAttendanceScreen({super.key});

  @override
  ConsumerState<HrAttendanceScreen> createState() => _HrAttendanceScreenState();
}

class _HrAttendanceScreenState extends ConsumerState<HrAttendanceScreen> {
  late String _selectedMonth;
  bool _clocking = false;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _selectedMonth =
        '${now.year.toString().padLeft(4, '0')}-${now.month.toString().padLeft(2, '0')}';
  }

  Future<void> _clock(String action) async {
    setState(() => _clocking = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      await ref
          .read(apiClientProvider)
          .post<dynamic>('/hr/attendance/$action', data: {});
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            action == 'clock-in'
                ? 'Clocked in successfully.'
                : 'Clocked out successfully.',
          ),
        ),
      );
      ref.invalidate(attendanceProvider(_selectedMonth));
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(errorMessage(e))));
    } finally {
      if (mounted) setState(() => _clocking = false);
    }
  }

  void _shiftMonth(int delta) {
    final parts = _selectedMonth.split('-');
    final year = int.parse(parts[0]);
    final month = int.parse(parts[1]);
    final next = DateTime(year, month + delta);
    setState(() {
      _selectedMonth =
          '${next.year.toString().padLeft(4, '0')}-${next.month.toString().padLeft(2, '0')}';
    });
  }

  @override
  Widget build(BuildContext context) {
    final attendanceAsync = ref.watch(attendanceProvider(_selectedMonth));
    final colors = Theme.of(context).colorScheme;

    return AppShell(
      title: 'Attendance Tracking',
      actions: [
        IconButton(
          tooltip: 'Back to HR',
          icon: const Icon(Icons.arrow_back),
          onPressed: () => context.go('/hr'),
        ),
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(attendanceProvider(_selectedMonth)),
        ),
      ],
      child: RefreshIndicator(
        onRefresh: () async =>
            ref.invalidate(attendanceProvider(_selectedMonth)),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Wrap(
              spacing: 12,
              runSpacing: 12,
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Attendance Tracking',
                      style:
                          Theme.of(context).textTheme.headlineSmall?.copyWith(
                                fontWeight: FontWeight.w700,
                              ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Clock in/out and monitor your monthly attendance.',
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                            color: colors.onSurfaceVariant,
                          ),
                    ),
                  ],
                ),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    FilledButton.icon(
                      onPressed: _clocking ? null : () => _clock('clock-in'),
                      icon: const Icon(Icons.login, size: 18),
                      label: const Text('Clock In'),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton.icon(
                      onPressed: _clocking ? null : () => _clock('clock-out'),
                      icon: const Icon(Icons.logout, size: 18),
                      label: const Text('Clock Out'),
                    ),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 20),

            // Month switcher
            Row(
              children: [
                IconButton(
                  tooltip: 'Previous month',
                  icon: const Icon(Icons.chevron_left),
                  onPressed: () => _shiftMonth(-1),
                ),
                Text(
                  _selectedMonth,
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                ),
                IconButton(
                  tooltip: 'Next month',
                  icon: const Icon(Icons.chevron_right),
                  onPressed: () => _shiftMonth(1),
                ),
              ],
            ),
            const SizedBox(height: 12),

            attendanceAsync.when(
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
                    'Failed to load attendance data: $err',
                    style: TextStyle(color: colors.onErrorContainer),
                  ),
                ),
              ),
              data: (data) {
                final s = data.summary;
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    LayoutBuilder(
                      builder: (context, constraints) {
                        final cols = constraints.maxWidth >= 820
                            ? 4
                            : constraints.maxWidth >= 480
                                ? 2
                                : 1;
                        const spacing = 12.0;
                        final width =
                            (constraints.maxWidth - spacing * (cols - 1)) /
                                cols;
                        return Wrap(
                          spacing: spacing,
                          runSpacing: spacing,
                          children: [
                            _SummaryTile(
                              width: width,
                              label: 'Present',
                              value: '${s.totalPresent}',
                            ),
                            _SummaryTile(
                              width: width,
                              label: 'Absent',
                              value: '${s.totalAbsent}',
                            ),
                            _SummaryTile(
                              width: width,
                              label: 'Late',
                              value: '${s.totalLate}',
                            ),
                            _SummaryTile(
                              width: width,
                              label: 'Attendance %',
                              value:
                                  '${s.attendancePercentage.toStringAsFixed(1)}%',
                            ),
                          ],
                        );
                      },
                    ),
                    const SizedBox(height: 20),
                    if (data.records.isEmpty)
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(36),
                          child: Center(
                            child: Text(
                              'No attendance records for $_selectedMonth.',
                              style: TextStyle(color: colors.onSurfaceVariant),
                            ),
                          ),
                        ),
                      )
                    else
                      for (final r in data.records)
                        Card(
                          margin: const EdgeInsets.only(bottom: 10),
                          child: ListTile(
                            title: Text(
                              r.date.split('T').first,
                              style:
                                  const TextStyle(fontWeight: FontWeight.w600),
                            ),
                            subtitle: Text(
                              'In: ${r.clockIn ?? '-'}  •  Out: ${r.clockOut ?? '-'}  •  ${r.workHours.toStringAsFixed(2)}h'
                              '${r.notes != null && r.notes!.isNotEmpty ? '  •  ${r.notes}' : ''}',
                            ),
                            trailing: _AttendanceBadge(status: r.status),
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

class _SummaryTile extends StatelessWidget {
  final double width;
  final String label;
  final String value;

  const _SummaryTile({
    required this.width,
    required this.label,
    required this.value,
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
                label,
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                      fontWeight: FontWeight.w600,
                    ),
              ),
              const SizedBox(height: 6),
              Text(
                value,
                style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _AttendanceBadge extends StatelessWidget {
  final String status;

  const _AttendanceBadge({required this.status});

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (status.toLowerCase()) {
      'present' => (const Color(0xFF14532D), const Color(0xFF86EFAC)),
      'absent' => (const Color(0xFF7F1D1D), const Color(0xFFFCA5A5)),
      'late' => (const Color(0xFF78350F), const Color(0xFFFCD34D)),
      'half-day' => (const Color(0xFF1E3A8A), const Color(0xFF93C5FD)),
      'excused' => (const Color(0xFF581C87), const Color(0xFFD8B4FE)),
      _ => (const Color(0xFF334155), const Color(0xFFE2E8F0)),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        status,
        style: TextStyle(color: fg, fontSize: 11, fontWeight: FontWeight.w600),
      ),
    );
  }
}
