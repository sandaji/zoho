class CreditNoteItem {
  final String id;       // UUID
  final String productId;
  final String name;
  final double unitPrice;
  final int qty;

  const CreditNoteItem({
    required this.id,
    required this.productId,
    required this.name,
    required this.unitPrice,
    required this.qty,
  });

  factory CreditNoteItem.fromJson(Map<String, dynamic> json) => CreditNoteItem(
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

class CreditNote {
  final String id;       // UUID
  final String invoiceId;
  final String reason;
  final double amount;
  final String status;   // pending | approved | rejected
  final List<CreditNoteItem> items;
  final DateTime createdAt;

  const CreditNote({
    required this.id,
    required this.invoiceId,
    required this.reason,
    required this.amount,
    required this.status,
    required this.items,
    required this.createdAt,
  });

  factory CreditNote.fromJson(Map<String, dynamic> json) => CreditNote(
        id: json['id'] as String,
        invoiceId: json['invoice_id'] as String,
        reason: json['reason'] as String,
        amount: (json['amount'] as num).toDouble(),
        status: json['status'] as String? ?? 'pending',
        createdAt: DateTime.parse(
            json['created_at'] as String? ?? json['issued_at'] as String),
        items: (json['items'] as List? ?? [])
            .map((e) => CreditNoteItem.fromJson(e as Map<String, dynamic>))
            .toList(),
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'invoice_id': invoiceId,
        'reason': reason,
        'amount': amount,
        'status': status,
        'created_at': createdAt.toIso8601String(),
        'items': items.map((i) => i.toJson()).toList(),
      };
}
