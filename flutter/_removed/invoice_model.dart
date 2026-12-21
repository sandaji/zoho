class InvoiceItem {
  final String id;       // UUID
  final String productId;
  final String name;
  final double unitPrice;
  final int qty;

  const InvoiceItem({
    required this.id,
    required this.productId,
    required this.name,
    required this.unitPrice,
    required this.qty,
  });

  factory InvoiceItem.fromJson(Map<String, dynamic> json) => InvoiceItem(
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

class Invoice {
  final String id;       // UUID
  final String? number;  // human-readable, e.g. INVOICE-00012
  final String status;   // draft | verified | partially_paid | paid | cancelled
  final String? customerName;
  final String? notes;
  final List<InvoiceItem> items;
  final double subtotal;
  final double taxRate;
  final double taxAmount;
  final double discountAmount;
  final double total;
  final double amountPaid;
  final DateTime createdAt;
  final DateTime? dueDate;

  const Invoice({
    required this.id,
    required this.status,
    required this.items,
    required this.subtotal,
    required this.taxRate,
    required this.taxAmount,
    required this.discountAmount,
    required this.total,
    required this.amountPaid,
    required this.createdAt,
    this.number,
    this.customerName,
    this.notes,
    this.dueDate,
  });

  /// What to show the cashier: the document number, else the UUID.
  String get displayNumber => number ?? 'INV-$id';

  /// Amount still owed (never negative).
  double get balance => (total - amountPaid).clamp(0, double.infinity);

  factory Invoice.fromJson(Map<String, dynamic> json) => Invoice(
        id: json['id'] as String,
        number: json['number'] as String?,
        status: json['status'] as String? ?? 'draft',
        // backend stores customer name in customer_name field
        customerName: json['customer_name'] as String?,
        notes: json['notes'] as String?,
        subtotal: (json['subtotal'] as num? ?? 0).toDouble(),
        taxRate: (json['tax_rate'] as num? ?? 0).toDouble(),
        taxAmount: (json['tax_amount'] as num? ?? 0).toDouble(),
        discountAmount: (json['discount'] as num? ?? 0).toDouble(),
        total: (json['total'] as num? ?? 0).toDouble(),
        amountPaid: (json['amount_paid'] as num? ?? 0).toDouble(),
        createdAt: DateTime.parse(
            json['created_at'] as String? ?? json['issued_at'] as String),
        dueDate: json['due_at'] != null
            ? DateTime.parse(json['due_at'] as String)
            : null,
        items: (json['items'] as List? ?? [])
            .map((e) => InvoiceItem.fromJson(e as Map<String, dynamic>))
            .toList(),
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        if (number != null) 'number': number,
        'status': status,
        if (customerName != null) 'customer_name': customerName,
        if (notes != null) 'notes': notes,
        'subtotal': subtotal,
        'tax_rate': taxRate,
        'tax_amount': taxAmount,
        'discount': discountAmount,
        'total': total,
        'amount_paid': amountPaid,
        'issued_at': createdAt.toIso8601String(),
        if (dueDate != null) 'due_at': dueDate!.toIso8601String(),
        'items': items.map((i) => i.toJson()).toList(),
      };
}
