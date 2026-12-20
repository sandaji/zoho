import 'package:drift/drift.dart';

import '../core/local_db.dart';

class Product {
  final String id; // UUID
  final String name;
  final String sku;
  final double price;
  final int stockQty;
  final String? category;
  final String? imageUrl;
  final String? barcode;
  final String? description;
  final double? costPrice;
  final String unit;
  final int reorderLevel;
  final int reorderQuantity;
  final String status;
  final double taxRate;

  const Product({
    required this.id,
    required this.name,
    required this.sku,
    required this.price,
    required this.stockQty,
    this.category,
    this.imageUrl,
    this.barcode,
    this.description,
    this.costPrice,
    this.unit = 'pcs',
    this.reorderLevel = 10,
    this.reorderQuantity = 20,
    this.status = 'active',
    this.taxRate = 0.16,
  });

  /// Parses an ERP product. The ERP may send decimals as numbers or strings,
  /// and stock lives in `branchInventory` (one row per branch).
  factory Product.fromJson(Map<String, dynamic> json) => Product(
        id: json['id'] as String,
        name: json['name'] as String,
        sku: json['sku'] as String,
        price: _toDouble(json['unit_price'] ?? json['price']),
        stockQty: _stock(json),
        category: json['category'] as String?,
        imageUrl: (json['image_url'] ?? json['imageUrl']) as String?,
        barcode: json['barcode'] as String?,
        description: json['description'] as String?,
        costPrice: json['cost_price'] == null
            ? null
            : _toDouble(json['cost_price']),
        unit: json['unit_of_measurement'] as String? ?? 'pcs',
        reorderLevel: _reorderLevel(json),
        reorderQuantity: _reorderQuantity(json),
        status: json['status'] as String? ?? 'active',
        taxRate: json['tax_rate'] == null
            ? 0.16
            : _toDouble(json['tax_rate']),
      );

  static double _toDouble(dynamic v) {
    if (v is num) return v.toDouble();
    return double.tryParse('$v') ?? 0;
  }

  static int _stock(Map<String, dynamic> json) {
    final branchInv = json['branchInventory'] as List?;
    if (branchInv != null && branchInv.isNotEmpty) {
      return branchInv.fold<int>(0, (sum, row) {
        final m = row as Map<String, dynamic>;
        final n = (m['available'] ?? m['quantity']) as num? ?? 0;
        return sum + n.toInt();
      });
    }
    final available = json['available'] ?? json['stock_qty'];
    return available is num ? available.toInt() : 0;
  }

  static int _reorderLevel(Map<String, dynamic> json) {
    final branchInv = json['branchInventory'] as List?;
    if (branchInv != null && branchInv.isNotEmpty) {
      return branchInv.fold<int>(0, (sum, row) {
        final value = (row as Map<String, dynamic>)['reorder_level'];
        return sum + (value is num ? value.toInt() : 10);
      });
    }
    final value = json['reorder_level'];
    return value is num ? value.toInt() : 10;
  }

  static int _reorderQuantity(Map<String, dynamic> json) {
    final branchInv = json['branchInventory'] as List?;
    if (branchInv != null && branchInv.isNotEmpty) {
      return branchInv.fold<int>(0, (sum, row) {
        final value = (row as Map<String, dynamic>)['reorder_quantity'];
        return sum + (value is num ? value.toInt() : 20);
      });
    }
    final value = json['reorder_quantity'];
    return value is num ? value.toInt() : 20;
  }

  /// Constructs a Product from a Drift-generated CachedProduct row.
  static Product fromCache(CachedProduct row) => Product(
        id: row.id, // the real server UUID
        name: row.name,
        sku: row.sku,
        price: row.price,
        stockQty: row.stockQty,
        category: row.category,
        imageUrl: row.imageUrl,
        barcode: row.barcode,
      );

  /// Converts this product to a Drift companion for upsert.
  /// The cache is keyed by the server UUID so IDs round-trip unchanged.
  static CachedProductsCompanion toCacheCompanion(Product p) =>
      CachedProductsCompanion.insert(
        id: p.id,
        name: p.name,
        sku: p.sku,
        price: p.price,
        stockQty: Value(p.stockQty),
        category: Value(p.category),
        imageUrl: Value(p.imageUrl),
        barcode: Value(p.barcode),
        updatedAt: DateTime.now(),
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'sku': sku,
        'unit_price': price,
        'stock_qty': stockQty,
        if (costPrice != null) 'cost_price': costPrice,
        'unit_of_measurement': unit,
        'reorder_level': reorderLevel,
        'reorder_quantity': reorderQuantity,
        'status': status,
        if (category != null) 'category': category,
        if (imageUrl != null) 'image_url': imageUrl,
        if (barcode != null) 'barcode': barcode,
        if (description != null) 'description': description,
      };
}
