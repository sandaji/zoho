import 'dart:convert';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../core/local_db.dart';
import '../../widgets/numpad.dart';
import '../products/product_grid.dart';
import '../products/product_search.dart';

// ── Checkout state ────────────────────────────────────────────────────────────

enum CheckoutStatus { idle, loading, success, error }

/// Outcome of a checkout attempt.
class CheckoutResult {
  /// Set when the server accepted the sale.
  final String? invoiceId;

  /// True when the server couldn't be reached and the sale was saved locally
  /// to sync later.
  final bool queuedOffline;

  /// Set when the server rejected the sale (e.g. insufficient stock). Nothing
  /// was saved; the cashier must fix the cart and try again.
  final String? error;

  const CheckoutResult.synced(this.invoiceId)
      : queuedOffline = false,
        error = null;
  const CheckoutResult.queued()
      : invoiceId = null,
        queuedOffline = true,
        error = null;
  const CheckoutResult.rejected(this.error)
      : invoiceId = null,
        queuedOffline = false;
}

/// Random key that makes a sale safe to retry: if a response is lost after the
/// server committed the sale, re-sending the same key returns the existing
/// invoice instead of creating a second one.
String _newIdempotencyKey() {
  final rnd = Random.secure();
  return List.generate(16, (_) => rnd.nextInt(256))
      .map((b) => b.toRadixString(16).padLeft(2, '0'))
      .join();
}

class CheckoutNotifier extends Notifier<CheckoutStatus> {
  @override
  CheckoutStatus build() => CheckoutStatus.idle;

  ApiClient get _api => ref.read(apiClientProvider);
  LocalDb get _db => ref.read(localDbProvider);

  Future<CheckoutResult> checkout({
    required List<CartItem> items,
    required double amountTendered,
    String? customerName,
    String? note,
  }) async {
    state = CheckoutStatus.loading;

    final payload = {
      'idempotency_key': _newIdempotencyKey(),
      'customer_name': customerName,
      'note': note,
      'amount_tendered': amountTendered,
      'items': items
          .map((c) => {
                'product_id': c.product.id,
                'qty': c.qty,
                'unit_price': c.product.price,
              })
          .toList(),
    };

    try {
      final response =
          await _api.post<Map<String, dynamic>>('/sales', data: payload);
      state = CheckoutStatus.success;
      return CheckoutResult.synced(response.data?['invoice_id']?.toString());
    } catch (e) {
      if (isNetworkError(e)) {
        // Server unreachable: keep the sale locally (same idempotency key) and
        // let the sync service push it later.
        await _db.enqueueSale(jsonEncode(payload));
        state = CheckoutStatus.success;
        return const CheckoutResult.queued();
      }
      // The server answered with an error (out of stock, invalid item, expired
      // session, ...). Don't pretend the sale happened.
      state = CheckoutStatus.error;
      return CheckoutResult.rejected(errorMessage(e));
    }
  }

  void reset() => state = CheckoutStatus.idle;
}

final checkoutProvider =
    NotifierProvider<CheckoutNotifier, CheckoutStatus>(CheckoutNotifier.new);

// ── Cart Panel ────────────────────────────────────────────────────────────────

class CartPanel extends ConsumerStatefulWidget {
  final ScrollController? scrollController;
  const CartPanel({super.key, this.scrollController});

  @override
  ConsumerState<CartPanel> createState() => _CartPanelState();
}

class _CartPanelState extends ConsumerState<CartPanel> {
  final _customerCtrl = TextEditingController();
  final _noteCtrl = TextEditingController();
  double _amountTendered = 0;

  @override
  void dispose() {
    _customerCtrl.dispose();
    _noteCtrl.dispose();
    super.dispose();
  }

  double get _change =>
      (_amountTendered -
              ref.read(cartProvider.notifier).total)
          .clamp(0, double.infinity);

  Future<void> _checkout() async {
    final cart = ref.read(cartProvider);
    if (cart.isEmpty) return;

    final result = await ref.read(checkoutProvider.notifier).checkout(
          items: cart,
          amountTendered: _amountTendered,
          customerName: _customerCtrl.text.trim().isEmpty
              ? null
              : _customerCtrl.text.trim(),
          note: _noteCtrl.text.trim().isEmpty ? null : _noteCtrl.text.trim(),
        );

    if (!mounted) return;
    final checkoutNotifier = ref.read(checkoutProvider.notifier);
    final messenger = ScaffoldMessenger.of(context);

    if (result.error != null) {
      // Keep the cart and tendered amount so the cashier can adjust and retry.
      messenger.showSnackBar(
        SnackBar(
          content: Text('Sale not completed: ${result.error}'),
          backgroundColor: Theme.of(context).colorScheme.error,
        ),
      );
      checkoutNotifier.reset();
      return;
    }

    ref.read(cartProvider.notifier).clear();
    setState(() => _amountTendered = 0);
    checkoutNotifier.reset();

    if (result.invoiceId != null) {
      // Stock changed on the server; reload the catalogue.
      ref.invalidate(allProductsProvider);
      context.push('/invoices/${result.invoiceId}');
    } else {
      messenger.showSnackBar(
        const SnackBar(
          content: Text('No connection — sale saved offline and will sync later'),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final cart = ref.watch(cartProvider);
    final checkoutStatus = ref.watch(checkoutProvider);
    final total = ref.watch(
      cartProvider.select((c) => c.fold<double>(0, (s, i) => s + i.lineTotal)),
    );

    return Column(
      children: [
        // Header
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          color: Theme.of(context).colorScheme.surfaceContainerLow,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('Cart', style: Theme.of(context).textTheme.titleMedium),
              if (cart.isNotEmpty)
                TextButton(
                  onPressed: () => ref.read(cartProvider.notifier).clear(),
                  child: const Text('Clear'),
                ),
            ],
          ),
        ),

        // Line items
        Expanded(
          child: cart.isEmpty
              ? const Center(child: Text('No items added yet'))
              : ListView.separated(
                  controller: widget.scrollController,
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  itemCount: cart.length,
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: (ctx, i) => _CartItemTile(item: cart[i]),
                ),
        ),

        if (cart.isNotEmpty) ...[
          const Divider(height: 1),
          Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextFormField(
                  controller: _customerCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Customer (optional)',
                    isDense: true,
                    prefixIcon: Icon(Icons.person_outline, size: 18),
                  ),
                ),
                const SizedBox(height: 8),
                TextFormField(
                  controller: _noteCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Note (optional)',
                    isDense: true,
                    prefixIcon: Icon(Icons.notes, size: 18),
                  ),
                ),
                const SizedBox(height: 12),
                _SummaryRow('Subtotal', total),
                const SizedBox(height: 4),
                _SummaryRow('Total', total, bold: true),
                const SizedBox(height: 8),
                _AmountTenderedRow(
                  total: total,
                  tendered: _amountTendered,
                  change: _change,
                  onTap: () => _showNumpad(context, total),
                ),
                const SizedBox(height: 12),
                FilledButton.icon(
                  icon: checkoutStatus == CheckoutStatus.loading
                      ? const SizedBox(
                          height: 18,
                          width: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.check),
                  label: const Text('Checkout'),
                  onPressed: (checkoutStatus == CheckoutStatus.loading ||
                          _amountTendered < total)
                      ? null
                      : _checkout,
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }

  void _showNumpad(BuildContext context, double total) {
    showModalBottomSheet(
      context: context,
      builder: (_) => Numpad(
        initialValue: total,
        onConfirm: (value) {
          setState(() => _amountTendered = value);
          Navigator.pop(context);
        },
      ),
    );
  }
}

// ── Cart item tile ────────────────────────────────────────────────────────────

class _CartItemTile extends ConsumerWidget {
  final CartItem item;
  const _CartItemTile({required this.item});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final notifier = ref.read(cartProvider.notifier);

    return ListTile(
      dense: true,
      title: Text(item.product.name,
          maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text('KSh ${item.product.price.toStringAsFixed(2)}'),
      leading: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          IconButton(
            icon: const Icon(Icons.remove, size: 18),
            onPressed: () => notifier.updateQty(item.product.id, item.qty - 1),
            visualDensity: VisualDensity.compact,
          ),
          SizedBox(
            width: 28,
            child: Text(
              '${item.qty}',
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodyMedium,
            ),
          ),
          IconButton(
            icon: const Icon(Icons.add, size: 18),
            onPressed: () => notifier.updateQty(item.product.id, item.qty + 1),
            visualDensity: VisualDensity.compact,
          ),
        ],
      ),
      trailing: Text(
        'KSh ${item.lineTotal.toStringAsFixed(2)}',
        style: const TextStyle(fontWeight: FontWeight.w500),
      ),
    );
  }
}

// ── Helper widgets ────────────────────────────────────────────────────────────

class _SummaryRow extends StatelessWidget {
  final String label;
  final double amount;
  final bool bold;
  const _SummaryRow(this.label, this.amount, {this.bold = false});

  @override
  Widget build(BuildContext context) {
    final style = bold
        ? Theme.of(context)
            .textTheme
            .bodyMedium!
            .copyWith(fontWeight: FontWeight.bold)
        : Theme.of(context).textTheme.bodyMedium;
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: style),
        Text('KSh ${amount.toStringAsFixed(2)}', style: style),
      ],
    );
  }
}

class _AmountTenderedRow extends StatelessWidget {
  final double total;
  final double tendered;
  final double change;
  final VoidCallback onTap;

  const _AmountTenderedRow({
    required this.total,
    required this.tendered,
    required this.change,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          border: Border.all(
              color: Theme.of(context).colorScheme.outlineVariant),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Tendered',
                    style: Theme.of(context).textTheme.bodySmall),
                Text(
                  tendered == 0
                      ? 'Tap to enter'
                      : 'KSh ${tendered.toStringAsFixed(2)}',
                  style: Theme.of(context).textTheme.bodyLarge,
                ),
              ],
            ),
            if (tendered >= total)
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text('Change',
                      style: Theme.of(context).textTheme.bodySmall),
                  Text(
                    'KSh ${change.toStringAsFixed(2)}',
                    style: Theme.of(context)
                        .textTheme
                        .bodyLarge!
                        .copyWith(color: Colors.green),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}
