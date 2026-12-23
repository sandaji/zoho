import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../widgets/app_shell.dart';
import '../auth/auth_controller.dart';
import 'purchasing_models.dart';

class PurchasingApprovalsScreen extends ConsumerStatefulWidget {
  const PurchasingApprovalsScreen({super.key});

  @override
  ConsumerState<PurchasingApprovalsScreen> createState() =>
      _PurchasingApprovalsScreenState();
}

class _PurchasingApprovalsScreenState
    extends ConsumerState<PurchasingApprovalsScreen> {
  String? _busyId;

  Future<void> _approve(PendingApprovalRequest req) async {
    setState(() => _busyId = req.id);
    try {
      await ref
          .read(apiClientProvider)
          .post<dynamic>('/purchasing/approvals/${req.id}/approve');
      ref.invalidate(pendingApprovalsProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Approved ${req.poNumber}')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(errorMessage(e))),
        );
      }
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  Future<void> _reject(PendingApprovalRequest req) async {
    final reasonCtrl = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Reject ${req.poNumber}'),
        content: TextField(
          controller: reasonCtrl,
          maxLines: 3,
          decoration: const InputDecoration(
            labelText: 'Rejection reason',
            hintText: 'Explain why this order is rejected…',
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Reject'),
          ),
        ],
      ),
    );
    if (confirmed != true) {
      reasonCtrl.dispose();
      return;
    }

    setState(() => _busyId = req.id);
    try {
      await ref.read(apiClientProvider).post<dynamic>(
        '/purchasing/approvals/${req.id}/reject',
        data: {
          if (reasonCtrl.text.trim().isNotEmpty)
            'reason': reasonCtrl.text.trim(),
        },
      );
      ref.invalidate(pendingApprovalsProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Rejected ${req.poNumber}')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(errorMessage(e))),
        );
      }
    } finally {
      reasonCtrl.dispose();
      if (mounted) setState(() => _busyId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    final colors = Theme.of(context).colorScheme;
    final canApprove = user != null &&
        (user.isAdmin ||
            user.permissions.isEmpty ||
            user.permissions.any((p) => const [
                  'purchasing.order.approve_standard',
                  'purchasing.order.approve_high_value',
                  'purchasing.order.approve_executive',
                ].contains(p)));

    final approvalsAsync = ref.watch(pendingApprovalsProvider);

    return AppShell(
      title: 'PO Approvals',
      actions: [
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(pendingApprovalsProvider),
        ),
        const SizedBox(width: 8),
      ],
      child: RefreshIndicator(
        onRefresh: () async => ref.invalidate(pendingApprovalsProvider),
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Text(
              'Purchase Order Approvals',
              style: Theme.of(context)
                  .textTheme
                  .headlineSmall
                  ?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 4),
            Text(
              'Approve or reject pending purchase orders based on your approval level.',
              style: Theme.of(context)
                  .textTheme
                  .bodyMedium
                  ?.copyWith(color: colors.onSurfaceVariant),
            ),
            const SizedBox(height: 16),
            if (!canApprove)
              Card(
                color: colors.errorContainer,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    children: [
                      Icon(Icons.lock_outline, color: colors.onErrorContainer),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          'You do not have permission to approve purchase orders (purchasing.order.approve_*).',
                          style: TextStyle(color: colors.onErrorContainer),
                        ),
                      ),
                    ],
                  ),
                ),
              )
            else ...[
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Approval Guidelines',
                        style: Theme.of(context)
                            .textTheme
                            .titleMedium
                            ?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 12),
                      LayoutBuilder(
                        builder: (context, constraints) {
                          final wide = constraints.maxWidth >= 640;
                          final cards = [
                            _GuidelineCard(
                              tier: 'STANDARD',
                              range: 'Under KSh 10,000',
                              roles: 'Branch Manager or Manager',
                              color: const Color(0xFF38BDF8),
                            ),
                            _GuidelineCard(
                              tier: 'HIGH VALUE',
                              range: 'KSh 10,000 – 100,000',
                              roles: 'Manager or Admin',
                              color: const Color(0xFFFBBF24),
                            ),
                            _GuidelineCard(
                              tier: 'EXECUTIVE',
                              range: 'Over KSh 100,000',
                              roles: 'Admin or CEO',
                              color: const Color(0xFFF87171),
                            ),
                          ];
                          if (wide) {
                            return Row(
                              children: [
                                for (int i = 0; i < cards.length; i++) ...[
                                  Expanded(child: cards[i]),
                                  if (i < cards.length - 1)
                                    const SizedBox(width: 12),
                                ],
                              ],
                            );
                          }
                          return Column(
                            children: [
                              for (final c in cards)
                                Padding(
                                  padding: const EdgeInsets.only(bottom: 10),
                                  child: c,
                                ),
                            ],
                          );
                        },
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              approvalsAsync.when(
                loading: () => const Center(
                    child: Padding(
                  padding: EdgeInsets.all(32),
                  child: CircularProgressIndicator(),
                )),
                error: (err, _) => Card(
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      children: [
                        Text(errorMessage(err)),
                        const SizedBox(height: 8),
                        FilledButton(
                          onPressed: () =>
                              ref.invalidate(pendingApprovalsProvider),
                          child: const Text('Retry'),
                        ),
                      ],
                    ),
                  ),
                ),
                data: (items) {
                  if (items.isEmpty) {
                    return Card(
                      child: Padding(
                        padding: const EdgeInsets.all(32),
                        child: Column(
                          children: [
                            Icon(Icons.verified_outlined,
                                size: 40, color: colors.primary),
                            const SizedBox(height: 10),
                            const Text('All caught up! No pending approvals.'),
                          ],
                        ),
                      ),
                    );
                  }
                  return Column(
                    children: [
                      for (final req in items)
                        Card(
                          margin: const EdgeInsets.only(bottom: 12),
                          child: Padding(
                            padding: const EdgeInsets.all(16),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Wrap(
                                        spacing: 8,
                                        crossAxisAlignment:
                                            WrapCrossAlignment.center,
                                        children: [
                                          Text(
                                            req.poNumber,
                                            style: Theme.of(context)
                                                .textTheme
                                                .titleMedium
                                                ?.copyWith(
                                                  fontWeight: FontWeight.w700,
                                                ),
                                          ),
                                          statusPill(
                                            req.approvalLevel,
                                            req.approvalLevel == 'EXECUTIVE'
                                                ? const Color(0xFFF87171)
                                                : req.approvalLevel ==
                                                        'HIGH_VALUE'
                                                    ? const Color(0xFFFBBF24)
                                                    : const Color(0xFF38BDF8),
                                          ),
                                        ],
                                      ),
                                      const SizedBox(height: 4),
                                      Text(
                                        'Vendor: ${req.vendorName} · ${formatKes(req.amount)}',
                                        style: const TextStyle(
                                            fontWeight: FontWeight.w600),
                                      ),
                                      Text(
                                        'Submitted ${formatDateShort(req.createdAt)}${req.requestedByName != null ? ' by ${req.requestedByName}' : ''}',
                                        style: Theme.of(context)
                                            .textTheme
                                            .bodySmall
                                            ?.copyWith(
                                                color: colors.onSurfaceVariant),
                                      ),
                                      if (req.notes != null &&
                                          req.notes!.isNotEmpty)
                                        Padding(
                                          padding:
                                              const EdgeInsets.only(top: 6),
                                          child: Text(req.notes!),
                                        ),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Column(
                                  children: [
                                    FilledButton.icon(
                                      onPressed: _busyId == req.id
                                          ? null
                                          : () => _approve(req),
                                      icon: const Icon(Icons.check, size: 16),
                                      label: const Text('Approve'),
                                    ),
                                    const SizedBox(height: 6),
                                    OutlinedButton.icon(
                                      onPressed: _busyId == req.id
                                          ? null
                                          : () => _reject(req),
                                      icon: Icon(Icons.close,
                                          size: 16, color: colors.error),
                                      label: Text('Reject',
                                          style:
                                              TextStyle(color: colors.error)),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ),
                    ],
                  );
                },
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _GuidelineCard extends StatelessWidget {
  final String tier;
  final String range;
  final String roles;
  final Color color;

  const _GuidelineCard({
    required this.tier,
    required this.range,
    required this.roles,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: colors.surfaceContainerLow,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: colors.outlineVariant),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          statusPill(tier, color),
          const SizedBox(height: 8),
          Text(range, style: const TextStyle(fontWeight: FontWeight.w600)),
          const SizedBox(height: 2),
          Text(
            roles,
            style: Theme.of(context)
                .textTheme
                .bodySmall
                ?.copyWith(color: colors.onSurfaceVariant),
          ),
        ],
      ),
    );
  }
}
