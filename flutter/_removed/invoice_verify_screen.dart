import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../widgets/app_shell.dart';
import '../../widgets/document_status_badge.dart';
import 'invoice_controller.dart';

/// Physical stock verification screen.
/// Each line item must be individually checked off before the invoice
/// can be confirmed and submitted to the server.
class InvoiceVerifyScreen extends ConsumerStatefulWidget {
  final String invoiceId;
  const InvoiceVerifyScreen({super.key, required this.invoiceId});

  @override
  ConsumerState<InvoiceVerifyScreen> createState() =>
      _InvoiceVerifyScreenState();
}

class _InvoiceVerifyScreenState extends ConsumerState<InvoiceVerifyScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref
          .read(invoiceControllerProvider.notifier)
          .loadInvoice(widget.invoiceId);
    });
  }

  Future<void> _submitVerification() async {
    final ok = await ref
        .read(invoiceControllerProvider.notifier)
        .submitVerification(widget.invoiceId);
    if (ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Verification submitted successfully')),
      );
      context.go('/invoices/${widget.invoiceId}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(invoiceControllerProvider);

    if (state.status == InvoiceStatus.loading && state.invoice == null) {
      return const AppShell(
        title: 'Verify Stock',
        child: Center(child: CircularProgressIndicator()),
      );
    }

    if (state.status == InvoiceStatus.error && state.invoice == null) {
      return AppShell(
        title: 'Verify Stock',
        child: Center(child: Text(state.errorMessage ?? 'Error loading invoice')),
      );
    }

    final invoice = state.invoice!;

    return AppShell(
      title: 'Verify — ${invoice.displayNumber}',
      actions: [
        DocumentStatusBadge(status: invoice.status),
        const SizedBox(width: 12),
      ],
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: FilledButton.icon(
            icon: state.status == InvoiceStatus.loading
                ? const SizedBox(
                    height: 18,
                    width: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.verified_outlined),
            label: const Text('Submit Verification'),
            onPressed: (!state.allItemsVerified ||
                    state.status == InvoiceStatus.loading)
                ? null
                : _submitVerification,
          ),
        ),
      ),
      child: Column(
        children: [
          // Progress indicator
          LinearProgressIndicator(
            value: invoice.items.isEmpty
                ? 0
                : state.verifiedItemIds.length / invoice.items.length,
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  '${state.verifiedItemIds.length} / ${invoice.items.length} items verified',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                if (state.errorMessage != null)
                  Text(
                    state.errorMessage!,
                    style: TextStyle(
                        color: Theme.of(context).colorScheme.error,
                        fontSize: 12),
                  ),
              ],
            ),
          ),

          // Line items
          Expanded(
            child: ListView.separated(
              padding: const EdgeInsets.all(12),
              itemCount: invoice.items.length,
              separatorBuilder: (_, _) => const Divider(height: 1),
              itemBuilder: (context, i) {
                final item = invoice.items[i];
                final verified = state.verifiedItemIds.contains(item.id);
                return CheckboxListTile(
                  value: verified,
                  onChanged: (_) {
                    final notifier =
                        ref.read(invoiceControllerProvider.notifier);
                    verified
                        ? notifier.unverifyItem(item.id)
                        : notifier.verifyItem(item.id);
                  },
                  title: Text(item.name),
                  subtitle: Text('Qty: ${item.qty}  ·  KSh ${item.unitPrice.toStringAsFixed(2)}'),
                  secondary: verified
                      ? const Icon(Icons.check_circle, color: Colors.green)
                      : const Icon(Icons.radio_button_unchecked),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}
