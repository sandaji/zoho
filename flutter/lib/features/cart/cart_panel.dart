import 'dart:convert';
import 'dart:math';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../core/local_db.dart';
import '../../widgets/numpad.dart';
import '../customer/customer_select.dart';
import '../products/product_grid.dart';
import '../products/product_search.dart';
import '../session/cashier_session.dart';
import 'sale_preview.dart';

// ── Checkout state ────────────────────────────────────────────────────────────

enum CheckoutStatus { idle, loading, success, error }

/// Outcome of a checkout attempt.
class CheckoutResult {
  /// Set when the server accepted the sale.
  final String? invoiceId;
  final String? invoiceNo;
  final double? total;
  final double? change;

  /// True when the server couldn't be reached and the sale was saved locally
  /// to sync later.
  final bool queuedOffline;

  /// Set when the server rejected the sale (e.g. insufficient stock). Nothing
  /// was saved; the cashier must fix the cart and try again.
  final String? error;

  const CheckoutResult.synced(
    this.invoiceId, {
    this.invoiceNo,
    this.total,
    this.change,
  }) : queuedOffline = false,
       error = null;
  const CheckoutResult.queued()
    : invoiceId = null,
      invoiceNo = null,
      total = null,
      change = null,
      queuedOffline = true,
      error = null;
  const CheckoutResult.rejected(this.error)
    : invoiceId = null,
      invoiceNo = null,
      total = null,
      change = null,
      queuedOffline = false;
}

/// Random key that makes a sale safe to retry: if a response is lost after the
/// server committed the sale, re-sending the same key returns the existing
/// invoice instead of creating a second one.
String _newIdempotencyKey() {
  final rnd = Random.secure();
  return List.generate(
    16,
    (_) => rnd.nextInt(256),
  ).map((b) => b.toRadixString(16).padLeft(2, '0')).join();
}

/// Payment methods the till offers, as the ERP names them.
const _paymentMethods = <(String, String)>[
  ('cash', 'Cash'),
  ('card', 'Card'),
  ('mpesa', 'M-Pesa'),
  ('cheque', 'Cheque'),
  ('bank_transfer', 'Bank'),
];

class CheckoutNotifier extends Notifier<CheckoutStatus> {
  @override
  CheckoutStatus build() => CheckoutStatus.idle;

  ApiClient get _api => ref.read(apiClientProvider);
  LocalDb get _db => ref.read(localDbProvider);

  Future<CheckoutResult> checkout({
    required List<CartItem> items,
    required String paymentMethod,
    required double amountPaid,
    String? paymentReference,
    double orderDiscount = 0,
    String? customerId,
    String? note,
  }) async {
    state = CheckoutStatus.loading;

    // The ERP sets prices, tax and promotions itself, so only product ids,
    // quantities and the cashier's own discounts are sent.
    final notes = note ?? '';
    final key = _newIdempotencyKey();
    final isCash = paymentMethod == 'cash';
    final body = {
      'payment_method': paymentMethod,
      'amount_paid': amountPaid,
      if (!isCash) 'payment_reference': ?paymentReference,
      if (!isCash) 'payment_confirmed': true,
      if (orderDiscount > 0) 'discount': orderDiscount,
      if (customerId != null) 'customerId': customerId,
      if (notes.isNotEmpty) 'notes': notes,
      'items': items
          .map(
            (c) => {
              'productId': c.product.id,
              'quantity': c.qty,
              if (c.discount > 0) 'discount': c.discount,
            },
          )
          .toList(),
    };
    // What gets queued offline: the same body plus its idempotency key, which
    // the sync service sends as the Idempotency-Key header.
    final payload = {...body, 'idempotency_key': key};

    try {
      final response = await _api.post<dynamic>(
        '/pos/sales',
        data: body,
        headers: {'Idempotency-Key': key},
      );
      state = CheckoutStatus.success;
      final sale = response.data as Map<String, dynamic>;
      return CheckoutResult.synced(
        sale['id']?.toString(),
        invoiceNo: sale['invoice_no']?.toString(),
        total: (sale['grand_total'] as num?)?.toDouble(),
        change: (sale['change'] as num?)?.toDouble(),
      );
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

final checkoutProvider = NotifierProvider<CheckoutNotifier, CheckoutStatus>(
  CheckoutNotifier.new,
);

// ── Cart Panel ────────────────────────────────────────────────────────────────

class CartPanel extends ConsumerStatefulWidget {
  final ScrollController? scrollController;
  final bool showItems;
  final bool showCheckout;

  const CartPanel({
    super.key,
    this.scrollController,
    this.showItems = true,
    this.showCheckout = true,
  });

  @override
  ConsumerState<CartPanel> createState() => _CartPanelState();
}

class _CartPanelState extends ConsumerState<CartPanel> {
  final _noteCtrl = TextEditingController();
  final _discCtrl = TextEditingController();
  final _refCtrl = TextEditingController();
  double _amountTendered = 0;
  String _method = 'cash';
  bool _confirmed = false;

  @override
  void dispose() {
    _noteCtrl.dispose();
    _discCtrl.dispose();
    _refCtrl.dispose();
    super.dispose();
  }

  double _changeFor(double total) =>
      _amountTendered > total ? _amountTendered - total : 0;

  /// Starts the next sale from a clean slate (run when the cart empties).
  void _resetSale() {
    if (!mounted) return;
    ref.read(orderDiscountProvider.notifier).set(0);
    _discCtrl.clear();
    _refCtrl.clear();
    _noteCtrl.clear();
    setState(() {
      _amountTendered = 0;
      _confirmed = false;
    });
  }

  Future<void> _checkout(double total) async {
    final cart = ref.read(cartProvider);
    if (cart.isEmpty) return;
    final isCash = _method == 'cash';

    final result = await ref
        .read(checkoutProvider.notifier)
        .checkout(
          items: cart,
          paymentMethod: _method,
          // Cards, M-Pesa, etc. are paid in full; cash is whatever was handed over.
          amountPaid: isCash ? _amountTendered : total,
          paymentReference: isCash ? null : _refCtrl.text.trim(),
          orderDiscount: ref.read(orderDiscountProvider),
          customerId: ref.read(selectedCustomerProvider)?.id,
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
    ref.read(selectedCustomerProvider.notifier).set(null);
    _resetSale();
    checkoutNotifier.reset();

    if (result.invoiceId != null) {
      // Stock and the till's totals changed on the server; reload both.
      ref.invalidate(allProductsProvider);
      ref.invalidate(currentSessionProvider);
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Sale complete'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (result.invoiceNo != null) Text('Invoice ${result.invoiceNo}'),
              if (result.total != null)
                Text('Total: KSh ${result.total!.toStringAsFixed(2)}'),
              if (isCash && result.change != null)
                Text(
                  'Change: KSh ${result.change!.toStringAsFixed(2)}',
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
            ],
          ),
          actions: [
            FilledButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Done'),
            ),
          ],
        ),
      );
    } else {
      messenger.showSnackBar(
        const SnackBar(
          content: Text(
            'No connection — sale saved offline and will sync later',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final cart = ref.watch(cartProvider);
    final checkoutStatus = ref.watch(checkoutProvider);
    final orderDiscount = ref.watch(orderDiscountProvider);

    // Emptying the cart (Clear, or a finished sale) resets the payment panel.
    ref.listen<List<CartItem>>(cartProvider, (_, next) {
      if (next.isEmpty) _resetSale();
    });

    // Prices include VAT. The ERP prices the cart (VAT, promotions); until it
    // answers, or when offline, an on-device estimate is shown.
    final preview = cart.isEmpty
        ? SalePreview.estimate(cart)
        : (ref.watch(salePreviewProvider).value ??
              SalePreview.estimate(cart, orderDiscount: orderDiscount));
    final total = preview.total;
    final theme = Theme.of(context);

    return Column(
      children: [
        // Header
        if (widget.showItems)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            decoration: BoxDecoration(
              color: theme.colorScheme.surface,
              border: Border(
                bottom: BorderSide(
                  color: theme.colorScheme.outlineVariant.withValues(
                    alpha: 0.65,
                  ),
                ),
              ),
            ),
            child: Row(
              children: [
                Icon(
                  Icons.shopping_cart_outlined,
                  size: 20,
                  color: theme.colorScheme.primary,
                ),
                const SizedBox(width: 10),
                Text(
                  'Shopping Cart',
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: theme.colorScheme.secondaryContainer,
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Text(
                    '${cart.length} ${cart.length == 1 ? 'item' : 'items'}',
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: theme.colorScheme.onSecondaryContainer,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                const Spacer(),
                if (cart.isNotEmpty)
                  TextButton.icon(
                    onPressed: () {
                      ref.read(cartProvider.notifier).clear();
                      ref.read(selectedCustomerProvider.notifier).set(null);
                    },
                    icon: const Icon(Icons.delete_outline, size: 18),
                    label: const Text('Clear Cart'),
                    style: TextButton.styleFrom(
                      foregroundColor: theme.colorScheme.error,
                    ),
                  ),
              ],
            ),
          ),

        // Line items
        if (widget.showItems)
          Expanded(
            flex: widget.showCheckout ? 3 : 1,
            child: cart.isEmpty
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.shopping_cart_outlined,
                            size: 52,
                            color: theme.colorScheme.outlineVariant,
                          ),
                          const SizedBox(height: 12),
                          Text(
                            'Cart is empty',
                            style: theme.textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Search and add products to get started',
                            textAlign: TextAlign.center,
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: theme.colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                  )
                : _CartItems(cart: cart, controller: widget.scrollController),
          ),

        if (widget.showCheckout)
          if (widget.showItems)
            Flexible(
              flex: 4,
              child: SingleChildScrollView(
                child: _buildCheckoutSection(
                  context,
                  cart,
                  preview,
                  total,
                  checkoutStatus,
                ),
              ),
            )
          else
            Expanded(
              child: SingleChildScrollView(
                child: _buildCheckoutSection(
                  context,
                  cart,
                  preview,
                  total,
                  checkoutStatus,
                ),
              ),
            ),
      ],
    );
  }

  Widget _buildCheckoutSection(
    BuildContext context,
    List<CartItem> cart,
    SalePreview preview,
    double total,
    CheckoutStatus checkoutStatus,
  ) {
    final theme = Theme.of(context);
    final isCash = _method == 'cash';
    // Cash needs enough handed over; everything else needs the payment
    // confirmed with its reference (M-Pesa code, card slip, cheque number...).
    final canPay = isCash
        ? _amountTendered >= total
        : (_confirmed && _refCtrl.text.trim().isNotEmpty);

    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(
                Icons.credit_card_outlined,
                size: 19,
                color: theme.colorScheme.primary,
              ),
              const SizedBox(width: 8),
              Text(
                'Payment & Checkout',
                style: theme.textTheme.titleSmall?.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          if (cart.isNotEmpty) ...[
            TextFormField(
              controller: _noteCtrl,
              decoration: const InputDecoration(
                labelText: 'Note (optional)',
                isDense: true,
                prefixIcon: Icon(Icons.notes, size: 18),
              ),
            ),
            const SizedBox(height: 12),
          ],
          // Order summary. Prices include VAT: Subtotal is ex-VAT, VAT is the
          // tax inside the prices, Discount is 0 unless one applies.
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: theme.colorScheme.primary.withValues(alpha: 0.05),
              border: Border.all(
                color: theme.colorScheme.primary.withValues(alpha: 0.15),
              ),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Column(
              children: [
                _SummaryRow('Subtotal (excl. VAT)', preview.subtotal),
                const SizedBox(height: 6),
                _SummaryRow('VAT', preview.tax),
                const SizedBox(height: 6),
                _SummaryRow(
                  'Discount',
                  preview.discount,
                  negative: preview.discount > 0,
                ),
                const Divider(height: 18),
                _SummaryRow(
                  preview.isEstimate && cart.isNotEmpty
                      ? 'Total (estimate)'
                      : 'Total',
                  total,
                  bold: true,
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          if (cart.isNotEmpty) ...[
            Text(
              'Order Discount (KSh)',
              style: theme.textTheme.labelLarge?.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 6),
            TextField(
              controller: _discCtrl,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(hintText: '0', isDense: true),
              onChanged: (v) => ref
                  .read(orderDiscountProvider.notifier)
                  .set(double.tryParse(v.trim()) ?? 0),
            ),
            const SizedBox(height: 14),
          ],
          Text(
            'Payment Method',
            style: theme.textTheme.labelLarge?.copyWith(
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 6),
          DropdownButtonFormField<String>(
            initialValue: _method,
            isDense: true,
            items: [
              for (final m in _paymentMethods)
                DropdownMenuItem(value: m.$1, child: Text(m.$2)),
            ],
            onChanged: (v) {
              if (v == null) return;
              setState(() {
                _method = v;
                _amountTendered = 0;
                _confirmed = false;
                _refCtrl.clear();
              });
            },
          ),
          const SizedBox(height: 14),
          if (isCash) ...[
            _AmountTenderedRow(
              total: total,
              tendered: _amountTendered,
              change: _changeFor(total),
              onTap: () => _showNumpad(context, total),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                OutlinedButton(
                  onPressed: total > 0
                      ? () => setState(() => _amountTendered = total)
                      : null,
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(0, 38),
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                  ),
                  child: const Text('Exact'),
                ),
                for (final amount in const [1000.0, 2000.0, 5000.0])
                  OutlinedButton(
                    onPressed: () => setState(() => _amountTendered = amount),
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size(0, 38),
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                    ),
                    child: Text(amount.toInt().toString()),
                  ),
              ],
            ),
          ] else ...[
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFFFEF3C7).withValues(alpha: 0.08),
                border: Border.all(
                  color: const Color(0xFFFBBF24).withValues(alpha: 0.4),
                ),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Payment reference',
                    style: theme.textTheme.labelLarge?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 6),
                  TextField(
                    controller: _refCtrl,
                    maxLength: 120,
                    decoration: const InputDecoration(
                      hintText: 'M-Pesa code, card slip, cheque number…',
                      isDense: true,
                      counterText: '',
                    ),
                    onChanged: (_) => setState(() {}),
                  ),
                  CheckboxListTile(
                    value: _confirmed,
                    onChanged: (v) => setState(() => _confirmed = v ?? false),
                    controlAffinity: ListTileControlAffinity.leading,
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                    title: const Text(
                      'I confirm this payment has been received and verified.',
                    ),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 14),
          FilledButton.icon(
            icon: checkoutStatus == CheckoutStatus.loading
                ? const SizedBox(
                    height: 18,
                    width: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.check_circle_outline),
            label: const Text('Complete Sale'),
            style: FilledButton.styleFrom(
              minimumSize: const Size(0, 54),
              textStyle: const TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.w700,
              ),
            ),
            onPressed:
                (cart.isEmpty ||
                    checkoutStatus == CheckoutStatus.loading ||
                    !canPay)
                ? null
                : () => _checkout(total),
          ),
        ],
      ),
    );
  }

  void _showNumpad(BuildContext context, double total) {
    showModalBottomSheet(
      context: context,
      // Let the sheet use the full window height, and keep it keypad-sized on
      // wide desktop windows.
      isScrollControlled: true,
      constraints: const BoxConstraints(maxWidth: 420),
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

// ── Cart table ────────────────────────────────────────────────────────────────

const double _skuW = 110;
const double _qtyW = 130;
const double _priceW = 80;
const double _discW = 80;
const double _totalW = 100;
const double _actW = 48;

/// The cart lines. Wide panels get the web POS's table (Item Code, Name, Qty,
/// Price, Discount, Total, Action); narrow ones (phone, bottom sheet) get
/// compact rows.
class _CartItems extends StatelessWidget {
  final List<CartItem> cart;
  final ScrollController? controller;
  const _CartItems({required this.cart, this.controller});

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final wide = constraints.maxWidth >= 640;
        return Column(
          children: [
            if (wide) const _CartHeaderRow(),
            Expanded(
              child: ListView.separated(
                controller: controller,
                padding: const EdgeInsets.symmetric(vertical: 4),
                itemCount: cart.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (ctx, i) => wide
                    ? _CartRow(item: cart[i])
                    : _CartItemTile(item: cart[i]),
              ),
            ),
          ],
        );
      },
    );
  }
}

class _CartHeaderRow extends StatelessWidget {
  const _CartHeaderRow();

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final style = theme.textTheme.labelMedium?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
      fontWeight: FontWeight.w700,
    );
    Widget cell(String text, double width, TextAlign align) =>
        SizedBox(width: width, child: Text(text, style: style, textAlign: align));

    return Container(
      color: theme.colorScheme.surfaceContainerLow,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      child: Row(
        children: [
          cell('Item Code', _skuW, TextAlign.left),
          Expanded(child: Text('Name', style: style)),
          cell('Qty', _qtyW, TextAlign.center),
          cell('Price', _priceW, TextAlign.right),
          cell('Discount', _discW, TextAlign.center),
          cell('Total', _totalW, TextAlign.right),
          cell('Action', _actW, TextAlign.center),
        ],
      ),
    );
  }
}

class _CartRow extends ConsumerWidget {
  final CartItem item;
  const _CartRow({required this.item});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final notifier = ref.read(cartProvider.notifier);
    final hasDiscount = item.discount > 0;

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      child: Row(
        children: [
          SizedBox(
            width: _skuW,
            child: Text(
              item.product.sku,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.bodySmall?.copyWith(
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          Expanded(
            child: Text(
              item.product.name,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.bodyMedium?.copyWith(
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
          SizedBox(width: _qtyW, child: _QtyStepper(item: item)),
          SizedBox(
            width: _priceW,
            child: Text(
              item.product.price.toStringAsFixed(0),
              textAlign: TextAlign.right,
              style: theme.textTheme.bodyMedium,
            ),
          ),
          SizedBox(
            width: _discW,
            child: TextButton(
              onPressed: () => _editDiscount(context, notifier, item),
              style: TextButton.styleFrom(
                minimumSize: const Size(0, 32),
                padding: EdgeInsets.zero,
              ),
              child: Text(
                hasDiscount ? item.discount.toStringAsFixed(0) : '0',
                style: TextStyle(
                  color: hasDiscount
                      ? const Color(0xFF34D399)
                      : theme.colorScheme.onSurfaceVariant,
                  fontWeight: hasDiscount ? FontWeight.w600 : null,
                ),
              ),
            ),
          ),
          SizedBox(
            width: _totalW,
            child: Text(
              item.lineTotal.toStringAsFixed(0),
              textAlign: TextAlign.right,
              style: theme.textTheme.bodyMedium?.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          SizedBox(
            width: _actW,
            child: IconButton(
              tooltip: 'Remove',
              icon: const Icon(Icons.delete_outline, size: 20),
              color: theme.colorScheme.error,
              onPressed: () => notifier.removeProduct(item.product.id),
            ),
          ),
        ],
      ),
    );
  }
}

class _QtyStepper extends ConsumerWidget {
  final CartItem item;
  const _QtyStepper({required this.item});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final notifier = ref.read(cartProvider.notifier);
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        IconButton(
          icon: const Icon(Icons.remove, size: 18),
          onPressed: () => notifier.updateQty(item.product.id, item.qty - 1),
          visualDensity: VisualDensity.compact,
        ),
        SizedBox(
          width: 32,
          child: Text(
            '${item.qty}',
            textAlign: TextAlign.center,
            style: Theme.of(context).textTheme.bodyMedium,
          ),
        ),
        IconButton(
          icon: const Icon(Icons.add, size: 18),
          onPressed: () {
            if (item.qty + 1 > item.product.stockQty) {
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(content: Text('Insufficient inventory')),
              );
              return;
            }
            notifier.updateQty(item.product.id, item.qty + 1);
          },
          visualDensity: VisualDensity.compact,
        ),
      ],
    );
  }
}

/// Compact line for narrow panels: tap it to set a discount.
class _CartItemTile extends ConsumerWidget {
  final CartItem item;
  const _CartItemTile({required this.item});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final notifier = ref.read(cartProvider.notifier);
    final colors = Theme.of(context).colorScheme;

    return ListTile(
      dense: true,
      onTap: () => _editDiscount(context, notifier, item),
      title: Text(
        item.product.name,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
      ),
      subtitle: Text(
        item.discount > 0
            ? 'KSh ${item.product.price.toStringAsFixed(2)}  •  Discount ${item.discount.toStringAsFixed(0)}'
            : 'KSh ${item.product.price.toStringAsFixed(2)}',
      ),
      leading: _QtyStepper(item: item),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            'KSh ${item.lineTotal.toStringAsFixed(2)}',
            style: const TextStyle(fontWeight: FontWeight.w500),
          ),
          IconButton(
            tooltip: 'Remove',
            icon: const Icon(Icons.delete_outline, size: 20),
            color: colors.error,
            onPressed: () => notifier.removeProduct(item.product.id),
          ),
        ],
      ),
    );
  }
}

/// Asks for a line discount (percentage or fixed amount) and applies it.
Future<void> _editDiscount(
  BuildContext context,
  CartNotifier notifier,
  CartItem item,
) async {
  final amount = await showDialog<double>(
    context: context,
    builder: (_) => _DiscountDialog(item: item),
  );
  if (amount != null) notifier.setDiscount(item.product.id, amount);
}

class _DiscountDialog extends StatefulWidget {
  final CartItem item;
  const _DiscountDialog({required this.item});

  @override
  State<_DiscountDialog> createState() => _DiscountDialogState();
}

class _DiscountDialogState extends State<_DiscountDialog> {
  late final TextEditingController _ctrl;
  bool _percent = false;

  @override
  void initState() {
    super.initState();
    final d = widget.item.discount;
    _ctrl = TextEditingController(text: d > 0 ? d.toStringAsFixed(0) : '');
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  /// The discount in shillings for what's typed, kept within the line's value.
  double get _amount {
    final value = double.tryParse(_ctrl.text.trim()) ?? 0;
    final gross = widget.item.lineGross;
    var amount = _percent
        ? (gross * (value > 100 ? 100 : value) / 100).floorToDouble()
        : value.floorToDouble();
    if (amount < 0) amount = 0;
    if (amount > gross) amount = gross;
    return amount;
  }

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    final amount = _amount;
    return AlertDialog(
      title: Text('Discount: ${item.product.name}'),
      content: SizedBox(
        width: 340,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                ChoiceChip(
                  label: const Text('Percentage'),
                  selected: _percent,
                  onSelected: (_) => setState(() => _percent = true),
                ),
                const SizedBox(width: 8),
                ChoiceChip(
                  label: const Text('Fixed amount'),
                  selected: !_percent,
                  onSelected: (_) => setState(() => _percent = false),
                ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _ctrl,
              autofocus: true,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
              ),
              decoration: InputDecoration(
                labelText: _percent ? 'Percent (0-100)' : 'Amount (KSh)',
              ),
              onChanged: (_) => setState(() {}),
              onSubmitted: (_) => Navigator.pop(context, _amount),
            ),
            const SizedBox(height: 12),
            Text('Line total: KSh ${item.lineGross.toStringAsFixed(2)}'),
            Text(
              'After discount: KSh ${(item.lineGross - amount).toStringAsFixed(2)}',
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        if (item.discount > 0)
          TextButton(
            onPressed: () => Navigator.pop(context, 0.0),
            child: const Text('Remove'),
          ),
        FilledButton(
          onPressed: () => Navigator.pop(context, amount),
          child: const Text('Apply Discount'),
        ),
      ],
    );
  }
}

// ── Helper widgets ────────────────────────────────────────────────────────────

class _SummaryRow extends StatelessWidget {
  final String label;
  final double amount;
  final bool bold;

  /// Shows the amount with a leading minus (for discounts).
  final bool negative;
  const _SummaryRow(
    this.label,
    this.amount, {
    this.bold = false,
    this.negative = false,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final labelStyle = bold
        ? theme.textTheme.bodyLarge?.copyWith(fontWeight: FontWeight.w700)
        : theme.textTheme.bodyMedium;
    final amountStyle = bold
        ? theme.textTheme.titleMedium?.copyWith(
            color: theme.colorScheme.primary,
            fontWeight: FontWeight.w700,
          )
        : theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600);
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: labelStyle),
        Text(
          '${negative ? '-' : ''}KSh ${amount.toStringAsFixed(2)}',
          style: amountStyle,
        ),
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
    final colors = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'Amount Tendered',
          style: Theme.of(
            context,
          ).textTheme.labelLarge?.copyWith(fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 6),
        Material(
          color: Colors.transparent,
          borderRadius: BorderRadius.circular(8),
          child: InkWell(
            onTap: onTap,
            borderRadius: BorderRadius.circular(8),
            child: Container(
              height: 50,
              padding: const EdgeInsets.symmetric(horizontal: 14),
              decoration: BoxDecoration(
                color: const Color(0xFF0F172A),
                border: Border.all(color: colors.outlineVariant),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Row(
                children: [
                  Text(
                    tendered == 0 ? '0.00' : tendered.toStringAsFixed(2),
                    style: Theme.of(
                      context,
                    ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  const Spacer(),
                  Icon(
                    Icons.dialpad_outlined,
                    size: 18,
                    color: colors.onSurfaceVariant,
                  ),
                ],
              ),
            ),
          ),
        ),
        if (tendered > 0 && tendered >= total) ...[
          const SizedBox(height: 10),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Change Due',
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
              ),
              Text(
                'KSh ${change.toStringAsFixed(2)}',
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                  color: const Color(0xFF34D399),
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ],
        if (tendered > 0 && tendered < total) ...[
          const SizedBox(height: 6),
          Text(
            'Insufficient amount tendered',
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: colors.error),
          ),
        ],
      ],
    );
  }
}
