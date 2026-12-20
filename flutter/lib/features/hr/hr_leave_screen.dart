import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../widgets/app_shell.dart';
import 'hr_models.dart';

class HrLeaveScreen extends ConsumerWidget {
  const HrLeaveScreen({super.key});

  void _refreshAll(WidgetRef ref) {
    ref.invalidate(leaveBalanceProvider);
    ref.invalidate(myLeaveRequestsProvider);
    ref.invalidate(pendingLeaveRequestsProvider);
  }

  Future<void> _updateStatus(
    BuildContext context,
    WidgetRef ref,
    String requestId,
    String status,
  ) async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      await ref.read(apiClientProvider).patch<dynamic>(
        '/hr/leaves/requests/$requestId/status',
        data: {'status': status},
      );
      messenger.showSnackBar(
        SnackBar(content: Text('Leave request ${status.toLowerCase()}.')),
      );
      _refreshAll(ref);
    } catch (e) {
      messenger.showSnackBar(
        SnackBar(content: Text(errorMessage(e))),
      );
    }
  }

  Future<void> _openRequestDialog(BuildContext context, WidgetRef ref) async {
    final submitted = await showDialog<bool>(
      context: context,
      builder: (_) => const _RequestLeaveDialog(),
    );
    if (submitted == true) {
      _refreshAll(ref);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final balancesAsync = ref.watch(leaveBalanceProvider);
    final myRequestsAsync = ref.watch(myLeaveRequestsProvider);
    final pendingAsync = ref.watch(pendingLeaveRequestsProvider);
    final colors = Theme.of(context).colorScheme;
    final pending = pendingAsync.value ?? const [];

    return AppShell(
      title: 'Leave Management',
      actions: [
        IconButton(
          tooltip: 'Back to HR',
          icon: const Icon(Icons.arrow_back),
          onPressed: () => context.go('/hr'),
        ),
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => _refreshAll(ref),
        ),
        const SizedBox(width: 8),
        FilledButton.icon(
          onPressed: () => _openRequestDialog(context, ref),
          icon: const Icon(Icons.add, size: 18),
          label: const Text('Request Leave'),
        ),
        const SizedBox(width: 12),
      ],
      child: DefaultTabController(
        length: pending.isNotEmpty ? 2 : 1,
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'Leave Management',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 16),

            // Balance cards
            balancesAsync.when(
              loading: () => const Padding(
                padding: EdgeInsets.all(24),
                child: Center(child: CircularProgressIndicator()),
              ),
              error: (err, _) => Card(
                color: colors.errorContainer,
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Text(
                    'Failed to load leave balances: $err',
                    style: TextStyle(color: colors.onErrorContainer),
                  ),
                ),
              ),
              data: (balances) {
                if (balances.isEmpty) return const SizedBox.shrink();
                return LayoutBuilder(
                  builder: (context, constraints) {
                    final cols = constraints.maxWidth >= 900
                        ? 4
                        : constraints.maxWidth >= 520
                            ? 2
                            : 1;
                    const spacing = 12.0;
                    final width =
                        (constraints.maxWidth - spacing * (cols - 1)) / cols;
                    return Wrap(
                      spacing: spacing,
                      runSpacing: spacing,
                      children: [
                        for (final b in balances)
                          SizedBox(
                            width: width,
                            child: Card(
                              child: Padding(
                                padding: const EdgeInsets.all(16),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      b.leaveTypeName,
                                      style: Theme.of(context)
                                          .textTheme
                                          .bodySmall
                                          ?.copyWith(
                                            color: colors.onSurfaceVariant,
                                            fontWeight: FontWeight.w600,
                                          ),
                                    ),
                                    const SizedBox(height: 8),
                                    Text(
                                      '${b.remaining.toStringAsFixed(b.remaining == b.remaining.roundToDouble() ? 0 : 1)} days',
                                      style: Theme.of(context)
                                          .textTheme
                                          .headlineSmall
                                          ?.copyWith(
                                              fontWeight: FontWeight.w700),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      'Used ${b.used.toStringAsFixed(0)} of ${b.total.toStringAsFixed(0)}',
                                      style: Theme.of(context)
                                          .textTheme
                                          .bodySmall
                                          ?.copyWith(
                                            color: colors.onSurfaceVariant,
                                          ),
                                    ),
                                  ],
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
            const SizedBox(height: 24),

            // My leave history
            Text(
              'My Leave History',
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 12),
            myRequestsAsync.when(
              loading: () => const Center(
                child: Padding(
                  padding: EdgeInsets.all(24),
                  child: CircularProgressIndicator(),
                ),
              ),
              error: (err, _) => Text(
                'Failed to load requests: $err',
                style: TextStyle(color: colors.error),
              ),
              data: (items) {
                if (items.isEmpty) {
                  return Card(
                    child: Padding(
                      padding: const EdgeInsets.all(28),
                      child: Center(
                        child: Text(
                          'No leave requests yet.',
                          style: TextStyle(color: colors.onSurfaceVariant),
                        ),
                      ),
                    ),
                  );
                }
                return Column(
                  children: [
                    for (final req in items)
                      Card(
                        margin: const EdgeInsets.only(bottom: 10),
                        child: ListTile(
                          title: Text(req.leaveTypeName,
                              style:
                                  const TextStyle(fontWeight: FontWeight.w600)),
                          subtitle: Text(
                            '${req.startDate.split('T').first} → ${req.endDate.split('T').first}'
                            '${req.reason != null && req.reason!.isNotEmpty ? ' • ${req.reason}' : ''}',
                          ),
                          trailing: _StatusBadge(status: req.status),
                        ),
                      ),
                  ],
                );
              },
            ),

            if (pending.isNotEmpty) ...[
              const SizedBox(height: 24),
              Row(
                children: [
                  Text(
                    'Pending Approvals',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                  ),
                  const SizedBox(width: 8),
                  CircleAvatar(
                    radius: 11,
                    backgroundColor: colors.primary,
                    child: Text(
                      '${pending.length}',
                      style: TextStyle(
                        color: colors.onPrimary,
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              for (final req in pending)
                Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${req.employeeName} — ${req.leaveTypeName}',
                                style: const TextStyle(
                                    fontWeight: FontWeight.w600),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '${req.startDate.split('T').first} → ${req.endDate.split('T').first}'
                                '${req.reason != null && req.reason!.isNotEmpty ? ' • ${req.reason}' : ''}',
                                style: Theme.of(context)
                                    .textTheme
                                    .bodySmall
                                    ?.copyWith(color: colors.onSurfaceVariant),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        TextButton(
                          onPressed: () =>
                              _updateStatus(context, ref, req.id, 'REJECTED'),
                          style: TextButton.styleFrom(
                              foregroundColor: colors.error),
                          child: const Text('Reject'),
                        ),
                        const SizedBox(width: 6),
                        FilledButton(
                          onPressed: () =>
                              _updateStatus(context, ref, req.id, 'APPROVED'),
                          child: const Text('Approve'),
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

class _StatusBadge extends StatelessWidget {
  final String status;

  const _StatusBadge({required this.status});

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (status.toUpperCase()) {
      'APPROVED' => (const Color(0xFF14532D), const Color(0xFF86EFAC)),
      'REJECTED' => (const Color(0xFF7F1D1D), const Color(0xFFFCA5A5)),
      _ => (const Color(0xFF78350F), const Color(0xFFFCD34D)),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        status.toUpperCase(),
        style: TextStyle(color: fg, fontSize: 11, fontWeight: FontWeight.w600),
      ),
    );
  }
}

class _RequestLeaveDialog extends ConsumerStatefulWidget {
  const _RequestLeaveDialog();

  @override
  ConsumerState<_RequestLeaveDialog> createState() =>
      _RequestLeaveDialogState();
}

class _RequestLeaveDialogState extends ConsumerState<_RequestLeaveDialog> {
  String? _selectedTypeId;
  DateTime _startDate = DateTime.now();
  DateTime _endDate = DateTime.now();
  final _reasonCtrl = TextEditingController();
  bool _submitting = false;
  String? _error;

  @override
  void dispose() {
    _reasonCtrl.dispose();
    super.dispose();
  }

  String _fmt(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  Future<void> _pickDate(bool isStart) async {
    final initial = isStart ? _startDate : _endDate;
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime.now().subtract(const Duration(days: 30)),
      lastDate: DateTime.now().add(const Duration(days: 365)),
    );
    if (picked == null) return;
    setState(() {
      if (isStart) {
        _startDate = picked;
        if (_endDate.isBefore(_startDate)) _endDate = _startDate;
      } else {
        _endDate = picked;
      }
    });
  }

  Future<void> _submit() async {
    if (_selectedTypeId == null) {
      setState(() => _error = 'Select a leave type');
      return;
    }
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      await ref.read(apiClientProvider).post<dynamic>(
        '/hr/leaves/request',
        data: {
          'leaveTypeId': _selectedTypeId,
          'startDate': _fmt(_startDate),
          'endDate': _fmt(_endDate),
          'reason': _reasonCtrl.text.trim(),
        },
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      setState(() {
        _submitting = false;
        _error = errorMessage(e);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final typesAsync = ref.watch(leaveTypesProvider);

    return AlertDialog(
      title: const Text('Request Leave'),
      content: SizedBox(
        width: 400,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            typesAsync.when(
              loading: () => const LinearProgressIndicator(),
              error: (err, _) => Text('Failed to load leave types: $err'),
              data: (types) => DropdownButtonFormField<String>(
                initialValue: _selectedTypeId,
                decoration: const InputDecoration(labelText: 'Leave Type'),
                items: [
                  for (final t in types)
                    DropdownMenuItem(value: t.id, child: Text(t.name)),
                ],
                onChanged: (v) => setState(() => _selectedTypeId = v),
              ),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => _pickDate(true),
                    icon: const Icon(Icons.calendar_today, size: 16),
                    label: Text('Start: ${_fmt(_startDate)}'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => _pickDate(false),
                    icon: const Icon(Icons.calendar_today, size: 16),
                    label: Text('End: ${_fmt(_endDate)}'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _reasonCtrl,
              maxLines: 3,
              decoration: const InputDecoration(
                labelText: 'Reason (optional)',
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: 10),
              Text(
                _error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.of(context).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _submitting ? null : _submit,
          child: _submitting
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('Submit Request'),
        ),
      ],
    );
  }
}
