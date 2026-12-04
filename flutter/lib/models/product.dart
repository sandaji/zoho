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
  });

  factory Product.fromJson(Map<String, dynamic> json) => Product(
        id: json['id'] as String,
        name: json['name'] as String,
        sku: json['sku'] as String,
        // backend returns unit_price; fall back to price for compatibility
        price: ((json['unit_price'] ?? json['price']) as num? ?? 0).toDouble(),
        // backend doesn't return stock_qty directly — sum from inventories if present
        stockQty: _sumStock(json),
        category: json['category'] as String?,
        imageUrl: json['image_url'] as String?,
        barcode: json['barcode'] as String?,
        description: json['description'] as String?,
      );

  static int _sumStock(Map<String, dynamic> json) {
    final invList = json['inventories'] as List?;
    if (invList != null && invList.isNotEmpty) {
      return invList.fold<int>(
        0,
        (sum, inv) => sum + ((inv as Map<String, dynamic>)['available'] as int? ?? 0),
      );
    }
    return json['stock_qty'] as int? ?? 0;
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
        if (category != null) 'category': category,
        if (imageUrl != null) 'image_url': imageUrl,
        if (barcode != null) 'barcode': barcode,
        if (description != null) 'description': description,
      };
}
