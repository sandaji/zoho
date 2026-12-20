import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../core/api_client.dart';
import '../../core/config.dart';
import '../../models/invoice.dart';
import '../../widgets/app_shell.dart';
import '../../widgets/document_status_badge.dart';

/// Invoices for a status filter ('' = all), newest first.
final invoiceListProvider =
    FutureProvider.autoDispose.family<List<Invoice>, String>((ref, status) async {
  final api = ref.watch(apiClientProvider);
  final response = await api.get<List<dynamic>>(
    '/invoices',
    params: status.isEmpty ? null : {'status': status},
  );
  return (response.data as List)
      .map((e) => Invoice.fromJson(e as Map<String, dynamic>))
      .toList();
});

class InvoiceListScreen extends StatelessWidget {
  const InvoiceListScreen({super.key});

  // (tab label, status filter sent to the server)
  static const _tabs = [
    ('All', ''),
    ('Draft', 'draft'),
    ('Verified', 'verified'),
    ('Part paid', 'partially_paid'),
    ('Paid', 'paid'),
  ];

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: _tabs.length,
      child: AppShell(
        title: 'Invoices',
        bottom: TabBar(
          isScrollable: true,
          tabAlignment: TabAlignment.start,
          tabs: _tabs.map((t) => Tab(text: t.$1)).toList(),
        ),
        child: TabBarView(
          children: _tabs.map((t) => _InvoiceList(status: t.$2)).toList(),
        ),
      ),
    );
  }
}

class _InvoiceList extends ConsumerWidget {
  final String status;
  const _InvoiceList({required this.status});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final async = ref.watch(invoiceListProvider(status));

    return async.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (_, _) => Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.cloud_off_outlined, size: 40),
            const SizedBox(height: 8),
            const Text('Could not load invoices'),
            const SizedBox(height: 8),
            FilledButton.tonal(
              onPressed: () => ref.invalidate(invoiceListProvider(status)),
              child: const Text('Retry'),
            ),
          ],
        ),
      ),
      data: (invoices) => RefreshIndicator(
        onRefresh: () => ref.refresh(invoiceListProvider(status).future),
        child: invoices.isEmpty
            ? ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                children: const [
                  SizedBox(height: 120),
                  Center(child: Text('No invoices')),
                ],
              )
            : ListView.separated(
                padding: const EdgeInsets.all(12),
                itemCount: invoices.length,
                separatorBuilder: (_, _) => const SizedBox(height: 8),
                itemBuilder: (context, i) => _InvoiceCard(invoice: invoices[i]),
              ),
      ),
    );
  }
}

class _InvoiceCard extends StatelessWidget {
  final Invoice invoice;
  const _InvoiceCard({required this.invoice});

  @override
  Widget build(BuildContext context) {
    final date = DateFormat('dd MMM yyyy, HH:mm').format(invoice.createdAt);
    final total = invoice.total.toStringAsFixed(AppConfig.currencyDecimalPlaces);

    return Card(
      child: ListTile(
        title: Text(invoice.displayNumber),
        subtitle: Text('${invoice.customerName ?? 'Walk-in'}  ·  $date'),
        trailing: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Text(
              '${AppConfig.currencySymbol} $total',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 4),
            DocumentStatusBadge(status: invoice.status),
          ],
        ),
        onTap: () => context.push('/invoices/${invoice.id}'),
      ),
    );
  }
}
