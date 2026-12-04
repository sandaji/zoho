import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../models/product.dart';
import '../../widgets/app_shell.dart';
import '../cart/cart_panel.dart';
import 'product_search.dart';

// ── Cart state ────────────────────────────────────────────────────────────────

class CartItem {
  final Product product;
  final int qty;
  const CartItem({required this.product, required this.qty});
  CartItem copyWith({int? qty}) => CartItem(product: product, qty: qty ?? this.qty);
  double get lineTotal => product.price * qty;
}

class CartNotifier extends Notifier<List<CartItem>> {
  @override
  List<CartItem> build() => [];

  void addProduct(Product product) {
    final idx = state.indexWhere((c) => c.product.id == product.id);
    if (idx >= 0) {
      state = [
        for (int i = 0; i < state.length; i++)
          if (i == idx) state[i].copyWith(qty: state[i].qty + 1) else state[i],
      ];
    } else {
      state = [...state, CartItem(product: product, qty: 1)];
    }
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
        if (c.product.id == productId) c.copyWith(qty: qty) else c,
    ];
  }

  void clear() => state = [];

  double get total => state.fold(0, (sum, c) => sum + c.lineTotal);
}

final cartProvider =
    NotifierProvider<CartNotifier, List<CartItem>>(CartNotifier.new);

// Product loading lives in product_search.dart (allProductsProvider).

// ── Screen ────────────────────────────────────────────────────────────────────

class ProductGrid extends ConsumerWidget {
  const ProductGrid({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isWide = MediaQuery.sizeOf(context).width >= 800;

    return AppShell(
      title: 'Products',
      bottom: const PreferredSize(
        preferredSize: Size.fromHeight(56),
        child: Padding(
          padding: EdgeInsets.fromLTRB(12, 0, 12, 8),
          child: ProductSearchBar(),
        ),
      ),
      floatingActionButton: isWide ? null : _CartFab(),
      child: isWide
          ? Row(
              children: [
                Expanded(flex: 3, child: _ProductGridBody()),
                const VerticalDivider(width: 1),
                const SizedBox(width: 320, child: CartPanel()),
              ],
            )
          : _ProductGridBody(),
    );
  }
}

// ── Grid body ─────────────────────────────────────────────────────────────────

class _ProductGridBody extends ConsumerWidget {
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
                SizedBox(height: 120),
                Center(child: Text('No products found')),
              ],
            ),
          );
        }
        return RefreshIndicator(
          onRefresh: () => ref.refresh(allProductsProvider.future),
          child: GridView.builder(
            padding: const EdgeInsets.all(12),
            gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
              maxCrossAxisExtent: 180,
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: 0.8,
            ),
            itemCount: products.length,
            itemBuilder: (ctx, i) => _ProductCard(product: products[i]),
          ),
        );
      },
    );
  }
}

// ── Product card ──────────────────────────────────────────────────────────────

class _ProductCard extends ConsumerWidget {
  final Product product;
  const _ProductCard({required this.product});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final inCart = ref.watch(
      cartProvider.select((c) => c.any((i) => i.product.id == product.id)),
    );

    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => ref.read(cartProvider.notifier).addProduct(product),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: product.imageUrl != null
                  ? Image.network(product.imageUrl!, fit: BoxFit.cover)
                  : Container(
                      color: Theme.of(context)
                          .colorScheme
                          .surfaceContainerHighest,
                      child: const Icon(Icons.inventory_2_outlined, size: 40),
                    ),
            ),
            Padding(
              padding: const EdgeInsets.all(8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    product.name,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                  const SizedBox(height: 4),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        'KSh ${product.price.toStringAsFixed(2)}',
                        style: Theme.of(context)
                            .textTheme
                            .bodySmall!
                            .copyWith(fontWeight: FontWeight.bold),
                      ),
                      if (inCart)
                        const Icon(Icons.check_circle,
                            size: 16, color: Colors.green),
                    ],
                  ),
                  if (product.stockQty <= 0)
                    Text(
                      'Out of stock',
                      style: TextStyle(
                          color: Theme.of(context).colorScheme.error,
                          fontSize: 10),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ── Cart FAB ──────────────────────────────────────────────────────────────────

class _CartFab extends ConsumerWidget {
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
            initialChildSize: 0.7,
            builder: (_, ctrl) => CartPanel(scrollController: ctrl),
          ),
        );
      },
    );
  }
}
