import '../core/local_db.dart';
import 'dart:convert';

class QuotationItem {
  final String id;       // UUID
  final String productId;
  final String name;
  final double unitPrice;
  final int qty;

  const QuotationItem({
    required this.id,
    required this.productId,
    required this.name,
    required this.unitPrice,
    required this.qty,
  });

  factory QuotationItem.fromJson(Map<String, dynamic> json) => QuotationItem(
        id: json['id'] as String,
        productId: json['product_id'] as String,
        name: json['name'] as String,
        unitPrice: (json['unit_price'] as num).toDouble(),
        qty: json['qty'] as int,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'product_id': productId,
        'name': name,
        'unit_price': unitPrice,
        'qty': qty,
      };

  double get lineTotal => unitPrice * qty;
}

class Quotation {
  final String id;       // UUID
  final String? number;  // human-readable, e.g. QUOTATION-00007
  final String status;   // active | pending | expired
  final String? customerName;
  final String? notes;
  final List<QuotationItem> items;
  final DateTime createdAt;
  final DateTime? expiresAt;

  const Quotation({
    required this.id,
    required this.status,
    required this.items,
    required this.createdAt,
    this.number,
    this.customerName,
    this.notes,
    this.expiresAt,
  });

  /// What to show the cashier: the document number, else the UUID.
  String get displayNumber => number ?? 'QUO-$id';

  factory Quotation.fromJson(Map<String, dynamic> json) => Quotation(
        id: json['id'] as String,
        number: json['number'] as String?,
        status: json['status'] as String? ?? 'active',
        customerName: json['customer_name'] as String?,
        notes: json['notes'] as String?,
        createdAt: DateTime.parse(
            json['created_at'] as String? ?? json['issued_at'] as String),
        expiresAt: json['expires_at'] != null
            ? DateTime.parse(json['expires_at'] as String)
            : null,
        items: (json['items'] as List? ?? [])
            .map((e) => QuotationItem.fromJson(e as Map<String, dynamic>))
            .toList(),
      );

  /// Constructs from a Drift cache row (payload is JSON).
  factory Quotation.fromCache(CachedQuotation row) =>
      Quotation.fromJson(jsonDecode(row.payload) as Map<String, dynamic>);

  double get subtotal => items.fold(0, (s, i) => s + i.lineTotal);

  Map<String, dynamic> toJson() => {
        'id': id,
        if (number != null) 'number': number,
        'status': status,
        if (customerName != null) 'customer_name': customerName,
        if (notes != null) 'notes': notes,
        'created_at': createdAt.toIso8601String(),
        if (expiresAt != null) 'expires_at': expiresAt!.toIso8601String(),
        'items': items.map((i) => i.toJson()).toList(),
      };
}
