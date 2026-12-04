import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/local_db.dart';
import '../../models/product.dart';

// ── Providers ─────────────────────────────────────────────────────────────────

/// Loads the product catalogue.
///
/// Fetches from the server and refreshes the local cache. If the server can't
/// be reached it falls back to the cache; only if the cache is empty too does
/// it surface an error (so a first launch while offline shows a retry button
/// instead of a misleading "No products found").
///
/// Invalidate (or refresh) this provider to reload; [filteredProductsProvider]
/// watches it, so the grid updates automatically.
final allProductsProvider = FutureProvider<List<Product>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final db = ref.watch(localDbProvider);

  try {
    final response = await api.get<List<dynamic>>('/products');
    final products = (response.data as List)
        .map((e) => Product.fromJson(e as Map<String, dynamic>))
        .toList();
    await db.replaceProducts(products.map(Product.toCacheCompanion).toList());
    return products;
  } catch (_) {
    final rows = await db.getAllProducts();
    if (rows.isEmpty) rethrow;
    return rows.map(Product.fromCache).toList();
  }
});

/// Simple Notifier to hold the search query string.
class _SearchQueryNotifier extends Notifier<String> {
  @override
  String build() => '';

  void set(String query) => state = query;
  void clear() => state = '';
}

final productSearchQueryProvider =
    NotifierProvider<_SearchQueryNotifier, String>(_SearchQueryNotifier.new);

/// The catalogue filtered by the current search query (name, SKU, category or
/// barcode).
final filteredProductsProvider = FutureProvider<List<Product>>((ref) async {
  final query = ref.watch(productSearchQueryProvider).toLowerCase().trim();
  final all = await ref.watch(allProductsProvider.future);

  if (query.isEmpty) return all;
  return all.where((p) {
    return p.name.toLowerCase().contains(query) ||
        p.sku.toLowerCase().contains(query) ||
        (p.category?.toLowerCase().contains(query) ?? false) ||
        (p.barcode?.toLowerCase().contains(query) ?? false);
  }).toList();
});

// ── Widget ────────────────────────────────────────────────────────────────────

class ProductSearchBar extends ConsumerWidget {
  const ProductSearchBar({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final query = ref.watch(productSearchQueryProvider);
    final notifier = ref.read(productSearchQueryProvider.notifier);

    return SearchBar(
      hintText: 'Search products…',
      leading: const Icon(Icons.search),
      trailing: [
        if (query.isNotEmpty)
          IconButton(
            icon: const Icon(Icons.clear),
            onPressed: notifier.clear,
          ),
      ],
      onChanged: notifier.set,
    );
  }
}
