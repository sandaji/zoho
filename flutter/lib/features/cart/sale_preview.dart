import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../auth/auth_controller.dart';
import '../products/product_grid.dart';

/// Document mode matching the web POS (`SALE`, `DRAFT`, `QUOTE`).
enum PosDocMode { sale, draft, quote }

class PosDocModeNotifier extends Notifier<PosDocMode> {
  @override
  PosDocMode build() => PosDocMode.sale;

  void set(PosDocMode mode) => state = mode;
}

final posDocModeProvider = NotifierProvider<PosDocModeNotifier, PosDocMode>(
  PosDocModeNotifier.new,
);

/// Currently loaded draft/quote document ID when editing, or null for new.
class EditingDocIdNotifier extends Notifier<String?> {
  @override
  String? build() => null;

  void set(String? id) => state = id;
}

final editingDocIdProvider = NotifierProvider<EditingDocIdNotifier, String?>(
  EditingDocIdNotifier.new,
);

/// Whole-order discount (KSh) the cashier has typed, separate from any
/// per-line discounts. Lives in a provider so the cart table, the payment
/// panel and the price preview all see the same value.
class OrderDiscountNotifier extends Notifier<double> {
  @override
  double build() => 0;

  void set(double value) => state = value < 0 ? 0 : value.floorToDouble();
}

final orderDiscountProvider = NotifierProvider<OrderDiscountNotifier, double>(
  OrderDiscountNotifier.new,
);

/// A single promotion preview entry returned by `/promotions/preview`.
class AppliedPromotion {
  final String productId;
  final String name;
  final double amount;

  const AppliedPromotion({
    required this.productId,
    required this.name,
    required this.amount,
  });
}

/// Calls `/promotions/preview` in `SALE` mode to display the emerald
/// "Promotions applied" banner above the cart, matching the web POS.
final promoPreviewProvider = FutureProvider.autoDispose<List<AppliedPromotion>>(
  (ref) async {
    final cart = ref.watch(cartProvider);
    final docMode = ref.watch(posDocModeProvider);
    final branchId = ref.watch(
      authControllerProvider.select((s) => s.user?.branchId),
    );
    if (cart.isEmpty || docMode != PosDocMode.sale) return const [];

    var cancelled = false;
    ref.onDispose(() => cancelled = true);
    await Future<void>.delayed(const Duration(milliseconds: 350));
    if (cancelled) return const [];

    try {
      final res = await ref.read(apiClientProvider).post<dynamic>(
        '/promotions/preview',
        data: {
          'branchId': branchId,
          'items': cart
              .map(
                (c) => {
                  'productId': c.product.id,
                  'quantity': c.qty,
                  'discount': c.discount,
                },
              )
              .toList(),
        },
      );
      final data = res.data;
      if (data is! List) return const [];
      final promos = <AppliedPromotion>[];
      for (final raw in data) {
        if (raw is! Map) continue;
        final promo = raw['promotion'];
        if (promo is! Map) continue;
        final amount = (promo['amount'] as num?)?.toDouble() ?? 0;
        if (amount > 0) {
          promos.add(
            AppliedPromotion(
              productId: raw['productId']?.toString() ?? '',
              name: promo['name']?.toString() ?? 'Promotion',
              amount: amount,
            ),
          );
        }
      }
      return promos;
    } catch (_) {
      return const [];
    }
  },
);

/// What the cart comes to. Shelf prices already include VAT, so the total is
/// the sum of the prices less discounts, and the subtotal/VAT are worked out
/// from the prices.
class SalePreview {
  /// Amount before VAT and discount.
  final double subtotal;
  final double tax;

  /// Line + order + promotion discounts. Always shown, 0 by default.
  final double discount;

  /// What the customer pays (VAT included, after discounts).
  final double total;

  /// True when the ERP couldn't be reached and the figures were worked out on
  /// this device (assumes 16% VAT, no promotions). The ERP has the final say.
  final bool isEstimate;

  const SalePreview({
    required this.subtotal,
    required this.tax,
    required this.discount,
    required this.total,
    this.isEstimate = false,
  });

  static const double _vatRate = 0.16;

  factory SalePreview.estimate(
    List<CartItem> cart, {
    double orderDiscount = 0,
  }) {
    var subtotal = 0.0;
    var tax = 0.0;
    var gross = 0.0;
    var lineDiscounts = 0.0;
    for (final item in cart) {
      final g = item.lineGross;
      final net = (g / (1 + _vatRate) + 1e-9).floorToDouble();
      subtotal += net;
      tax += g - net;
      gross += g;
      lineDiscounts += item.discount;
    }
    final afterLines = gross - lineDiscounts;
    final order = orderDiscount < 0
        ? 0.0
        : (orderDiscount > afterLines ? afterLines : orderDiscount);
    return SalePreview(
      subtotal: subtotal,
      tax: tax,
      discount: lineDiscounts + order,
      total: afterLines - order,
      isEstimate: true,
    );
  }

  factory SalePreview.fromJson(Map<String, dynamic> json) {
    double n(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
    return SalePreview(
      subtotal: n(json['subtotal']),
      tax: n(json['tax']),
      discount: n(json['discount']),
      total: n(json['total']),
    );
  }
}

/// Asks the ERP to price the cart (same code as the real sale), so the till
/// shows exactly what will be charged. Falls back to an on-device estimate when
/// the ERP can't be reached.
final salePreviewProvider = FutureProvider.autoDispose<SalePreview?>((
  ref,
) async {
  final cart = ref.watch(cartProvider);
  final orderDiscount = ref.watch(orderDiscountProvider);
  if (cart.isEmpty) return null;

  // Debounce: skip the request if the cart changes again within 250 ms.
  var cancelled = false;
  ref.onDispose(() => cancelled = true);
  await Future<void>.delayed(const Duration(milliseconds: 250));
  if (cancelled) return null;

  try {
    final response = await ref
        .read(apiClientProvider)
        .post<dynamic>(
          '/pos/sales/preview',
          data: {
            'items': cart
                .map(
                  (c) => {
                    'productId': c.product.id,
                    'quantity': c.qty,
                    if (c.discount > 0) 'discount': c.discount,
                  },
                )
                .toList(),
            if (orderDiscount > 0) 'discount': orderDiscount,
          },
        );
    return SalePreview.fromJson(response.data as Map<String, dynamic>);
  } catch (_) {
    return SalePreview.estimate(cart, orderDiscount: orderDiscount);
  }
});
