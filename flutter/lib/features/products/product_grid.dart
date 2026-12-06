import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../models/product.dart';
import '../../widgets/app_shell.dart';
import '../cart/cart_panel.dart';
import '../customer/customer_select.dart';
import '../session/cashier_session.dart';
import 'product_search.dart';

// ── Cart state ────────────────────────────────────────────────────────────────

class CartItem {
  final Product product;
  final int qty;

  /// Absolute discount on this line (KSh), never more than the line's value.
  final double discount;

  const CartItem({required this.product, required this.qty, this.discount = 0});

  CartItem copyWith({int? qty, double? discount}) => CartItem(
    product: product,
    qty: qty ?? this.qty,
    discount: discount ?? this.discount,
  );

  /// Price x quantity in whole shillings. Shelf prices include VAT, so this is
  /// what the customer pays for the line before any discount.
  double get lineGross => (product.price * qty).floorToDouble();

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

  /// Sets the line discount (KSh), kept between 0 and the line's value.
  void setDiscount(String productId, double amount) {
    state = [
      for (final c in state)
        if (c.product.id == productId)
          c.copyWith(discount: _clamp(amount.floorToDouble(), 0, c.lineGross))
        else
          c,
    ];
  }

  void clear() => state = [];

  double get total => state.fold(0, (sum, c) => sum + c.lineTotal);

  static CartItem _withQty(CartItem item, int qty) {
    final next = item.copyWith(qty: qty);
    return next.copyWith(discount: _clamp(item.discount, 0, next.lineGross));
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
  @override
  Widget build(BuildContext context) {
    final isWide = MediaQuery.sizeOf(context).width >= 1100;
    final hasQuery = ref.watch(productSearchQueryProvider).trim().isNotEmpty;

    return AppShell(
      title: 'Point of Sale',
      actions: const [CloseSessionButton()],
      floatingActionButton: isWide ? null : const _CartFab(),
      // Cashiers must open their till before the ERP accepts sales.
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 1700),
          child: SessionGate(
            child: Padding(
              padding: EdgeInsets.all(isWide ? 16 : 12),
              child: isWide
                  ? Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Expanded(
                          flex: 7,
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              const _SaleSearchPanel(),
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
                              const SizedBox(height: 12),
                              Expanded(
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
                        Expanded(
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
                        const _SaleSearchPanel(),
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
          ),
        ),
      ),
    );
  }
}

class _SaleSearchPanel extends StatelessWidget {
  const _SaleSearchPanel();

  @override
  Widget build(BuildContext context) {
    return const Card(
      child: Padding(
        padding: EdgeInsets.all(14),
        child: Column(
          children: [
            CustomerSelectRow(),
            SizedBox(height: 12),
            ProductSearchBar(),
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
