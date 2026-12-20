import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/local_db.dart';
import '../../models/product.dart';
import '../auth/auth_controller.dart';
import 'product_grid.dart';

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
  final branchId = ref.watch(
    authControllerProvider.select((s) => s.user?.branchId),
  );

  try {
    // The ERP pages its product list; read every page. Passing the user's
    // branch makes `branchInventory` carry that branch's stock only.
    final products = <Product>[];
    var page = 1;
    while (true) {
      final response = await api.get<dynamic>(
        '/products',
        params: {'page': page, 'limit': 200, 'branchId': ?branchId},
      );
      final data = response.data as Map<String, dynamic>;
      for (final raw in (data['products'] as List)) {
        final json = raw as Map<String, dynamic>;
        final status = json['status'];
        if (status is String && status != 'active') continue;
        products.add(Product.fromJson(json));
      }
      final totalPages =
          ((data['pagination'] as Map?)?['totalPages'] as num?)?.toInt() ?? 1;
      if (page >= totalPages) break;
      page++;
    }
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

class ProductSearchBar extends ConsumerStatefulWidget {
  final FocusNode? focusNode;
  const ProductSearchBar({super.key, this.focusNode});

  @override
  ConsumerState<ProductSearchBar> createState() => _ProductSearchBarState();
}

class _ProductSearchBarState extends ConsumerState<ProductSearchBar> {
  final _queryController = TextEditingController();

  @override
  void dispose() {
    _queryController.dispose();
    super.dispose();
  }

  /// Enter (or a barcode scanner's Enter): add the exact barcode/SKU match, or
  /// else the first result, then clear the box ready for the next item.
  Future<void> _addFromSearch(String value) async {
    final products = await ref.read(filteredProductsProvider.future);
    if (!mounted || products.isEmpty) return;

    final q = value.trim().toLowerCase();
    final exact = products.where(
      (p) => p.sku.toLowerCase() == q || (p.barcode?.toLowerCase() == q),
    );
    final pick = exact.isNotEmpty ? exact.first : products.first;

    final added = ref.read(cartProvider.notifier).addProduct(pick);
    if (!added) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Insufficient inventory: ${pick.name}')),
      );
      return;
    }
    _queryController.clear();
    ref.read(productSearchQueryProvider.notifier).clear();
  }

  @override
  Widget build(BuildContext context) {
    final query = ref.watch(productSearchQueryProvider);
    final notifier = ref.read(productSearchQueryProvider.notifier);
    final colors = Theme.of(context).colorScheme;

    return SearchBar(
      controller: _queryController,
      focusNode: widget.focusNode,
      hintText: 'Search product by name, SKU, or scan barcode…',
      backgroundColor: const WidgetStatePropertyAll(Color(0xFF0F172A)),
      elevation: const WidgetStatePropertyAll(0),
      shape: WidgetStatePropertyAll(
        RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(8),
          side: BorderSide(color: colors.outlineVariant),
        ),
      ),
      leading: const Icon(Icons.search),
      trailing: [
        if (query.isNotEmpty)
          IconButton(
            icon: const Icon(Icons.clear),
            onPressed: () {
              _queryController.clear();
              notifier.clear();
            },
          ),
      ],
      onChanged: notifier.set,
      onSubmitted: _addFromSearch,
    );
  }
}
