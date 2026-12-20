import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../auth/auth_controller.dart';
import '../products/product_grid.dart';

enum PriceOverrideStatus { none, needed, pending, approved }

class OverrideApproval {
  final String id;
  final String instanceNumber;
  final String entityType;
  final String status;
  final Map<String, dynamic> payload;

  const OverrideApproval({
    required this.id,
    required this.instanceNumber,
    required this.entityType,
    required this.status,
    required this.payload,
  });

  factory OverrideApproval.fromJson(Map<String, dynamic> json) =>
      OverrideApproval(
        id: '${json['id'] ?? ''}',
        instanceNumber: '${json['instanceNumber'] ?? ''}',
        entityType: '${json['entityType'] ?? ''}',
        status: '${json['status'] ?? ''}',
        payload: json['payload'] is Map<String, dynamic>
            ? json['payload'] as Map<String, dynamic>
            : const {},
      );
}

/// Polls `/workflow/mine` every 20s when the user lacks `sales.price.override`
/// so newly approved overrides appear without reloading the screen.
class MyOverridesNotifier extends Notifier<List<OverrideApproval>> {
  Timer? _timer;

  @override
  List<OverrideApproval> build() {
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    final canOverride = user?.can('sales.price.override') ?? false;
    _timer?.cancel();
    if (user == null || canOverride) return const [];

    Future.microtask(refresh);
    _timer = Timer.periodic(const Duration(seconds: 20), (_) => refresh());
    ref.onDispose(() => _timer?.cancel());
    return const [];
  }

  Future<void> refresh() async {
    final user = ref.read(authControllerProvider).user;
    if (user == null || user.can('sales.price.override')) return;
    try {
      final res = await ref.read(apiClientProvider).get<dynamic>(
        '/workflow/mine',
      );
      final raw = res.data;
      if (raw is! List) return;
      state = raw
          .whereType<Map<String, dynamic>>()
          .map(OverrideApproval.fromJson)
          .where(
            (w) =>
                w.entityType == 'PRICE_OVERRIDE' ||
                w.entityType == 'DISCOUNT_APPROVAL',
          )
          .toList();
    } catch (_) {
      // Keep last known approvals on transient errors.
    }
  }
}

final myOverridesProvider =
    NotifierProvider<MyOverridesNotifier, List<OverrideApproval>>(
      MyOverridesNotifier.new,
    );

/// Counter bumped by F9 on the POS screen so CartPanel runs conversion.
class ConvertTriggerNotifier extends Notifier<int> {
  @override
  int build() => 0;

  void fire() => state = state + 1;
}

final convertTriggerProvider = NotifierProvider<ConvertTriggerNotifier, int>(
  ConvertTriggerNotifier.new,
);

// ── Matching logic (mirrors web frontend/app/dashboard/pos/page.tsx) ──────────

double lineNetValue(CartItem c) =>
    (c.qty * c.unitPrice).floorToDouble() -
    (c.discount > 0 ? c.discount.floorToDouble() : 0);

double netUnitPrice(CartItem c) => c.qty > 0 ? lineNetValue(c) / c.qty : 0;

OverrideApproval? matchingOverride(
  List<OverrideApproval> overrides,
  CartItem c,
  String status,
) {
  final net = lineNetValue(c);
  for (final w in overrides) {
    final p = w.payload;
    if (w.status != status) continue;
    if (p['consumedAt'] != null) continue;
    if ('${p['productId'] ?? ''}' != c.product.id) continue;
    final reqPrice = _toNum(p['requestedPrice']);
    final reqQty = _toNum(p['quantity']);
    if (net >= reqPrice * c.qty - 1 && c.qty <= reqQty) {
      return w;
    }
  }
  return null;
}

PriceOverrideStatus priceStatusFor({
  required bool canOverridePrice,
  required List<OverrideApproval> overrides,
  required CartItem item,
}) {
  if (canOverridePrice) return PriceOverrideStatus.none;
  final catalogGross = (item.qty * item.product.price).floorToDouble();
  if (lineNetValue(item) >= catalogGross) return PriceOverrideStatus.none;
  if (matchingOverride(overrides, item, 'APPROVED') != null) {
    return PriceOverrideStatus.approved;
  }
  if (matchingOverride(overrides, item, 'PENDING') != null) {
    return PriceOverrideStatus.pending;
  }
  return PriceOverrideStatus.needed;
}

OverrideApproval? orderApproval(
  List<OverrideApproval> overrides,
  double orderDiscount,
  String status,
) {
  final wanted = orderDiscount.floorToDouble();
  for (final w in overrides) {
    final p = w.payload;
    if (w.status == status &&
        p['kind'] == 'ORDER_DISCOUNT' &&
        p['consumedAt'] == null &&
        _toNum(p['discount']) >= wanted) {
      return w;
    }
  }
  return null;
}

PriceOverrideStatus orderDiscountStatusFor({
  required bool canOverridePrice,
  required List<OverrideApproval> overrides,
  required double orderDiscount,
}) {
  final wanted = orderDiscount.floorToDouble();
  if (canOverridePrice || wanted <= 0) return PriceOverrideStatus.none;
  if (orderApproval(overrides, wanted, 'APPROVED') != null) {
    return PriceOverrideStatus.approved;
  }
  if (orderApproval(overrides, wanted, 'PENDING') != null) {
    return PriceOverrideStatus.pending;
  }
  return PriceOverrideStatus.needed;
}

List<String> approvedOverrideIds({
  required bool canOverridePrice,
  required List<OverrideApproval> overrides,
  required List<CartItem> cart,
  required double orderDiscount,
}) {
  final ids = <String>{};
  for (final c in cart) {
    if (priceStatusFor(
          canOverridePrice: canOverridePrice,
          overrides: overrides,
          item: c,
        ) ==
        PriceOverrideStatus.approved) {
      final hit = matchingOverride(overrides, c, 'APPROVED');
      if (hit != null && hit.id.isNotEmpty) ids.add(hit.id);
    }
  }
  if (orderDiscountStatusFor(
        canOverridePrice: canOverridePrice,
        overrides: overrides,
        orderDiscount: orderDiscount,
      ) ==
      PriceOverrideStatus.approved) {
    final hit = orderApproval(overrides, orderDiscount, 'APPROVED');
    if (hit != null && hit.id.isNotEmpty) ids.add(hit.id);
  }
  return ids.toList();
}

String? priceBlocker({
  required bool canOverridePrice,
  required List<OverrideApproval> overrides,
  required List<CartItem> cart,
  required double orderDiscount,
}) {
  final blocked = cart.where((c) {
    final s = priceStatusFor(
      canOverridePrice: canOverridePrice,
      overrides: overrides,
      item: c,
    );
    return s == PriceOverrideStatus.needed || s == PriceOverrideStatus.pending;
  }).toList();
  final orderStatus = orderDiscountStatusFor(
    canOverridePrice: canOverridePrice,
    overrides: overrides,
    orderDiscount: orderDiscount,
  );
  final orderBlocked =
      orderStatus == PriceOverrideStatus.needed ||
      orderStatus == PriceOverrideStatus.pending;

  if (blocked.isEmpty && !orderBlocked) return null;
  final parts = <String>[];
  if (blocked.isNotEmpty) {
    parts.add(
      '${blocked.map((c) => c.product.name).join(', ')}: price or discount needs an approved request',
    );
  }
  if (orderBlocked) {
    parts.add('the order discount needs an approved request');
  }
  return '${parts.join('; ')}.';
}

double _toNum(dynamic v) =>
    v is num ? v.toDouble() : (double.tryParse('$v') ?? 0);

// ── Dialog (mirrors web PriceOverrideDialog.tsx) ──────────────────────────────

Future<void> showPriceOverrideDialog(
  BuildContext context, {
  CartItem? item,
  double? orderAmount,
}) => showDialog<void>(
  context: context,
  builder: (_) => _PriceOverrideDialog(item: item, orderAmount: orderAmount),
);

class _PriceOverrideDialog extends ConsumerStatefulWidget {
  final CartItem? item;
  final double? orderAmount;

  const _PriceOverrideDialog({this.item, this.orderAmount});

  @override
  ConsumerState<_PriceOverrideDialog> createState() =>
      _PriceOverrideDialogState();
}

class _PriceOverrideDialogState extends ConsumerState<_PriceOverrideDialog> {
  final _reasonCtrl = TextEditingController();
  bool _submitting = false;

  @override
  void dispose() {
    _reasonCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final messenger = ScaffoldMessenger.of(context);
    final reason = _reasonCtrl.text.trim();
    if (reason.length < 3) {
      messenger.showSnackBar(
        const SnackBar(content: Text('Give a reason for the discount')),
      );
      return;
    }
    setState(() => _submitting = true);
    try {
      final api = ref.read(apiClientProvider);
      final item = widget.item;
      final res = item != null
          ? await api.post<dynamic>(
              '/workflow/price-override',
              data: {
                'productId': item.product.id,
                'requestedPrice': (netUnitPrice(item) * 10000).round() / 10000,
                'quantity': item.qty,
                'reason': reason,
                if (item.discount > 0) 'kind': 'DISCOUNT',
              },
            )
          : await api.post<dynamic>(
              '/workflow/order-discount',
              data: {'amount': widget.orderAmount ?? 0, 'reason': reason},
            );
      final data = res.data as Map<String, dynamic>?;
      final numLabel = data?['instanceNumber']?.toString() ?? '';
      await ref.read(myOverridesProvider.notifier).refresh();
      if (!mounted) return;
      Navigator.pop(context);
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            'Request $numLabel sent. Track it under Approvals.',
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      messenger.showSnackBar(
        SnackBar(content: Text('Could not send the request: ${errorMessage(e)}')),
      );
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    final description = item != null
        ? '${item.product.name}: ${item.qty} at a net ${netUnitPrice(item).toStringAsFixed(2)} each (list price ${item.product.price.toStringAsFixed(2)}). Once approved, complete the sale or save the document. An approval covers up to this amount and quantity and is used once.'
        : 'A discount of KSh ${(widget.orderAmount ?? 0).toStringAsFixed(0)} on the whole order. Once approved, complete the sale or save the document.';

    return AlertDialog(
      title: Text(
        item != null
            ? 'Request price or discount approval'
            : 'Request order discount approval',
      ),
      content: SizedBox(
        width: 420,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              description,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: Theme.of(context).colorScheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _reasonCtrl,
              autofocus: true,
              maxLength: 500,
              decoration: const InputDecoration(
                labelText: 'Reason',
                hintText: 'e.g. bulk order, matching competitor quote',
                counterText: '',
              ),
              onSubmitted: (_) => _submit(),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _submitting ? null : _submit,
          child: Text(_submitting ? 'Sending...' : 'Send request'),
        ),
      ],
    );
  }
}
