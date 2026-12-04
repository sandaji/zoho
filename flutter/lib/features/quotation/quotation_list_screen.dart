import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../models/quotation.dart';
import '../../widgets/app_shell.dart';
import '../../widgets/document_status_badge.dart';
import 'quotation_controller.dart';

class QuotationListScreen extends ConsumerStatefulWidget {
  const QuotationListScreen({super.key});

  @override
  ConsumerState<QuotationListScreen> createState() =>
      _QuotationListScreenState();
}

class _QuotationListScreenState extends ConsumerState<QuotationListScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabController;
  static const _tabs = ['active', 'pending', 'expired'];

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: _tabs.length, vsync: this);
    _tabController.addListener(() {
      if (!_tabController.indexIsChanging) {
        ref
            .read(quotationControllerProvider.notifier)
            .loadQuotations(filter: _tabs[_tabController.index]);
      }
    });
    // Load initial tab
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref
          .read(quotationControllerProvider.notifier)
          .loadQuotations(filter: _tabs[0]);
    });
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(quotationControllerProvider);

    return AppShell(
      title: 'Quotations',
      bottom: TabBar(
        controller: _tabController,
        tabs: _tabs
            .map((t) => Tab(text: t[0].toUpperCase() + t.substring(1)))
            .toList(),
      ),
      actions: [
        IconButton(
          icon: const Icon(Icons.add),
          tooltip: 'New quotation',
          onPressed: () => context.push('/quotations/new'),
        ),
      ],
      child: TabBarView(
        controller: _tabController,
        children: _tabs.map((tab) {
          if (state.status == QuotationStatus.loading) {
            return const Center(child: CircularProgressIndicator());
          }
          final items = state.quotations
              .where((q) => q.status == tab)
              .toList();
          if (items.isEmpty) {
            return Center(
              child: Text(
                'No $tab quotations',
                style: Theme.of(context).textTheme.bodyLarge,
              ),
            );
          }
          return RefreshIndicator(
            onRefresh: () => ref
                .read(quotationControllerProvider.notifier)
                .loadQuotations(filter: tab),
            child: ListView.separated(
              padding: const EdgeInsets.all(12),
              itemCount: items.length,
              separatorBuilder: (_, _) => const SizedBox(height: 8),
              itemBuilder: (context, i) =>
                  _QuotationCard(quotation: items[i]),
            ),
          );
        }).toList(),
      ),
    );
  }
}

// ── Card widget ───────────────────────────────────────────────────────────────

class _QuotationCard extends ConsumerWidget {
  final Quotation quotation;
  const _QuotationCard({required this.quotation});

  Future<void> _onAction(
    BuildContext context,
    QuotationController controller,
    String action,
  ) async {
    // Capture these before awaiting: while a request is in flight the list
    // shows a spinner, which disposes this card (and its context).
    final router = GoRouter.of(context);
    final messenger = ScaffoldMessenger.of(context);

    switch (action) {
      case 'edit':
        router.push('/quotations/${quotation.id}/edit');
      case 'convert':
        final confirmed = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('Convert to invoice?'),
            content: const Text(
              'This creates a draft invoice and reserves the stock. '
              'You will then verify the items and take payment.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('Convert'),
              ),
            ],
          ),
        );
        if (confirmed != true) return;

        final invoiceId = await controller.convertToInvoice(quotation.id);
        if (invoiceId != null) {
          router.push('/invoices/$invoiceId/verify');
        } else {
          messenger.showSnackBar(SnackBar(
            content: Text(
                controller.state.errorMessage ?? 'Could not convert quotation'),
          ));
        }
      case 'delete':
        final ok = await controller.deleteQuotation(quotation.id);
        if (!ok) {
          messenger.showSnackBar(SnackBar(
            content: Text(
                controller.state.errorMessage ?? 'Could not delete quotation'),
          ));
        }
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final controller = ref.read(quotationControllerProvider.notifier);

    return Card(
      child: ListTile(
        title: Text(quotation.displayNumber),
        subtitle: Text(quotation.customerName ?? 'Walk-in customer'),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            DocumentStatusBadge(status: quotation.status),
            const SizedBox(width: 8),
            PopupMenuButton<String>(
              onSelected: (action) => _onAction(context, controller, action),
              // The backend only lets active quotations be edited/converted.
              itemBuilder: (_) => [
                if (quotation.status == 'active') ...const [
                  PopupMenuItem(value: 'edit', child: Text('Edit')),
                  PopupMenuItem(
                      value: 'convert', child: Text('Convert to Invoice')),
                ],
                const PopupMenuItem(value: 'delete', child: Text('Delete')),
              ],
            ),
          ],
        ),
        onTap: () => context.push('/quotations/${quotation.id}/edit'),
      ),
    );
  }
}
