import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../models/product.dart';
import '../../widgets/app_shell.dart';
import '../cart/cart_panel.dart';
import '../cart/pos_menu_bar.dart';
import '../cart/price_override.dart';
import '../cart/sale_preview.dart';
import '../customer/customer_select.dart';
import '../session/cashier_session.dart';
import 'product_search.dart';

// ── Cart state ────────────────────────────────────────────────────────────────

class CartItem {
  final Product product;
  final int qty;

  /// Effective unit price (KSh). Always matches `product.price` in SALE mode;
  /// editable in DRAFT/QUOTE mode.
  final double? unitPriceOverride;

  /// Absolute discount on this line (KSh), never more than the line's value.
  final double discount;

  /// Tracked percent discount so changing qty scales proportionally.
  final double discountPercent;

  const CartItem({
    required this.product,
    required this.qty,
    this.unitPriceOverride,
    this.discount = 0,
    this.discountPercent = 0,
  });

  double get unitPrice => unitPriceOverride ?? product.price;

  CartItem copyWith({
    int? qty,
    double? unitPriceOverride,
    double? discount,
    double? discountPercent,
    bool clearPriceOverride = false,
  }) => CartItem(
    product: product,
    qty: qty ?? this.qty,
    unitPriceOverride: clearPriceOverride
        ? null
        : (unitPriceOverride ?? this.unitPriceOverride),
    discount: discount ?? this.discount,
    discountPercent: discountPercent ?? this.discountPercent,
  );

  /// Price x quantity in whole shillings. Shelf prices include VAT, so this is
  /// what the customer pays for the line before any discount.
  double get lineGross => (unitPrice * qty).floorToDouble();

  /// What the customer pays for the line after its discount.
  double get lineTotal => lineGross - discount;
}

class CartNotifier extends Notifier<List<CartItem>> {
  @override
  List<CartItem> build() => [];

  /// Adds one of [product]. Returns false when that would exceed the stock.
  bool addProduct(Product product) {
    final idx = state.indexWhere((c) => c.product.id == product.id);
    if (idx >= 0) {
      if (state[idx].qty + 1 > product.stockQty) return false;
      state = [
        for (int i = 0; i < state.length; i++)
          if (i == idx) _withQty(state[i], state[i].qty + 1) else state[i],
      ];
    } else {
      if (product.stockQty < 1) return false;
      state = [...state, CartItem(product: product, qty: 1)];
    }
    return true;
  }

  void removeProduct(String productId) {
    state = state.where((c) => c.product.id != productId).toList();
  }

  void updateQty(String productId, int qty) {
    if (qty <= 0) {
      removeProduct(productId);
      return;
    }
    state = [
      for (final c in state)
        if (c.product.id == productId)
          (qty > c.product.stockQty ? c : _withQty(c, qty))
        else
          c,
    ];
  }

  /// Updates the line unit price (used in DRAFT/QUOTE mode).
  void updatePrice(String productId, double price) {
    final clampedPrice = price < 0 ? 0.0 : price;
    state = [
      for (final c in state)
        if (c.product.id == productId)
          () {
            final lineGross = (clampedPrice * c.qty).floorToDouble();
            final nextDiscount = c.discountPercent > 0
                ? (lineGross * c.discountPercent / 100).floorToDouble()
                : _clamp(c.discount, 0, lineGross);
            return c.copyWith(
              unitPriceOverride: clampedPrice,
              discount: nextDiscount,
            );
          }()
        else
          c,
    ];
  }

  /// Sets the line discount (KSh), kept between 0 and the line's value.
  void setDiscount(String productId, double amount, {double? percent}) {
    state = [
      for (final c in state)
        if (c.product.id == productId)
          () {
            final clamped = _clamp(amount.floorToDouble(), 0, c.lineGross);
            final pct =
                percent ?? (c.lineGross > 0 ? (clamped / c.lineGross) * 100 : 0);
            return c.copyWith(discount: clamped, discountPercent: pct);
          }()
        else
          c,
    ];
  }

  void clear() => state = [];

  double get total => state.fold(0, (sum, c) => sum + c.lineTotal);

  static CartItem _withQty(CartItem item, int qty) {
    final next = item.copyWith(qty: qty);
    final nextDiscount = item.discountPercent > 0
        ? (next.lineGross * item.discountPercent / 100).floorToDouble()
        : _clamp(item.discount, 0, next.lineGross);
    return next.copyWith(discount: nextDiscount);
  }

  static double _clamp(double v, double lo, double hi) =>
      v < lo ? lo : (v > hi ? hi : v);
}

final cartProvider = NotifierProvider<CartNotifier, List<CartItem>>(
  CartNotifier.new,
);

// Product loading lives in product_search.dart (allProductsProvider).

// ── Screen ────────────────────────────────────────────────────────────────────

class ProductGrid extends ConsumerStatefulWidget {
  const ProductGrid({super.key});

  @override
  ConsumerState<ProductGrid> createState() => _ProductGridState();
}

class _ProductGridState extends ConsumerState<ProductGrid> {
  final _searchFocusNode = FocusNode();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _searchFocusNode.requestFocus();
    });
  }

  @override
  void dispose() {
    _searchFocusNode.dispose();
    super.dispose();
  }

  void _clearCart() {
    ref.read(cartProvider.notifier).clear();
    ref.read(selectedCustomerProvider.notifier).set(null);
    ref.read(orderDiscountProvider.notifier).set(0);
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Cart cleared')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final isWide = MediaQuery.sizeOf(context).width >= 1100;
    final hasQuery = ref.watch(productSearchQueryProvider).trim().isNotEmpty;
    final docMode = ref.watch(posDocModeProvider);

    return CallbackShortcuts(
      bindings: <ShortcutActivator, VoidCallback>{
        const SingleActivator(LogicalKeyboardKey.f2): () =>
            showCustomerPicker(context),
        const SingleActivator(LogicalKeyboardKey.f3): () =>
            _searchFocusNode.requestFocus(),
        const SingleActivator(LogicalKeyboardKey.escape): () =>
            _searchFocusNode.requestFocus(),
        const SingleActivator(LogicalKeyboardKey.f4): () {
          if (ref.read(cartProvider).isNotEmpty) _clearCart();
        },
        const SingleActivator(LogicalKeyboardKey.f9): () {
          if (ref.read(editingDocIdProvider) != null &&
              ref.read(cartProvider).isNotEmpty) {
            ref.read(convertTriggerProvider.notifier).fire();
          }
        },
      },
      child: Focus(
        autofocus: false,
        child: AppShell(
          title: 'Point of Sale',
          actions: [
            _DocModeBar(currentMode: docMode),
            const SizedBox(width: 8),
            const CloseSessionButton(),
          ],
          floatingActionButton: isWide ? null : const _CartFab(),
          // Cashiers must open their till before the ERP accepts sales.
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 1700),
              child: SessionGate(
                child: Padding(
                  padding: EdgeInsets.all(isWide ? 16 : 12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const PosMenuBar(),
                      const SizedBox(height: 12),
                      Expanded(
                        child: isWide
                            ? Row(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  Expanded(
                                    flex: 7,
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.stretch,
                                      children: [
                                        _SaleSearchPanel(
                                          searchFocusNode: _searchFocusNode,
                                        ),
                                        if (hasQuery) ...[
                                          const SizedBox(height: 12),
                                          const SizedBox(
                                            height: 260,
                                            child: Card(
                                              clipBehavior: Clip.antiAlias,
                                              child: _ProductResults(),
                                            ),
                                          ),
                                        ],
                                        const _PromotionsBanner(),
                                        const SizedBox(height: 12),
                                        const Expanded(
                                          child: Card(
                                            clipBehavior: Clip.antiAlias,
                                            child: CartPanel(
                                              showItems: true,
                                              showCheckout: false,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 16),
                                  const Expanded(
                                    flex: 3,
                                    child: Card(
                                      clipBehavior: Clip.antiAlias,
                                      child: CartPanel(
                                        showItems: false,
                                        showCheckout: true,
                                      ),
                                    ),
                                  ),
                                ],
                              )
                            : Column(
                                children: [
                                  _SaleSearchPanel(
                                    searchFocusNode: _searchFocusNode,
                                  ),
                                  const _PromotionsBanner(),
                                  const SizedBox(height: 12),
                                  Expanded(
                                    child: hasQuery
                                        ? const Card(
                                            clipBehavior: Clip.antiAlias,
                                            child: _ProductResults(),
                                          )
                                        : const _SearchPrompt(),
                                  ),
                                ],
                              ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Compact document mode switcher (Sale / Draft / Quote) matching web POS.
class _DocModeBar extends ConsumerWidget {
  final PosDocMode currentMode;
  const _DocModeBar({required this.currentMode});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    Widget chip(String label, PosDocMode mode) {
      final active = currentMode == mode;
      return InkWell(
        borderRadius: BorderRadius.circular(6),
        onTap: () {
          ref.read(posDocModeProvider.notifier).set(mode);
          if (mode == PosDocMode.sale) {
            ref.read(editingDocIdProvider.notifier).set(null);
          }
        },
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          decoration: BoxDecoration(
            color: active ? colors.primary : Colors.transparent,
            borderRadius: BorderRadius.circular(6),
          ),
          child: Text(
            label,
            style: theme.textTheme.labelMedium?.copyWith(
              color: active ? colors.onPrimary : colors.onSurfaceVariant,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: colors.surfaceContainerLow,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: colors.outlineVariant),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          chip('Sale', PosDocMode.sale),
          chip('Draft', PosDocMode.draft),
          chip('Quote', PosDocMode.quote),
        ],
      ),
    );
  }
}

/// Emerald promotions banner matching web POS when `/promotions/preview`
/// returns applied discounts.
class _PromotionsBanner extends ConsumerWidget {
  const _PromotionsBanner();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final promosAsync = ref.watch(promoPreviewProvider);
    final cart = ref.watch(cartProvider);
    final promos = promosAsync.value ?? const <AppliedPromotion>[];
    if (promos.isEmpty || cart.isEmpty) return const SizedBox.shrink();

    final totalPromo = promos.fold<double>(0, (s, p) => s + p.amount);
    final nameById = {for (final c in cart) c.product.id: c.product.name};

    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: const Color(0xFF10B981).withValues(alpha: 0.12),
          border: Border.all(
            color: const Color(0xFF34D399).withValues(alpha: 0.45),
          ),
          borderRadius: BorderRadius.circular(12),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Promotions applied: -KSh ${totalPromo.toStringAsFixed(0)}',
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                color: const Color(0xFF6EE7B7),
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 4),
            for (final p in promos)
              Text(
                '${nameById[p.productId] ?? p.productId}: ${p.name} (-${p.amount.toStringAsFixed(0)})',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: const Color(0xFFA7F3D0),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _SaleSearchPanel extends ConsumerWidget {
  final FocusNode searchFocusNode;
  const _SaleSearchPanel({required this.searchFocusNode});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final docMode = ref.watch(posDocModeProvider);
    final colors = Theme.of(context).colorScheme;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                if (docMode != PosDocMode.sale) ...[
                  Text(
                    'Sales ${docMode == PosDocMode.draft ? 'Draft' : 'Quotation'}',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      color: colors.primary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(width: 14),
                ],
                const Expanded(child: CustomerSelectRow()),
              ],
            ),
            const SizedBox(height: 12),
            ProductSearchBar(focusNode: searchFocusNode),
          ],
        ),
      ),
    );
  }
}

class _SearchPrompt extends StatelessWidget {
  const _SearchPrompt();

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            Icons.qr_code_scanner_outlined,
            size: 48,
            color: colors.onSurfaceVariant.withValues(alpha: 0.55),
          ),
          const SizedBox(height: 12),
          Text(
            'Search for a product to begin',
            style: Theme.of(context).textTheme.titleSmall,
          ),
          const SizedBox(height: 4),
          Text(
            'Search by name, SKU, or barcode',
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
          ),
        ],
      ),
    );
  }
}

// ── Search results ────────────────────────────────────────────────────────────

/// The matches for the search box, as a list like the web POS's product
/// dropdown: name, SKU, stock and price. Tap a row to add it to the cart.
class _ProductResults extends ConsumerWidget {
  const _ProductResults();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncProducts = ref.watch(filteredProductsProvider);

    return asyncProducts.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (e, _) => Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.cloud_off_outlined, size: 40),
            const SizedBox(height: 8),
            const Text('Could not load products'),
            const SizedBox(height: 8),
            FilledButton.tonal(
              onPressed: () => ref.invalidate(allProductsProvider),
              child: const Text('Retry'),
            ),
          ],
        ),
      ),
      data: (products) {
        if (products.isEmpty) {
          // Still pull-to-refresh-able, so an empty catalogue isn't a dead end.
          return RefreshIndicator(
            onRefresh: () => ref.refresh(allProductsProvider.future),
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              children: const [
                SizedBox(height: 60),
                Center(child: Text('No products found')),
              ],
            ),
          );
        }
        final shown = products.take(50).toList();
        return RefreshIndicator(
          onRefresh: () => ref.refresh(allProductsProvider.future),
          child: ListView.separated(
            physics: const AlwaysScrollableScrollPhysics(),
            itemCount: shown.length,
            separatorBuilder: (_, _) => const Divider(height: 1),
            itemBuilder: (ctx, i) => _ProductResultTile(product: shown[i]),
          ),
        );
      },
    );
  }
}

class _ProductResultTile extends ConsumerWidget {
  final Product product;
  const _ProductResultTile({required this.product});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = Theme.of(context).colorScheme;
    final inCart = ref.watch(
      cartProvider.select((c) => c.any((i) => i.product.id == product.id)),
    );
    final inStock = product.stockQty > 0;

    return ListTile(
      dense: true,
      enabled: inStock,
      onTap: !inStock
          ? null
          : () {
              final added = ref.read(cartProvider.notifier).addProduct(product);
              if (!added) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(content: Text('Insufficient inventory')),
                );
              }
            },
      leading: Icon(
        inCart ? Icons.check_circle : Icons.add_circle_outline,
        color: inCart ? Colors.green : colors.onSurfaceVariant,
      ),
      title: Text(product.name, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text(
        inStock
            ? '${product.sku}  •  ${product.stockQty} available'
            : '${product.sku}  •  Out of stock',
        style: TextStyle(color: inStock ? null : colors.error),
      ),
      trailing: Text(
        'KSh ${product.price.toStringAsFixed(2)}',
        style: const TextStyle(fontWeight: FontWeight.w700),
      ),
    );
  }
}

// ── Cart FAB ──────────────────────────────────────────────────────────────────

class _CartFab extends ConsumerWidget {
  const _CartFab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final itemCount = ref.watch(
      cartProvider.select((c) => c.fold<int>(0, (s, i) => s + i.qty)),
    );

    return FloatingActionButton.extended(
      icon: Badge(
        label: Text('$itemCount'),
        isLabelVisible: itemCount > 0,
        child: const Icon(Icons.shopping_cart_outlined),
      ),
      label: const Text('Cart'),
      onPressed: () {
        showModalBottomSheet(
          context: context,
          isScrollControlled: true,
          builder: (_) => DraggableScrollableSheet(
            expand: false,
            initialChildSize: 0.85,
            builder: (_, ctrl) => CartPanel(scrollController: ctrl),
          ),
        );
      },
    );
  }
}
