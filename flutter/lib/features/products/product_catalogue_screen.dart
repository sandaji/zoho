import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../auth/auth_controller.dart';
import '../../models/product.dart';
import '../../models/user.dart';
import '../../widgets/app_shell.dart';
import 'product_search.dart';

final catalogueProductsProvider = FutureProvider.family<List<Product>, String>((
  ref,
  branchId,
) async {
  final api = ref.watch(apiClientProvider);
  final products = <Product>[];
  var page = 1;
  while (true) {
    final response = await api.get<dynamic>(
      '/products',
      params: {
        'page': page,
        'limit': 200,
        if (branchId.isNotEmpty) 'branchId': branchId,
      },
    );
    final data = _asMap(response.data);
    final rows = data['products'];
    if (rows is! List) {
      throw const FormatException('Product response is missing products.');
    }
    products.addAll(
      rows.whereType<Map>().map(
        (row) => Product.fromJson(Map<String, dynamic>.from(row)),
      ),
    );
    final pagination = _asMap(data['pagination']);
    final totalPages = (pagination['totalPages'] as num?)?.toInt() ?? 1;
    if (page >= totalPages) return products;
    page++;
  }
});

Map<String, dynamic> _asMap(dynamic value) =>
    value is Map ? Map<String, dynamic>.from(value) : <String, dynamic>{};

List<Map<String, dynamic>> _asMapList(dynamic value) => value is List
    ? value
          .whereType<Map>()
          .map((row) => Map<String, dynamic>.from(row))
          .toList()
    : const [];

String _errorMessage(Object error) {
  if (error is DioException) {
    final data = error.response?.data;
    final message = data is Map ? data['message'] ?? data['error'] : null;
    if (message is String && message.isNotEmpty) return message;
  }
  return error.toString();
}

class ProductCatalogueScreen extends ConsumerStatefulWidget {
  const ProductCatalogueScreen({super.key});

  @override
  ConsumerState<ProductCatalogueScreen> createState() =>
      _ProductCatalogueScreenState();
}

class _ProductCatalogueScreenState
    extends ConsumerState<ProductCatalogueScreen> {
  final _searchController = TextEditingController();
  List<Map<String, dynamic>> _branches = [];
  List<Map<String, dynamic>> _vendors = [];
  List<Map<String, dynamic>> _categories = [];
  String _branchFilter = '';
  String _categoryFilter = 'all';
  String _statusFilter = 'all';
  String _sortBy = 'name';
  bool _sortDescending = false;
  int _page = 1;
  bool _loadingLookups = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadLookups());
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _loadLookups() async {
    final api = ref.read(apiClientProvider);
    final user = ref.read(authControllerProvider).user;
    setState(() => _loadingLookups = true);
    try {
      final categoriesResponse = await api.get<dynamic>('/products/categories');
      final categoriesData = _asMap(categoriesResponse.data);
      final categoryRows = _asMapList(categoriesData['categories']);
      var branches = const <Map<String, dynamic>>[];
      if (user?.isAdmin == true) {
        try {
          final response = await api.get<dynamic>('/admin/branches');
          branches = _asMapList(_asMap(response.data)['branches']);
        } catch (error) {
          _showMessage('Could not load branches: ${_errorMessage(error)}');
        }
      }
      var vendors = const <Map<String, dynamic>>[];
      if (user?.can('inventory.product.manage') == true) {
        try {
          final response = await api.get<dynamic>(
            '/purchasing/vendors',
            params: {'take': 200},
          );
          vendors = _extractRows(response.data, 'vendors');
        } catch (error) {
          _showMessage('Could not load vendors: ${_errorMessage(error)}');
        }
      }
      if (!mounted) return;
      setState(() {
        _categories = categoryRows;
        _branches = branches;
        _vendors = vendors;
        _loadingLookups = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() => _loadingLookups = false);
      _showMessage('Could not load catalogue options: ${_errorMessage(error)}');
    }
  }

  String get _effectiveBranchId {
    final user = ref.read(authControllerProvider).user;
    return user?.isAdmin == true ? _branchFilter : (user?.branchId ?? '');
  }

  void _showMessage(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _refresh() async {
    ref.invalidate(catalogueProductsProvider(_effectiveBranchId));
    ref.invalidate(allProductsProvider);
    await _loadLookups();
  }

  Future<void> _openProductForm([Product? product]) async {
    final user = ref.read(authControllerProvider).user;
    final changed = await showDialog<bool>(
      context: context,
      builder: (_) => _ProductFormDialog(
        product: product,
        user: user,
        defaultBranchId: _effectiveBranchId,
        branches: _branches,
        vendors: _vendors,
      ),
    );
    if (changed == true && mounted) await _refresh();
  }

  Future<void> _openCategoryManager() async {
    final changed = await showDialog<bool>(
      context: context,
      builder: (_) => _CategoryManagementDialog(categories: _categories),
    );
    if (changed == true && mounted) await _refresh();
  }

  Future<void> _openImport() async {
    final user = ref.read(authControllerProvider).user;
    final changed = await showDialog<bool>(
      context: context,
      builder: (_) => _ProductImportDialog(
        user: user,
        branches: _branches,
        vendors: _vendors,
      ),
    );
    if (changed == true && mounted) await _refresh();
  }

  Future<void> _export(List<Product> products) async {
    final rows = <List<String>>[
      [
        'SKU',
        'Name',
        'Category',
        'Quantity',
        'Cost Price',
        'Selling Price',
        'Status',
        'Reorder Level',
      ],
      for (final product in products)
        [
          product.sku,
          product.name,
          product.category ?? '',
          '${product.stockQty}',
          '${product.costPrice ?? 0}',
          '${product.price}',
          _productStatus(product),
          '${product.reorderLevel}',
        ],
    ];
    final csv = rows.map((row) => row.map(_csvCell).join(',')).join('\r\n');
    try {
      await FilePicker.saveFile(
        fileName: 'products.csv',
        bytes: Uint8List.fromList(utf8.encode(csv)),
      );
    } catch (error) {
      if (mounted) {
        _showMessage('Could not export products: ${_errorMessage(error)}');
      }
    }
  }

  String _branchLabel(User? user, String branchId) {
    if (user?.isAdmin != true) return user?.branchName ?? 'Unassigned';
    if (branchId.isEmpty) return 'All Branches';
    for (final branch in _branches) {
      if (branch['id'] == branchId) return '${branch['name'] ?? 'Branch'}';
    }
    return 'Branch';
  }

  String _csvCell(String value) => '"${value.replaceAll('"', '""')}"';

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(
      authControllerProvider.select((state) => state.user),
    );
    final branchId = user?.isAdmin == true
        ? _branchFilter
        : (user?.branchId ?? '');
    final productsAsync = ref.watch(catalogueProductsProvider(branchId));
    final canManage = user?.can('inventory.product.manage') ?? false;
    final canAdjustStock = user?.can('inventory.stock.adjust') ?? false;
    final colors = Theme.of(context).colorScheme;

    return AppShell(
      title: 'Product Catalogue',
      child: productsAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (error, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.cloud_off_outlined, size: 44),
                const SizedBox(height: 12),
                const Text('Could not load products'),
                const SizedBox(height: 6),
                Text(
                  _errorMessage(error),
                  textAlign: TextAlign.center,
                  style: TextStyle(color: colors.onSurfaceVariant),
                ),
                const SizedBox(height: 12),
                FilledButton.tonal(
                  onPressed: () =>
                      ref.invalidate(catalogueProductsProvider(branchId)),
                  child: const Text('Retry'),
                ),
              ],
            ),
          ),
        ),
        data: (products) {
          final filtered = products.where((product) {
            final query = _searchController.text.trim().toLowerCase();
            final matchesQuery =
                query.isEmpty ||
                product.name.toLowerCase().contains(query) ||
                product.sku.toLowerCase().contains(query) ||
                (product.category?.toLowerCase().contains(query) ?? false);
            final matchesCategory =
                _categoryFilter == 'all' || product.category == _categoryFilter;
            final matchesStatus =
                _statusFilter == 'all' ||
                _productStatus(product) == _statusFilter;
            return matchesQuery && matchesCategory && matchesStatus;
          }).toList();
          filtered.sort((left, right) {
            final comparison = switch (_sortBy) {
              'quantity' => left.stockQty.compareTo(right.stockQty),
              'price' => left.price.compareTo(right.price),
              _ => left.name.toLowerCase().compareTo(right.name.toLowerCase()),
            };
            return _sortDescending ? -comparison : comparison;
          });
          const pageSize = 10;
          final pageCount = (filtered.length / pageSize).ceil();
          final page = pageCount == 0 ? 1 : _page.clamp(1, pageCount).toInt();
          final start = (page - 1) * pageSize;
          final shown = filtered.skip(start).take(pageSize).toList();

          return Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 1500),
              child: ListView(
                padding: const EdgeInsets.all(20),
                children: [
                  _PageHeading(
                    canManage: canManage,
                    loading: _loadingLookups,
                    onRefresh: _refresh,
                    onExport: () => _export(filtered),
                    onImport: canManage ? _openImport : null,
                    onCategories: canManage ? _openCategoryManager : null,
                    onAdd: canManage ? () => _openProductForm() : null,
                  ),
                  const SizedBox(height: 18),
                  if (_branches.isNotEmpty || user?.isAdmin == true)
                    _FilterCard(
                      queryController: _searchController,
                      categories: _categories,
                      branches: _branches,
                      branchId: _branchFilter,
                      category: _categoryFilter,
                      status: _statusFilter,
                      showBranch: user?.isAdmin == true,
                      onBranchChanged: (value) => setState(() {
                        _branchFilter = value ?? '';
                        _page = 1;
                      }),
                      onCategoryChanged: (value) => setState(() {
                        _categoryFilter = value ?? 'all';
                        _page = 1;
                      }),
                      onStatusChanged: (value) => setState(() {
                        _statusFilter = value ?? 'all';
                        _page = 1;
                      }),
                      onQueryChanged: (_) => setState(() => _page = 1),
                    )
                  else
                    _FilterCard(
                      queryController: _searchController,
                      categories: _categories,
                      branches: const [],
                      branchId: '',
                      category: _categoryFilter,
                      status: _statusFilter,
                      showBranch: false,
                      onBranchChanged: (_) {},
                      onCategoryChanged: (value) => setState(() {
                        _categoryFilter = value ?? 'all';
                        _page = 1;
                      }),
                      onStatusChanged: (value) => setState(() {
                        _statusFilter = value ?? 'all';
                        _page = 1;
                      }),
                      onQueryChanged: (_) => setState(() => _page = 1),
                    ),
                  const SizedBox(height: 18),
                  _ProductsTableCard(
                    products: shown,
                    total: filtered.length,
                    page: page,
                    pageCount: pageCount,
                    isLoading: productsAsync.isRefreshing,
                    canManage: canManage,
                    canAdjustStock: canAdjustStock,
                    branchLabel: _branchLabel(user, branchId),
                    sortBy: _sortBy,
                    sortDescending: _sortDescending,
                    onPageChanged: (value) => setState(() => _page = value),
                    onSort: (field, descending) => setState(() {
                      _sortBy = field;
                      _sortDescending = descending;
                    }),
                    onEdit: _openProductForm,
                    onAdjust: (product) async {
                      final changed = await showDialog<bool>(
                        context: context,
                        builder: (_) =>
                            _StockAdjustmentDialog(product: product),
                      );
                      if (changed == true && mounted) await _refresh();
                    },
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

String _productStatus(Product product) {
  if (product.stockQty <= 0) return 'out_of_stock';
  if (product.stockQty <= product.reorderLevel) return 'low_stock';
  return 'in_stock';
}

class _PageHeading extends StatelessWidget {
  final bool canManage;
  final bool loading;
  final VoidCallback onRefresh;
  final VoidCallback onExport;
  final VoidCallback? onImport;
  final VoidCallback? onCategories;
  final VoidCallback? onAdd;

  const _PageHeading({
    required this.canManage,
    required this.loading,
    required this.onRefresh,
    required this.onExport,
    required this.onImport,
    required this.onCategories,
    required this.onAdd,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Wrap(
      alignment: WrapAlignment.spaceBetween,
      crossAxisAlignment: WrapCrossAlignment.center,
      runSpacing: 12,
      spacing: 16,
      children: [
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: colors.primary.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Icon(Icons.inventory_2_outlined, color: colors.primary),
            ),
            const SizedBox(width: 12),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Product Catalogue',
                  style: Theme.of(context).textTheme.headlineSmall
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
                Text(
                  'Manage your master product data, pricing, and inventory levels.',
                  style: Theme.of(context).textTheme.bodySmall
                      ?.copyWith(color: colors.onSurfaceVariant),
                ),
              ],
            ),
          ],
        ),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            OutlinedButton.icon(
              onPressed: loading ? null : onRefresh,
              icon: Icon(loading ? Icons.hourglass_top : Icons.refresh),
              label: const Text('Refresh'),
            ),
            OutlinedButton.icon(
              onPressed: onExport,
              icon: const Icon(Icons.download_outlined),
              label: const Text('Export'),
            ),
            if (canManage) ...[
              OutlinedButton.icon(
                onPressed: onImport,
                icon: const Icon(Icons.upload_outlined),
                label: const Text('Import'),
              ),
              OutlinedButton.icon(
                onPressed: onCategories,
                icon: const Icon(Icons.tune),
                label: const Text('Manage Categories'),
              ),
              FilledButton.icon(
                onPressed: onAdd,
                icon: const Icon(Icons.add),
                label: const Text('Add Product'),
              ),
            ],
          ],
        ),
      ],
    );
  }
}

class _FilterCard extends StatelessWidget {
  final TextEditingController queryController;
  final List<Map<String, dynamic>> categories;
  final List<Map<String, dynamic>> branches;
  final String branchId;
  final String category;
  final String status;
  final bool showBranch;
  final ValueChanged<String?> onBranchChanged;
  final ValueChanged<String?> onCategoryChanged;
  final ValueChanged<String?> onStatusChanged;
  final ValueChanged<String> onQueryChanged;

  const _FilterCard({
    required this.queryController,
    required this.categories,
    required this.branches,
    required this.branchId,
    required this.category,
    required this.status,
    required this.showBranch,
    required this.onBranchChanged,
    required this.onCategoryChanged,
    required this.onStatusChanged,
    required this.onQueryChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Wrap(
          spacing: 10,
          runSpacing: 10,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            if (showBranch)
              SizedBox(
                width: 220,
                child: DropdownButtonFormField<String>(
                  initialValue: branchId,
                  decoration: const InputDecoration(labelText: 'Branch'),
                  items: [
                    const DropdownMenuItem(
                      value: '',
                      child: Text('All Branches'),
                    ),
                    for (final branch in branches)
                      DropdownMenuItem(
                        value: '${branch['id']}',
                        child: Text(
                          '${branch['name'] ?? 'Branch'}',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                  onChanged: onBranchChanged,
                ),
              ),
            SizedBox(
              width: 320,
              child: TextField(
                controller: queryController,
                onChanged: onQueryChanged,
                decoration: const InputDecoration(
                  hintText: 'Search by name, SKU, or category...',
                  prefixIcon: Icon(Icons.search),
                ),
              ),
            ),
            SizedBox(
              width: 210,
              child: DropdownButtonFormField<String>(
                initialValue: category,
                decoration: const InputDecoration(labelText: 'Category'),
                items: [
                  const DropdownMenuItem(
                    value: 'all',
                    child: Text('All Categories'),
                  ),
                  for (final item in categories)
                    DropdownMenuItem(
                      value: '${item['name']}',
                      child: Text('${item['name']}'),
                    ),
                ],
                onChanged: onCategoryChanged,
              ),
            ),
            SizedBox(
              width: 180,
              child: DropdownButtonFormField<String>(
                initialValue: status,
                decoration: const InputDecoration(labelText: 'Status'),
                items: const [
                  DropdownMenuItem(value: 'all', child: Text('All Statuses')),
                  DropdownMenuItem(value: 'in_stock', child: Text('In Stock')),
                  DropdownMenuItem(
                    value: 'low_stock',
                    child: Text('Low Stock'),
                  ),
                  DropdownMenuItem(
                    value: 'out_of_stock',
                    child: Text('Out of Stock'),
                  ),
                ],
                onChanged: onStatusChanged,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ProductsTableCard extends StatelessWidget {
  final List<Product> products;
  final int total;
  final int page;
  final int pageCount;
  final bool isLoading;
  final bool canManage;
  final bool canAdjustStock;
  final String branchLabel;
  final String sortBy;
  final bool sortDescending;
  final ValueChanged<int> onPageChanged;
  final void Function(String field, bool descending) onSort;
  final ValueChanged<Product> onEdit;
  final ValueChanged<Product> onAdjust;

  const _ProductsTableCard({
    required this.products,
    required this.total,
    required this.page,
    required this.pageCount,
    required this.isLoading,
    required this.canManage,
    required this.canAdjustStock,
    required this.branchLabel,
    required this.sortBy,
    required this.sortDescending,
    required this.onPageChanged,
    required this.onSort,
    required this.onEdit,
    required this.onAdjust,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Card(
      clipBehavior: Clip.antiAlias,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Inventory Items',
                        style: Theme.of(context).textTheme.titleMedium
                            ?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      Text(
                        '$total items in inventory',
                        style: Theme.of(context).textTheme.bodySmall
                            ?.copyWith(color: colors.onSurfaceVariant),
                      ),
                    ],
                  ),
                ),
                if (isLoading)
                  const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
              ],
            ),
            const SizedBox(height: 14),
            if (products.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 44),
                child: Column(
                  children: [
                    Icon(
                      Icons.inventory_2_outlined,
                      size: 48,
                      color: colors.onSurfaceVariant.withValues(alpha: 0.6),
                    ),
                    const SizedBox(height: 10),
                    const Text('No items found matching your criteria'),
                  ],
                ),
              )
            else
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: DataTable(
                  sortColumnIndex: sortBy == 'quantity'
                      ? 2
                      : sortBy == 'price'
                      ? 3
                      : 0,
                  sortAscending: !sortDescending,
                  columns: [
                    DataColumn(
                      label: const Text('Item'),
                      onSort: (_, ascending) => onSort('name', !ascending),
                    ),
                    const DataColumn(label: Text('Category')),
                    DataColumn(
                      label: const Text('Stock Level'),
                      onSort: (_, ascending) => onSort('quantity', !ascending),
                    ),
                    DataColumn(
                      label: const Text('Price'),
                      onSort: (_, ascending) => onSort('price', !ascending),
                    ),
                    const DataColumn(label: Text('Status')),
                    const DataColumn(label: Text('Branch')),
                    if (canManage || canAdjustStock)
                      const DataColumn(label: Text('Actions')),
                  ],
                  rows: [
                    for (final product in products)
                      DataRow(
                        cells: [
                          DataCell(
                            SizedBox(
                              width: 190,
                              child: Row(
                                children: [
                                  const Icon(Icons.inventory_2_outlined),
                                  const SizedBox(width: 9),
                                  Expanded(
                                    child: Column(
                                      mainAxisAlignment:
                                          MainAxisAlignment.center,
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          product.name,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(
                                            fontWeight: FontWeight.w600,
                                          ),
                                        ),
                                        Text(
                                          product.sku,
                                          style: Theme.of(context)
                                              .textTheme
                                              .bodySmall
                                              ?.copyWith(
                                                color: colors.onSurfaceVariant,
                                              ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                          DataCell(Text(product.category ?? 'Uncategorized')),
                          DataCell(
                            SizedBox(
                              width: 160,
                              child: Column(
                                mainAxisAlignment: MainAxisAlignment.center,
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    '${product.stockQty} ${product.unit}  ·  Min: ${product.reorderLevel}',
                                    style: Theme.of(context)
                                        .textTheme
                                        .bodySmall,
                                  ),
                                  const SizedBox(height: 5),
                                  LinearProgressIndicator(
                                    value: product.reorderQuantity <= 0
                                        ? 0
                                        : (product.stockQty /
                                                  product.reorderQuantity)
                                              .clamp(0, 1)
                                              .toDouble(),
                                    color: product.stockQty <= 0
                                        ? colors.error
                                        : product.stockQty <=
                                              product.reorderLevel
                                        ? Colors.orange
                                        : Colors.green,
                                    minHeight: 5,
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                ],
                              ),
                            ),
                          ),
                          DataCell(
                            Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'KSh ${product.price.toStringAsFixed(2)}',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                Text(
                                  'Cost: KSh ${(product.costPrice ?? 0).toStringAsFixed(2)}',
                                  style: Theme.of(context).textTheme.bodySmall
                                      ?.copyWith(
                                        color: colors.onSurfaceVariant,
                                      ),
                                ),
                              ],
                            ),
                          ),
                          DataCell(
                            _StatusBadge(status: _productStatus(product)),
                          ),
                          DataCell(Text(branchLabel)),
                          if (canManage || canAdjustStock)
                            DataCell(
                              Row(
                                children: [
                                  if (canManage)
                                    IconButton(
                                      tooltip: 'Edit product',
                                      onPressed: () => onEdit(product),
                                      icon: const Icon(Icons.edit_outlined),
                                    ),
                                  if (canAdjustStock)
                                    IconButton(
                                      tooltip: 'Adjust stock',
                                      onPressed: () => onAdjust(product),
                                      icon: const Icon(Icons.tune),
                                    ),
                                ],
                              ),
                            ),
                        ],
                      ),
                  ],
                ),
              ),
            if (total > 0) ...[
              const Divider(height: 24),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'Showing ${(page - 1) * 10 + 1} to ${((page - 1) * 10 + products.length).clamp(0, total)} of $total items',
                      style: Theme.of(context).textTheme.bodySmall
                          ?.copyWith(color: colors.onSurfaceVariant),
                    ),
                  ),
                  OutlinedButton(
                    onPressed: page <= 1 || isLoading
                        ? null
                        : () => onPageChanged(page - 1),
                    child: const Text('Previous'),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    child: Text(
                      'Page $page of ${pageCount == 0 ? 1 : pageCount}',
                    ),
                  ),
                  OutlinedButton(
                    onPressed: page >= pageCount || isLoading
                        ? null
                        : () => onPageChanged(page + 1),
                    child: const Text('Next'),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _StatusBadge extends StatelessWidget {
  final String status;
  const _StatusBadge({required this.status});

  @override
  Widget build(BuildContext context) {
    final color = status == 'in_stock'
        ? Colors.green
        : status == 'low_stock'
        ? Colors.orange
        : Theme.of(context).colorScheme.error;
    final label = status == 'in_stock'
        ? 'In Stock'
        : status == 'low_stock'
        ? 'Low Stock'
        : 'Out of Stock';
    return DecoratedBox(
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        child: Text(
          label,
          style: TextStyle(
            color: color,
            fontSize: 12,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
    );
  }
}

class _ProductFormDialog extends ConsumerStatefulWidget {
  final Product? product;
  final User? user;
  final String defaultBranchId;
  final List<Map<String, dynamic>> branches;
  final List<Map<String, dynamic>> vendors;

  const _ProductFormDialog({
    required this.product,
    required this.user,
    required this.defaultBranchId,
    required this.branches,
    required this.vendors,
  });

  @override
  ConsumerState<_ProductFormDialog> createState() => _ProductFormDialogState();
}

class _ProductFormDialogState extends ConsumerState<_ProductFormDialog> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _sku;
  late final TextEditingController _name;
  late final TextEditingController _category;
  late final TextEditingController _cost;
  late final TextEditingController _price;
  late final TextEditingController _quantity;
  late final TextEditingController _reorderLevel;
  late final TextEditingController _reorderQuantity;
  late String _branchId;
  String _vendorId = '';
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final product = widget.product;
    _sku = TextEditingController(text: product?.sku ?? '');
    _name = TextEditingController(text: product?.name ?? '');
    _category = TextEditingController(text: product?.category ?? '');
    _cost = TextEditingController(text: product?.costPrice?.toString() ?? '');
    _price = TextEditingController(text: product?.price.toString() ?? '');
    _quantity = TextEditingController(
      text: product?.stockQty.toString() ?? '0',
    );
    _reorderLevel = TextEditingController(
      text: product?.reorderLevel.toString() ?? '10',
    );
    _reorderQuantity = TextEditingController(
      text: product?.reorderQuantity.toString() ?? '20',
    );
    _branchId = widget.user?.branchId ?? widget.defaultBranchId;
  }

  @override
  void dispose() {
    _sku.dispose();
    _name.dispose();
    _category.dispose();
    _cost.dispose();
    _price.dispose();
    _quantity.dispose();
    _reorderLevel.dispose();
    _reorderQuantity.dispose();
    super.dispose();
  }

  String? _required(String? value) =>
      value == null || value.trim().isEmpty ? 'Required' : null;

  String? _validNumber(String? value) {
    final number = int.tryParse(value ?? '');
    return number == null || number < 0 ? 'Enter a valid amount' : null;
  }

  String? _validPositiveNumber(String? value) {
    final number = double.tryParse(value ?? '');
    return number == null || number <= 0 ? 'Enter an amount above zero' : null;
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    if (_branchId.isEmpty || (widget.product == null && _vendorId.isEmpty)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Select a branch and vendor to continue.'),
        ),
      );
      return;
    }
    setState(() => _saving = true);
    final payload = <String, dynamic>{
      'name': _name.text.trim(),
      'category': _category.text.trim().isEmpty ? null : _category.text.trim(),
      'cost_price': double.parse(_cost.text),
      'unit_price': double.parse(_price.text),
      'quantity': int.tryParse(_quantity.text) ?? 0,
      'reorder_level': int.tryParse(_reorderLevel.text) ?? 10,
      'reorder_quantity': int.tryParse(_reorderQuantity.text) ?? 20,
      'branchId': _branchId,
      if (widget.product == null) ...{
        'sku': _sku.text.trim(),
        'vendorId': _vendorId,
        'unit_of_measurement': 'pcs',
        'product_type': 'physical',
      },
    };
    try {
      final api = ref.read(apiClientProvider);
      if (widget.product == null) {
        await api.post<dynamic>('/products', data: payload);
      } else {
        await api.patch<dynamic>(
          '/products/${widget.product!.id}',
          data: payload,
        );
      }
      if (mounted) Navigator.of(context).pop(true);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Could not save product: ${_errorMessage(error)}'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isEditing = widget.product != null;
    return AlertDialog(
      title: Text(isEditing ? 'Edit Product' : 'Add New Product'),
      content: SizedBox(
        width: 560,
        child: SingleChildScrollView(
          child: Form(
            key: _formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextFormField(
                  controller: _sku,
                  enabled: !isEditing,
                  decoration: const InputDecoration(labelText: 'SKU *'),
                  validator: _required,
                ),
                const SizedBox(height: 10),
                TextFormField(
                  controller: _name,
                  decoration: const InputDecoration(
                    labelText: 'Product Name *',
                  ),
                  validator: _required,
                ),
                const SizedBox(height: 10),
                TextFormField(
                  controller: _category,
                  decoration: const InputDecoration(labelText: 'Category'),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: TextFormField(
                        controller: _cost,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'Cost Price *',
                        ),
                        validator: _validPositiveNumber,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextFormField(
                        controller: _price,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'Selling Price *',
                        ),
                        validator: _validPositiveNumber,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: TextFormField(
                        controller: _quantity,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'Quantity',
                        ),
                        validator: _validNumber,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextFormField(
                        controller: _reorderLevel,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'Reorder Level',
                        ),
                        validator: _validNumber,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextFormField(
                        controller: _reorderQuantity,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'Reorder Quantity',
                        ),
                        validator: _validNumber,
                      ),
                    ),
                  ],
                ),
                if (widget.user?.isAdmin == true) ...[
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    initialValue:
                        widget.branches.any(
                          (branch) => branch['id'] == _branchId,
                        )
                        ? _branchId
                        : null,
                    decoration: const InputDecoration(labelText: 'Branch *'),
                    items: [
                      for (final branch in widget.branches)
                        DropdownMenuItem(
                          value: '${branch['id']}',
                          child: Text('${branch['name'] ?? 'Branch'}'),
                        ),
                    ],
                    onChanged: (value) =>
                        setState(() => _branchId = value ?? ''),
                  ),
                ],
                if (!isEditing) ...[
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    initialValue: _vendorId.isEmpty ? null : _vendorId,
                    decoration: const InputDecoration(labelText: 'Vendor *'),
                    items: [
                      for (final vendor in widget.vendors)
                        DropdownMenuItem(
                          value: '${vendor['id']}',
                          child: Text(
                            '${vendor['name'] ?? vendor['companyName'] ?? 'Vendor'}',
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                    ],
                    onChanged: (value) =>
                        setState(() => _vendorId = value ?? ''),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving ? null : _submit,
          child: _saving
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : Text(isEditing ? 'Save Changes' : 'Create Product'),
        ),
      ],
    );
  }
}

class _StockAdjustmentDialog extends ConsumerStatefulWidget {
  final Product product;
  const _StockAdjustmentDialog({required this.product});

  @override
  ConsumerState<_StockAdjustmentDialog> createState() =>
      _StockAdjustmentDialogState();
}

class _StockAdjustmentDialogState
    extends ConsumerState<_StockAdjustmentDialog> {
  final _quantity = TextEditingController();
  final _reference = TextEditingController();
  final _notes = TextEditingController();
  List<Map<String, dynamic>> _warehouses = [];
  String _warehouseId = '';
  String _type = 'increase';
  String _reason = 'receipt';
  bool _loading = true;
  bool _saving = false;
  static const _reasons = {
    'receipt': 'Receipt / Goods In',
    'damage': 'Damage',
    'theft': 'Theft / Loss',
    'count_variance': 'Count Variance',
    'expiry': 'Expiry',
    'return': 'Customer Return',
    'promotion': 'Promotion / Sample',
    'other': 'Other',
  };

  @override
  void initState() {
    super.initState();
    _loadWarehouses();
  }

  @override
  void dispose() {
    _quantity.dispose();
    _reference.dispose();
    _notes.dispose();
    super.dispose();
  }

  Future<void> _loadWarehouses() async {
    try {
      final response = await ref
          .read(apiClientProvider)
          .get<dynamic>('/warehouses', params: {'limit': 200});
      final rows = _extractRows(response.data, 'warehouses');
      if (!mounted) return;
      setState(() {
        _warehouses = rows;
        _loading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() => _loading = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Could not load warehouses: ${_errorMessage(error)}'),
        ),
      );
    }
  }

  Future<void> _submit() async {
    final quantity = int.tryParse(_quantity.text);
    if (_warehouseId.isEmpty || quantity == null || quantity <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Choose a warehouse and enter a positive quantity.'),
        ),
      );
      return;
    }
    if (_type == 'decrease' && quantity > widget.product.stockQty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Quantity cannot exceed current stock.')),
      );
      return;
    }
    setState(() => _saving = true);
    try {
      await ref
          .read(apiClientProvider)
          .post<dynamic>(
            '/inventory/adjust',
            data: {
              'productId': widget.product.id,
              'warehouseId': _warehouseId,
              'adjustmentType': _type,
              'quantity': quantity,
              'reason': _reason,
              if (_reference.text.trim().isNotEmpty)
                'reference': _reference.text.trim(),
              if (_notes.text.trim().isNotEmpty) 'notes': _notes.text.trim(),
              if (_type == 'increase' && widget.product.costPrice != null)
                'unitCost': widget.product.costPrice,
            },
          );
      if (mounted) Navigator.pop(context, true);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Stock adjustment failed: ${_errorMessage(error)}'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Adjust Stock'),
      content: SizedBox(
        width: 480,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  '${widget.product.name} · Current stock: ${widget.product.stockQty}',
                ),
              ),
              const SizedBox(height: 12),
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'increase', label: Text('Increase')),
                  ButtonSegment(value: 'decrease', label: Text('Decrease')),
                ],
                selected: {_type},
                onSelectionChanged: (value) =>
                    setState(() => _type = value.first),
              ),
              const SizedBox(height: 12),
              if (_loading)
                const LinearProgressIndicator()
              else
                DropdownButtonFormField<String>(
                  initialValue: _warehouseId.isEmpty ? null : _warehouseId,
                  decoration: const InputDecoration(labelText: 'Warehouse *'),
                  items: [
                    for (final warehouse in _warehouses)
                      DropdownMenuItem(
                        value: '${warehouse['id']}',
                        child: Text('${warehouse['name'] ?? 'Warehouse'}'),
                      ),
                  ],
                  onChanged: (value) =>
                      setState(() => _warehouseId = value ?? ''),
                ),
              const SizedBox(height: 10),
              TextField(
                controller: _quantity,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Quantity *'),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: _reason,
                decoration: const InputDecoration(labelText: 'Reason *'),
                items: [
                  for (final entry in _reasons.entries)
                    DropdownMenuItem(
                      value: entry.key,
                      child: Text(entry.value),
                    ),
                ],
                onChanged: (value) =>
                    setState(() => _reason = value ?? 'other'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _reference,
                decoration: const InputDecoration(
                  labelText: 'Reference Number (Optional)',
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _notes,
                maxLines: 2,
                decoration: const InputDecoration(
                  labelText: 'Notes (Optional)',
                ),
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving || _loading ? null : _submit,
          child: _saving
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : Text(_type == 'increase' ? 'Increase Stock' : 'Decrease Stock'),
        ),
      ],
    );
  }
}

class _CategoryManagementDialog extends ConsumerStatefulWidget {
  final List<Map<String, dynamic>> categories;
  const _CategoryManagementDialog({required this.categories});

  @override
  ConsumerState<_CategoryManagementDialog> createState() =>
      _CategoryManagementDialogState();
}

class _CategoryManagementDialogState
    extends ConsumerState<_CategoryManagementDialog> {
  late List<Map<String, dynamic>> _categories;
  final _name = TextEditingController();
  final _subcategoryName = TextEditingController();
  String _selectedCategoryId = '';
  bool _saving = false;
  bool _changed = false;

  @override
  void initState() {
    super.initState();
    _categories = [...widget.categories];
  }

  @override
  void dispose() {
    _name.dispose();
    _subcategoryName.dispose();
    super.dispose();
  }

  Future<void> _create() async {
    final name = _name.text.trim();
    if (name.isEmpty) return;
    setState(() => _saving = true);
    try {
      final response = await ref
          .read(apiClientProvider)
          .post<dynamic>('/products/categories', data: {'name': name});
      final category = _asMap(response.data);
      setState(() {
        _categories.add(category.isEmpty ? {'name': name} : category);
        _name.clear();
        _changed = true;
      });
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Could not create category: ${_errorMessage(error)}'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _delete(Map<String, dynamic> category) async {
    final id = category['id'];
    if (id is! String) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Delete category?'),
        content: Text('Delete "${category['name']}" and its subcategories?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await ref
          .read(apiClientProvider)
          .delete<dynamic>('/products/categories/$id');
      setState(() {
        _categories.removeWhere((item) => item['id'] == id);
        _changed = true;
      });
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Could not delete category: ${_errorMessage(error)}'),
          ),
        );
      }
    }
  }

  Future<void> _createSubcategory() async {
    final name = _subcategoryName.text.trim();
    if (name.isEmpty || _selectedCategoryId.isEmpty) return;
    setState(() => _saving = true);
    try {
      final response = await ref
          .read(apiClientProvider)
          .post<dynamic>(
            '/products/categories/$_selectedCategoryId/subcategories',
            data: {'name': name},
          );
      final subcategory = _asMap(response.data);
      setState(() {
        final index = _categories.indexWhere(
          (category) => category['id'] == _selectedCategoryId,
        );
        if (index >= 0) {
          final current = _asMapList(_categories[index]['subcategories']);
          current.add(
            subcategory.isEmpty
                ? {'name': name, 'categoryId': _selectedCategoryId}
                : subcategory,
          );
          _categories[index]['subcategories'] = current;
        }
        _subcategoryName.clear();
        _changed = true;
      });
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              'Could not create subcategory: ${_errorMessage(error)}',
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _deleteSubcategory(
    String categoryId,
    Map<String, dynamic> subcategory,
  ) async {
    final id = subcategory['id'];
    if (id is! String) return;
    try {
      await ref
          .read(apiClientProvider)
          .delete<dynamic>(
            '/products/categories/$categoryId/subcategories/$id',
          );
      setState(() {
        final index = _categories.indexWhere(
          (category) => category['id'] == categoryId,
        );
        if (index >= 0) {
          final current = _asMapList(_categories[index]['subcategories']);
          current.removeWhere((item) => item['id'] == id);
          _categories[index]['subcategories'] = current;
        }
        _changed = true;
      });
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              'Could not delete subcategory: ${_errorMessage(error)}',
            ),
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Category Management'),
      content: SizedBox(
        width: 500,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _name,
                    decoration: const InputDecoration(
                      labelText: 'Create New Category',
                    ),
                    onSubmitted: (_) => _create(),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton.filled(
                  onPressed: _saving ? null : _create,
                  icon: const Icon(Icons.add),
                ),
              ],
            ),
            const SizedBox(height: 10),
            if (_categories.isNotEmpty) ...[
              DropdownButtonFormField<String>(
                initialValue: _selectedCategoryId.isEmpty
                    ? null
                    : _selectedCategoryId,
                decoration: const InputDecoration(labelText: 'Parent Category'),
                items: [
                  for (final category in _categories)
                    if (category['id'] is String)
                      DropdownMenuItem(
                        value: category['id'] as String,
                        child: Text('${category['name'] ?? 'Category'}'),
                      ),
                ],
                onChanged: (value) =>
                    setState(() => _selectedCategoryId = value ?? ''),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _subcategoryName,
                      decoration: const InputDecoration(
                        labelText: 'Create Subcategory',
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton.filled(
                    onPressed: _saving ? null : _createSubcategory,
                    icon: const Icon(Icons.add),
                  ),
                ],
              ),
              const Divider(height: 20),
            ],
            Flexible(
              child: _categories.isEmpty
                  ? const Center(child: Text('No categories found'))
                  : ListView(
                      shrinkWrap: true,
                      children: [
                        for (final category in _categories)
                          ListTile(
                            leading: const Icon(Icons.folder_outlined),
                            title: Text('${category['name'] ?? 'Category'}'),
                            trailing: IconButton(
                              tooltip: 'Delete category',
                              onPressed: () => _delete(category),
                              icon: const Icon(Icons.delete_outline),
                            ),
                          ),
                        for (final category in _categories)
                          for (final subcategory in _asMapList(
                            category['subcategories'],
                          ))
                            Padding(
                              padding: const EdgeInsets.only(left: 30),
                              child: ListTile(
                                dense: true,
                                leading: const Icon(
                                  Icons.subdirectory_arrow_right,
                                ),
                                title: Text(
                                  '${subcategory['name'] ?? 'Subcategory'}',
                                ),
                                trailing: IconButton(
                                  tooltip: 'Delete subcategory',
                                  onPressed: () => _deleteSubcategory(
                                    '${category['id']}',
                                    subcategory,
                                  ),
                                  icon: const Icon(Icons.delete_outline),
                                ),
                              ),
                            ),
                      ],
                    ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context, _changed),
          child: const Text('Close'),
        ),
      ],
    );
  }
}

class _ProductImportDialog extends ConsumerStatefulWidget {
  final User? user;
  final List<Map<String, dynamic>> branches;
  final List<Map<String, dynamic>> vendors;
  const _ProductImportDialog({
    required this.user,
    required this.branches,
    required this.vendors,
  });

  @override
  ConsumerState<_ProductImportDialog> createState() =>
      _ProductImportDialogState();
}

class _ProductImportDialogState extends ConsumerState<_ProductImportDialog> {
  List<Map<String, dynamic>> _rows = [];
  String _fileName = '';
  String _branchId = '';
  String _vendorId = '';
  bool _busy = false;

  Future<void> _selectFile() async {
    final result = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: const ['csv'],
    );
    if (result.isEmpty) return;
    final file = result.single;
    try {
      final records = _parseCsv(utf8.decode(await file.readAsBytes()));
      if (records.length < 2) {
        _message('No product rows found in that CSV.');
        return;
      }
      final headers = records.first.map(_normalizeHeader).toList();
      const known = {
        'sku': 'sku',
        'name': 'name',
        'category': 'category',
        'quantity': 'quantity',
        'costprice': 'cost_price',
        'sellingprice': 'unit_price',
        'status': 'status',
        'reorderlevel': 'reorder_level',
      };
      final rows = <Map<String, dynamic>>[];
      for (final record in records.skip(1)) {
        final row = <String, dynamic>{};
        for (
          var index = 0;
          index < headers.length && index < record.length;
          index++
        ) {
          final field = known[headers[index]];
          if (field != null) row[field] = record[index].trim();
        }
        final cost = double.tryParse('${row['cost_price'] ?? ''}');
        final price = double.tryParse('${row['unit_price'] ?? ''}');
        if ('${row['sku'] ?? ''}'.isEmpty ||
            '${row['name'] ?? ''}'.isEmpty ||
            cost == null ||
            price == null ||
            cost < 0 ||
            price < 0) {
          row['_error'] = 'Missing SKU/name or invalid price';
        } else {
          row['cost_price'] = cost;
          row['unit_price'] = price;
          row['quantity'] = int.tryParse('${row['quantity'] ?? ''}') ?? 0;
          row['reorder_level'] =
              int.tryParse('${row['reorder_level'] ?? ''}') ?? 10;
        }
        rows.add(row);
      }
      setState(() {
        _rows = rows;
        _fileName = file.name;
      });
    } catch (error) {
      _message('Could not read CSV: $error');
    }
  }

  String _normalizeHeader(String value) =>
      value.toLowerCase().replaceAll(RegExp('[^a-z0-9]'), '');

  List<List<String>> _parseCsv(String source) {
    final records = <List<String>>[];
    var row = <String>[];
    final field = StringBuffer();
    var quoted = false;
    for (var index = 0; index < source.length; index++) {
      final character = source[index];
      if (character == '"') {
        if (quoted && index + 1 < source.length && source[index + 1] == '"') {
          field.write('"');
          index++;
        } else {
          quoted = !quoted;
        }
      } else if (character == ',' && !quoted) {
        row.add(field.toString());
        field.clear();
      } else if ((character == '\n' || character == '\r') && !quoted) {
        if (character == '\r' &&
            index + 1 < source.length &&
            source[index + 1] == '\n') {
          index++;
        }
        row.add(field.toString());
        field.clear();
        if (row.any((value) => value.isNotEmpty)) records.add(row);
        row = [];
      } else {
        field.write(character);
      }
    }
    row.add(field.toString());
    if (row.any((value) => value.isNotEmpty)) records.add(row);
    return records;
  }

  Future<void> _submit() async {
    final validRows = _rows.where((row) => !row.containsKey('_error')).toList();
    if (_branchId.isEmpty || _vendorId.isEmpty || validRows.isEmpty) {
      _message('Select a branch, vendor, and at least one valid product row.');
      return;
    }
    setState(() => _busy = true);
    try {
      final result = await ref
          .read(apiClientProvider)
          .post<dynamic>(
            '/products/bulk-import',
            data: {
              'branchId': _branchId,
              'vendorId': _vendorId,
              'products': validRows.map((row) {
                final product = Map<String, dynamic>.from(row)
                  ..remove('_error');
                product['status'] = product['status'] ?? 'active';
                return product;
              }).toList(),
            },
          );
      final data = _asMap(result.data);
      final created = data['created'] ?? 0;
      final failed = data['failed'] ?? 0;
      _message('Imported $created products; $failed failed.');
      if (mounted && (created as num) > 0) Navigator.pop(context, true);
    } catch (error) {
      _message('Import failed: ${_errorMessage(error)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _message(String value) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(value)));
  }

  @override
  void initState() {
    super.initState();
    _branchId = widget.user?.branchId ?? '';
  }

  @override
  Widget build(BuildContext context) {
    final invalid = _rows.where((row) => row.containsKey('_error')).length;
    return AlertDialog(
      title: const Text('Import Products'),
      content: SizedBox(
        width: 600,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                'Choose a CSV with columns SKU, Name, Category, Quantity, Cost Price, Selling Price, Status, and Reorder Level.',
              ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: _busy ? null : _selectFile,
                icon: const Icon(Icons.upload_file),
                label: Text(_fileName.isEmpty ? 'Choose CSV file' : _fileName),
              ),
              if (_rows.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text('${_rows.length} rows · $invalid invalid'),
              ],
              if (widget.user?.isAdmin == true) ...[
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue:
                      widget.branches.any((branch) => branch['id'] == _branchId)
                      ? _branchId
                      : null,
                  decoration: const InputDecoration(labelText: 'Branch *'),
                  items: [
                    for (final branch in widget.branches)
                      DropdownMenuItem(
                        value: '${branch['id']}',
                        child: Text('${branch['name'] ?? 'Branch'}'),
                      ),
                  ],
                  onChanged: (value) => setState(() => _branchId = value ?? ''),
                ),
              ],
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: _vendorId.isEmpty ? null : _vendorId,
                decoration: const InputDecoration(labelText: 'Vendor *'),
                items: [
                  for (final vendor in widget.vendors)
                    DropdownMenuItem(
                      value: '${vendor['id']}',
                      child: Text(
                        '${vendor['name'] ?? vendor['companyName'] ?? 'Vendor'}',
                      ),
                    ),
                ],
                onChanged: (value) => setState(() => _vendorId = value ?? ''),
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _busy ? null : () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _busy ? null : _submit,
          child: _busy
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('Import Products'),
        ),
      ],
    );
  }
}

List<Map<String, dynamic>> _extractRows(dynamic value, String key) {
  final map = _asMap(value);
  final nested = map[key] ?? map['data'];
  if (nested is List) return _asMapList(nested);
  if (nested is Map && nested[key] is List) {
    return _asMapList(nested[key]);
  }
  return _asMapList(value);
}
