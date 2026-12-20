import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';

enum StockStatus { inStock, lowStock, outOfStock }

class InventoryRow {
  final String id;
  final String sku;
  final String name;
  final String category;
  final double currentStock;
  final double minStock;
  final double inTransit;
  final double maxStock;
  final String unit;
  final double costPrice;
  final double sellingPrice;
  final String? branchId;
  final String branchLabel;
  final StockStatus status;
  final bool isActive;

  const InventoryRow({
    required this.id,
    required this.sku,
    required this.name,
    required this.category,
    required this.currentStock,
    required this.minStock,
    required this.inTransit,
    required this.maxStock,
    required this.unit,
    required this.costPrice,
    required this.sellingPrice,
    this.branchId,
    required this.branchLabel,
    required this.status,
    this.isActive = true,
  });

  factory InventoryRow.fromProductJson(Map<String, dynamic> json) {
    final branchInvRaw = json['branchInventory'];
    final branchInv = branchInvRaw is List
        ? branchInvRaw.whereType<Map<String, dynamic>>().toList()
        : const <Map<String, dynamic>>[];

    double qty = 0;
    double reorder = 0;
    double reserved = 0;
    String? firstBranchId;
    final branchNames = <String>{};

    for (final b in branchInv) {
      qty += (b['quantity'] as num?)?.toDouble() ?? 0;
      reorder += (b['reorder_level'] as num?)?.toDouble() ?? 0;
      reserved += (b['reserved'] as num?)?.toDouble() ?? 0;
      firstBranchId ??= b['branchId']?.toString();
      final br = b['branch'];
      if (br is Map && br['name'] != null) {
        branchNames.add(br['name'].toString());
      }
    }

    final status = qty <= 0
        ? StockStatus.outOfStock
        : qty <= reorder
            ? StockStatus.lowStock
            : StockStatus.inStock;

    final maxBase = reorder > 0 ? reorder * 10 : (qty > 0 ? qty * 1.5 : 10.0);

    return InventoryRow(
      id: json['id']?.toString() ?? '',
      sku: json['sku']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      category: (json['category']?.toString().trim().isNotEmpty ?? false)
          ? json['category'].toString()
          : 'Uncategorized',
      currentStock: qty,
      minStock: reorder,
      inTransit: reserved,
      maxStock: maxBase,
      unit: json['unit_of_measurement']?.toString() ?? 'pcs',
      costPrice: (json['cost_price'] as num?)?.toDouble() ?? 0,
      sellingPrice: (json['unit_price'] as num?)?.toDouble() ?? 0,
      branchId: firstBranchId,
      branchLabel: branchNames.length == 1
          ? branchNames.first
          : branchNames.isEmpty
              ? 'All Branches'
              : '${branchNames.length} Branches',
      status: status,
      isActive: json['isActive'] as bool? ?? true,
    );
  }
}

class InventorySummary {
  final int totalItems;
  final int lowStockCount;
  final double reservedTotal;
  final double totalValue;
  final List<String> categories;

  const InventorySummary({
    required this.totalItems,
    required this.lowStockCount,
    required this.reservedTotal,
    required this.totalValue,
    required this.categories,
  });

  factory InventorySummary.fromRows(List<InventoryRow> rows) {
    final cats = rows.map((r) => r.category).toSet().toList()..sort();
    double value = 0;
    double reserved = 0;
    int low = 0;
    for (final r in rows) {
      value += r.currentStock * r.costPrice;
      reserved += r.inTransit;
      if (r.status != StockStatus.inStock) low++;
    }
    return InventorySummary(
      totalItems: rows.length,
      lowStockCount: low,
      reservedTotal: reserved,
      totalValue: value,
      categories: cats,
    );
  }
}

final inventoryItemsProvider =
    FutureProvider.autoDispose<List<InventoryRow>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final items = <InventoryRow>[];
  var page = 1;

  while (true) {
    final res = await api.get<dynamic>(
      '/products',
      params: {'page': page, 'limit': 200},
    );
    final data = res.data;
    if (data is! Map<String, dynamic>) break;

    final rawProducts = data['products'];
    if (rawProducts is List) {
      items.addAll(
        rawProducts
            .whereType<Map<String, dynamic>>()
            .map(InventoryRow.fromProductJson),
      );
    }

    final pagination = data['pagination'];
    final totalPages = pagination is Map
        ? ((pagination['totalPages'] as num?)?.toInt() ?? 1)
        : 1;
    if (page >= totalPages) break;
    page++;
  }

  return items;
});

class WarehouseOption {
  final String id;
  final String name;
  final String code;

  const WarehouseOption({
    required this.id,
    required this.name,
    this.code = '',
  });

  factory WarehouseOption.fromJson(Map<String, dynamic> json) =>
      WarehouseOption(
        id: json['id']?.toString() ?? '',
        name: json['name']?.toString() ?? 'Warehouse',
        code: json['code']?.toString() ?? '',
      );
}

final warehousesProvider =
    FutureProvider.autoDispose<List<WarehouseOption>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/warehouses');
  final data = res.data;
  final list = data is List
      ? data
      : (data is Map && data['warehouses'] is List
          ? data['warehouses'] as List
          : const []);
  return list
      .whereType<Map<String, dynamic>>()
      .map(WarehouseOption.fromJson)
      .toList();
});
