import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../core/local_db.dart';
import '../../widgets/numpad.dart';
import '../auth/auth_controller.dart';
import '../customer/customer_select.dart';
import '../products/product_grid.dart';
import '../products/product_search.dart';
import '../session/cashier_session.dart';
import 'mpesa_stk_panel.dart';
import 'price_override.dart';
import 'sale_preview.dart';

// ── Checkout state ────────────────────────────────────────────────────────────

enum CheckoutStatus { idle, loading, success, error }

/// Outcome of a checkout attempt.
class CheckoutResult {
  final String? invoiceId;
  final String? invoiceNo;
  final double? subtotal;
  final double? discount;
  final double? tax;
  final double? total;
  final double? amountPaid;
  final double? change;
  final String? paymentMethod;
  final String? paymentReference;
  final bool queuedOffline;
  final String? error;

  const CheckoutResult.synced(
    this.invoiceId, {
    this.invoiceNo,
    this.subtotal,
    this.discount,
    this.tax,
    this.total,
    this.amountPaid,
    this.change,
    this.paymentMethod,
    this.paymentReference,
  }) : queuedOffline = false,
       error = null;

  const CheckoutResult.queued()
    : invoiceId = null,
      invoiceNo = null,
      subtotal = null,
      discount = null,
      tax = null,
      total = null,
      amountPaid = null,
      change = null,
      paymentMethod = null,
      paymentReference = null,
      queuedOffline = true,
      error = null;

  const CheckoutResult.rejected(this.error)
    : invoiceId = null,
      invoiceNo = null,
      subtotal = null,
      discount = null,
      tax = null,
      total = null,
      amountPaid = null,
      change = null,
      paymentMethod = null,
      paymentReference = null,
      queuedOffline = false;
}

String _newIdempotencyKey() {
  final rnd = Random.secure();
  return List.generate(
    16,
    (_) => rnd.nextInt(256),
  ).map((b) => b.toRadixString(16).padLeft(2, '0')).join();
}

/// Payment methods the till offers, matching web POS `POSPayment.tsx`.
const _basePaymentMethods = <(String, String)>[
  ('cash', 'Cash'),
  ('card', 'Card'),
  ('mpesa', 'M-Pesa'),
  ('cheque', 'Cheque'),
  ('bank_transfer', 'Bank'),
];

const _creditPaymentMethod = ('credit', 'Credit');

class CheckoutNotifier extends Notifier<CheckoutStatus> {
  @override
  CheckoutStatus build() => CheckoutStatus.idle;

  ApiClient get _api => ref.read(apiClientProvider);
  LocalDb get _db => ref.read(localDbProvider);

  Future<CheckoutResult> checkout({
    required List<CartItem> items,
    required String paymentMethod,
    required double amountPaid,
    double? expectedTotal,
    String? paymentReference,
    double orderDiscount = 0,
    String? customerId,
    String? note,
    List<String> priceOverrideApprovalIds = const [],
  }) async {
    state = CheckoutStatus.loading;

    final notes = note ?? '';
    final key = _newIdempotencyKey();
    final isCash = paymentMethod == 'cash';
    final body = {
      'payment_method': paymentMethod,
      'amount_paid': amountPaid,
      'expected_total': ?expectedTotal,
      if (!isCash) 'payment_reference': ?paymentReference,
      if (!isCash) 'payment_confirmed': true,
      if (orderDiscount > 0) 'discount': orderDiscount,
      if (priceOverrideApprovalIds.isNotEmpty)
        'priceOverrideApprovalIds': priceOverrideApprovalIds,
      'customerId': ?customerId,
      if (notes.isNotEmpty) 'notes': notes,
      'items': items
          .map(
            (c) => {
              'productId': c.product.id,
              'quantity': c.qty,
              if (c.discount > 0) 'discount': c.discount,
            },
          )
          .toList(),
    };
    final payload = {...body, 'idempotency_key': key};

    try {
      final response = await _api.post<dynamic>(
        '/pos/sales',
        data: body,
        headers: {'Idempotency-Key': key},
      );
      state = CheckoutStatus.success;
      final sale = response.data as Map<String, dynamic>;
      return CheckoutResult.synced(
        sale['id']?.toString(),
        invoiceNo: sale['invoice_no']?.toString(),
        subtotal: (sale['subtotal'] as num?)?.toDouble(),
        discount: (sale['discount'] as num?)?.toDouble(),
        tax: (sale['tax'] as num?)?.toDouble(),
        total: (sale['grand_total'] as num?)?.toDouble(),
        amountPaid: (sale['amount_paid'] as num?)?.toDouble() ?? amountPaid,
        change: (sale['change'] as num?)?.toDouble(),
        paymentMethod: paymentMethod,
        paymentReference: isCash ? null : paymentReference,
      );
    } catch (e) {
      if (isNetworkError(e)) {
        await _db.enqueueSale(jsonEncode(payload));
        state = CheckoutStatus.success;
        return const CheckoutResult.queued();
      }
      state = CheckoutStatus.error;
      return CheckoutResult.rejected(errorMessage(e));
    }
  }

  Future<String?> saveDocument({
    required PosDocMode docMode,
    required List<CartItem> items,
    String? editingDocId,
    double orderDiscount = 0,
    String? customerId,
    String? note,
    List<String> priceOverrideApprovalIds = const [],
  }) async {
    state = CheckoutStatus.loading;
    try {
      final payloadItems = items
          .map(
            (c) => {
              'productId': c.product.id,
              'quantity': c.qty,
              'unitPrice': c.unitPrice,
              'taxRate': c.product.taxRate,
              'discount': c.discount,
            },
          )
          .toList();

      if (editingDocId != null) {
        await _api.patch<dynamic>(
          '/sales-documents/documents/$editingDocId/items',
          data: {
            'items': payloadItems,
            'discount': orderDiscount,
            'customerId': customerId,
            'notes': note,
            'priceOverrideApprovalIds': priceOverrideApprovalIds,
          },
        );
        state = CheckoutStatus.success;
        return editingDocId;
      } else {
        final res = await _api.post<dynamic>(
          '/sales-documents/documents',
          data: {
            'type': docMode == PosDocMode.draft ? 'DRAFT' : 'QUOTE',
            'status': 'DRAFT',
            'discount': orderDiscount,
            'customerId': customerId,
            'notes': note,
            'items': payloadItems,
            'priceOverrideApprovalIds': priceOverrideApprovalIds,
          },
        );
        state = CheckoutStatus.success;
        final data = res.data as Map<String, dynamic>?;
        return data?['id']?.toString();
      }
    } catch (e) {
      state = CheckoutStatus.error;
      rethrow;
    }
  }

  /// Mirrors web `handleConvertDocument`: saves items first with approved
  /// override IDs, then converts the Draft/Quote into an Invoice.
  Future<Map<String, dynamic>> convertDocument({
    required String editingDocId,
    required List<CartItem> items,
    required double orderDiscount,
    required double amountPaid,
    required String paymentMethod,
    required bool paymentConfirmed,
    String? paymentReference,
    String? customerId,
    String? note,
    List<String> priceOverrideApprovalIds = const [],
  }) async {
    state = CheckoutStatus.loading;
    try {
      final payloadItems = items
          .map(
            (c) => {
              'productId': c.product.id,
              'quantity': c.qty,
              'unitPrice': c.unitPrice,
              'taxRate': c.product.taxRate,
              'discount': c.discount,
            },
          )
          .toList();

      await _api.patch<dynamic>(
        '/sales-documents/documents/$editingDocId/items',
        data: {
          'items': payloadItems,
          'discount': orderDiscount,
          'customerId': customerId,
          'notes': note,
          'priceOverrideApprovalIds': priceOverrideApprovalIds,
        },
      );

      final res = await _api.post<dynamic>(
        '/sales-documents/documents/$editingDocId/convert',
        data: {
          'customerId': customerId,
          'notes': note,
          'amountPaid': paymentMethod == 'credit' ? 0 : amountPaid,
          'paymentMethod': paymentMethod,
          if (paymentReference != null && paymentReference.isNotEmpty)
            'paymentReference': paymentReference,
          'paymentConfirmed': paymentConfirmed,
        },
      );
      state = CheckoutStatus.success;
      return (res.data as Map<String, dynamic>?) ?? const {};
    } catch (e) {
      state = CheckoutStatus.error;
      rethrow;
    }
  }

  void reset() => state = CheckoutStatus.idle;
}

final checkoutProvider = NotifierProvider<CheckoutNotifier, CheckoutStatus>(
  CheckoutNotifier.new,
);

// ── Cart Panel ────────────────────────────────────────────────────────────────

class CartPanel extends ConsumerStatefulWidget {
  final ScrollController? scrollController;
  final bool showItems;
  final bool showCheckout;

  const CartPanel({
    super.key,
    this.scrollController,
    this.showItems = true,
    this.showCheckout = true,
  });

  @override
  ConsumerState<CartPanel> createState() => _CartPanelState();
}

class _CartPanelState extends ConsumerState<CartPanel> {
  final _noteCtrl = TextEditingController();
  final _discCtrl = TextEditingController();
  final _refCtrl = TextEditingController();
  final _tenderCtrl = TextEditingController();
  double _amountTendered = 0;
  String _method = 'cash';
  bool _confirmed = false;

  @override
  void dispose() {
    _noteCtrl.dispose();
    _discCtrl.dispose();
    _refCtrl.dispose();
    _tenderCtrl.dispose();
    super.dispose();
  }

  void _setAmountTendered(double val) {
    final safe = val < 0 ? 0.0 : val;
    setState(() {
      _amountTendered = safe;
      _tenderCtrl.text = safe == 0 ? '' : safe.toStringAsFixed(0);
    });
  }

  double _changeFor(double total) => _amountTendered - total;

  void _resetSale() {
    if (!mounted) return;
    ref.read(orderDiscountProvider.notifier).set(0);
    _discCtrl.clear();
    _refCtrl.clear();
    _noteCtrl.clear();
    _tenderCtrl.clear();
    setState(() {
      _amountTendered = 0;
      _confirmed = false;
      _method = 'cash';
    });
  }

  Future<void> _saveDocument(PosDocMode docMode) async {
    final cart = ref.read(cartProvider);
    if (cart.isEmpty) return;

    final messenger = ScaffoldMessenger.of(context);
    final user = ref.read(authControllerProvider).user;
    final canOverride = user?.can('sales.price.override') ?? false;
    final overrides = ref.read(myOverridesProvider);
    final orderDiscount = ref.read(orderDiscountProvider);

    final blocker = priceBlocker(
      canOverridePrice: canOverride,
      overrides: overrides,
      cart: cart,
      orderDiscount: orderDiscount,
    );
    if (blocker != null) {
      messenger.showSnackBar(SnackBar(content: Text(blocker)));
      return;
    }

    final approvalIds = approvedOverrideIds(
      canOverridePrice: canOverride,
      overrides: overrides,
      cart: cart,
      orderDiscount: orderDiscount,
    );

    final editingDocId = ref.read(editingDocIdProvider);
    try {
      await ref.read(checkoutProvider.notifier).saveDocument(
        docMode: docMode,
        items: cart,
        editingDocId: editingDocId,
        orderDiscount: orderDiscount,
        customerId: ref.read(selectedCustomerProvider)?.id,
        note: _noteCtrl.text.trim().isEmpty ? null : _noteCtrl.text.trim(),
        priceOverrideApprovalIds: approvalIds,
      );
      if (!mounted) return;
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            '${docMode == PosDocMode.draft ? 'Draft' : 'Quote'} saved successfully',
          ),
        ),
      );
      ref.read(posDocModeProvider.notifier).set(PosDocMode.sale);
      ref.read(editingDocIdProvider.notifier).set(null);
      ref.read(cartProvider.notifier).clear();
      ref.read(selectedCustomerProvider.notifier).set(null);
      _resetSale();
      ref.read(checkoutProvider.notifier).reset();
      unawaited(ref.read(myOverridesProvider.notifier).refresh());
    } catch (e) {
      if (!mounted) return;
      ref.read(checkoutProvider.notifier).reset();
      messenger.showSnackBar(
        SnackBar(
          content: Text('Could not save document: ${errorMessage(e)}'),
          backgroundColor: Theme.of(context).colorScheme.error,
        ),
      );
    }
  }

  Future<void> _convertDocument(double total) async {
    final editingDocId = ref.read(editingDocIdProvider);
    final cart = ref.read(cartProvider);
    if (editingDocId == null || cart.isEmpty) return;

    final messenger = ScaffoldMessenger.of(context);
    final needsExternal = _method != 'cash' && _method != 'credit';
    if (_amountTendered > 0 &&
        needsExternal &&
        (!_confirmed || _refCtrl.text.trim().isEmpty)) {
      messenger.showSnackBar(
        const SnackBar(
          content: Text(
            'Confirm the payment and enter its reference before converting',
          ),
        ),
      );
      return;
    }

    final user = ref.read(authControllerProvider).user;
    final canOverride = user?.can('sales.price.override') ?? false;
    final overrides = ref.read(myOverridesProvider);
    final orderDiscount = ref.read(orderDiscountProvider);

    final blocker = priceBlocker(
      canOverridePrice: canOverride,
      overrides: overrides,
      cart: cart,
      orderDiscount: orderDiscount,
    );
    if (blocker != null) {
      messenger.showSnackBar(SnackBar(content: Text(blocker)));
      return;
    }

    final customer = ref.read(selectedCustomerProvider);
    final received = _method == 'credit' ? 0.0 : _amountTendered;
    if (received < total && customer == null) {
      messenger.showSnackBar(
        const SnackBar(
          content: Text(
            'Select a customer: an invoice that is not paid in full is owed by someone',
          ),
        ),
      );
      return;
    }

    final approvalIds = approvedOverrideIds(
      canOverridePrice: canOverride,
      overrides: overrides,
      cart: cart,
      orderDiscount: orderDiscount,
    );

    try {
      final data = await ref.read(checkoutProvider.notifier).convertDocument(
        editingDocId: editingDocId,
        items: cart,
        orderDiscount: orderDiscount,
        amountPaid: received,
        paymentMethod: _method,
        paymentConfirmed: _confirmed,
        paymentReference: _refCtrl.text.trim(),
        customerId: customer?.id,
        note: _noteCtrl.text.trim().isEmpty ? null : _noteCtrl.text.trim(),
        priceOverrideApprovalIds: approvalIds,
      );
      if (!mounted) return;
      final pending = data['pendingApproval'];
      if (pending is Map) {
        final reasons = (pending['reasons'] as List?)?.join(' ') ?? '';
        messenger.showSnackBar(
          SnackBar(
            content: Text(
              'Sent for approval. The invoice is created once it is approved. $reasons'
                  .trim(),
            ),
          ),
        );
        ref.read(posDocModeProvider.notifier).set(PosDocMode.sale);
        ref.read(editingDocIdProvider.notifier).set(null);
        ref.read(cartProvider.notifier).clear();
        ref.read(selectedCustomerProvider.notifier).set(null);
        _resetSale();
        ref.read(checkoutProvider.notifier).reset();
        context.go('/invoices');
        return;
      }
      final docNo = data['documentId']?.toString() ?? '';
      final docId = data['id']?.toString() ?? editingDocId;
      messenger.showSnackBar(
        SnackBar(content: Text('Invoice created: $docNo')),
      );
      ref.invalidate(currentSessionProvider);
      ref.invalidate(allProductsProvider);
      ref.read(posDocModeProvider.notifier).set(PosDocMode.sale);
      ref.read(editingDocIdProvider.notifier).set(null);
      ref.read(cartProvider.notifier).clear();
      ref.read(selectedCustomerProvider.notifier).set(null);
      _resetSale();
      ref.read(checkoutProvider.notifier).reset();
      context.go('/invoices/$docId');
    } catch (e) {
      if (!mounted) return;
      ref.read(checkoutProvider.notifier).reset();
      messenger.showSnackBar(
        SnackBar(
          content: Text('Unable to convert to invoice: ${errorMessage(e)}'),
          backgroundColor: Theme.of(context).colorScheme.error,
        ),
      );
    }
  }

  Future<void> _checkout(double total, SalePreview preview) async {
    final cart = ref.read(cartProvider);
    if (cart.isEmpty) return;

    final messenger = ScaffoldMessenger.of(context);
    final user = ref.read(authControllerProvider).user;
    final canOverride = user?.can('sales.price.override') ?? false;
    final overrides = ref.read(myOverridesProvider);
    final orderDiscount = ref.read(orderDiscountProvider);

    final blocker = priceBlocker(
      canOverridePrice: canOverride,
      overrides: overrides,
      cart: cart,
      orderDiscount: orderDiscount,
    );
    if (blocker != null) {
      messenger.showSnackBar(SnackBar(content: Text(blocker)));
      return;
    }

    final approvalIds = approvedOverrideIds(
      canOverridePrice: canOverride,
      overrides: overrides,
      cart: cart,
      orderDiscount: orderDiscount,
    );

    final isCash = _method == 'cash';
    final soldItems = List<CartItem>.from(cart);
    final customer = ref.read(selectedCustomerProvider);

    final result = await ref
        .read(checkoutProvider.notifier)
        .checkout(
          items: cart,
          paymentMethod: _method,
          expectedTotal: total,
          amountPaid: isCash ? _amountTendered : total,
          paymentReference: isCash ? null : _refCtrl.text.trim(),
          orderDiscount: orderDiscount,
          customerId: customer?.id,
          note: _noteCtrl.text.trim().isEmpty ? null : _noteCtrl.text.trim(),
          priceOverrideApprovalIds: approvalIds,
        );

    if (!mounted) return;
    final checkoutNotifier = ref.read(checkoutProvider.notifier);

    if (result.error != null) {
      messenger.showSnackBar(
        SnackBar(
          content: Text('Sale not completed: ${result.error}'),
          backgroundColor: Theme.of(context).colorScheme.error,
        ),
      );
      checkoutNotifier.reset();
      return;
    }

    ref.read(cartProvider.notifier).clear();
    ref.read(selectedCustomerProvider.notifier).set(null);
    _resetSale();
    checkoutNotifier.reset();

    if (result.invoiceId != null) {
      ref.invalidate(allProductsProvider);
      ref.invalidate(currentSessionProvider);
      unawaited(ref.read(myOverridesProvider.notifier).refresh());
      await showDialog<void>(
        context: context,
        builder: (ctx) => _SaleSuccessDialog(
          result: result,
          items: soldItems,
          preview: preview,
          customerName: customer?.name,
        ),
      );
    } else {
      messenger.showSnackBar(
        const SnackBar(
          content: Text(
            'No connection — sale saved offline and will sync later',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final cart = ref.watch(cartProvider);
    final checkoutStatus = ref.watch(checkoutProvider);
    final orderDiscount = ref.watch(orderDiscountProvider);
    final docMode = ref.watch(posDocModeProvider);
    final editingDocId = ref.watch(editingDocIdProvider);

    ref.listen<List<CartItem>>(cartProvider, (_, next) {
      if (next.isEmpty) _resetSale();
    });

    final preview = cart.isEmpty
        ? SalePreview.estimate(cart)
        : (ref.watch(salePreviewProvider).value ??
              SalePreview.estimate(cart, orderDiscount: orderDiscount));
    final total = preview.total;
    final theme = Theme.of(context);

    ref.listen<int>(convertTriggerProvider, (prev, next) {
      if (widget.showCheckout &&
          next != (prev ?? 0) &&
          editingDocId != null &&
          docMode != PosDocMode.sale &&
          cart.isNotEmpty &&
          checkoutStatus != CheckoutStatus.loading) {
        unawaited(_convertDocument(total));
      }
    });

    return Column(
      children: [
        if (widget.showItems)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            decoration: BoxDecoration(
              color: theme.colorScheme.surface,
              border: Border(
                bottom: BorderSide(
                  color: theme.colorScheme.outlineVariant.withValues(
                    alpha: 0.65,
                  ),
                ),
              ),
            ),
            child: Row(
              children: [
                Icon(
                  Icons.shopping_cart_outlined,
                  size: 20,
                  color: theme.colorScheme.primary,
                ),
                const SizedBox(width: 10),
                Text(
                  'Shopping Cart',
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: theme.colorScheme.secondaryContainer,
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Text(
                    '${cart.length} ${cart.length == 1 ? 'item' : 'items'}',
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: theme.colorScheme.onSecondaryContainer,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                const Spacer(),
                if (cart.isNotEmpty)
                  TextButton.icon(
                    onPressed: () {
                      ref.read(cartProvider.notifier).clear();
                      ref.read(selectedCustomerProvider.notifier).set(null);
                    },
                    icon: const Icon(Icons.delete_outline, size: 18),
                    label: const Text('Clear Cart'),
                    style: TextButton.styleFrom(
                      foregroundColor: theme.colorScheme.error,
                    ),
                  ),
              ],
            ),
          ),

        if (widget.showItems)
          Expanded(
            flex: widget.showCheckout ? 3 : 1,
            child: cart.isEmpty
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.shopping_cart_outlined,
                            size: 52,
                            color: theme.colorScheme.outlineVariant,
                          ),
                          const SizedBox(height: 12),
                          Text(
                            'Cart is empty',
                            style: theme.textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Search and add products to get started',
                            textAlign: TextAlign.center,
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: theme.colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                  )
                : _CartItems(
                    cart: cart,
                    controller: widget.scrollController,
                    editablePrice: docMode != PosDocMode.sale,
                  ),
          ),

        if (widget.showCheckout)
          if (widget.showItems)
            Flexible(
              flex: 4,
              child: SingleChildScrollView(
                child: _buildCheckoutSection(
                  context,
                  cart,
                  preview,
                  total,
                  checkoutStatus,
                  docMode,
                  editingDocId,
                ),
              ),
            )
          else
            Expanded(
              child: SingleChildScrollView(
                child: _buildCheckoutSection(
                  context,
                  cart,
                  preview,
                  total,
                  checkoutStatus,
                  docMode,
                  editingDocId,
                ),
              ),
            ),
      ],
    );
  }

  Widget _buildCheckoutSection(
    BuildContext context,
    List<CartItem> cart,
    SalePreview preview,
    double total,
    CheckoutStatus checkoutStatus,
    PosDocMode docMode,
    String? editingDocId,
  ) {
    final theme = Theme.of(context);
    final customer = ref.watch(selectedCustomerProvider);
    final canOverride = ref.watch(
      authControllerProvider.select(
        (s) => s.user?.can('sales.price.override') ?? false,
      ),
    );
    final overrides = ref.watch(myOverridesProvider);
    final orderDiscount = ref.watch(orderDiscountProvider);
    final orderStatus = orderDiscountStatusFor(
      canOverridePrice: canOverride,
      overrides: overrides,
      orderDiscount: orderDiscount,
    );
    final isSale = docMode == PosDocMode.sale;
    final canConvert = !isSale && editingDocId != null;
    final showPaymentControls = isSale || canConvert;
    final availableMethods = isSale
        ? _basePaymentMethods
        : [..._basePaymentMethods, _creditPaymentMethod];

    final isCash = _method == 'cash';
    final isCredit = _method == 'credit';
    final needsExternalConfirmation = !isCash && !isCredit;
    final canPay = isCash
        ? _amountTendered >= total
        : (isCredit || (_confirmed && _refCtrl.text.trim().isNotEmpty));

    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(
                Icons.credit_card_outlined,
                size: 19,
                color: theme.colorScheme.primary,
              ),
              const SizedBox(width: 8),
              Text(
                'Payment & Checkout',
                style: theme.textTheme.titleSmall?.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          if (_method == 'mpesa' && isSale && cart.isNotEmpty) ...[
            MpesaStkPanel(
              amount: total,
              defaultPhone: customer?.phone,
              onPaid: (code) {
                setState(() {
                  _refCtrl.text = code;
                  _confirmed = true;
                });
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text('M-Pesa payment received: $code')),
                );
              },
              onReset: () {
                setState(() {
                  _refCtrl.clear();
                  _confirmed = false;
                });
              },
            ),
            const SizedBox(height: 14),
          ],
          // Order summary matching web POS
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: theme.colorScheme.primary.withValues(alpha: 0.06),
              border: Border.all(
                color: theme.colorScheme.primary.withValues(alpha: 0.18),
              ),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Column(
              children: [
                _SummaryRow('Subtotal (excl. VAT)', preview.subtotal),
                const SizedBox(height: 6),
                _SummaryRow('VAT', preview.tax),
                const SizedBox(height: 6),
                _SummaryRow(
                  'Discount',
                  preview.discount,
                  negative: preview.discount > 0,
                ),
                if (showPaymentControls) const Divider(height: 18),
                _SummaryRow(
                  preview.isEstimate && cart.isNotEmpty
                      ? 'Total (est.)'
                      : 'Total',
                  total,
                  bold: true,
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          if (showPaymentControls) ...[
            Text(
              'Order Discount (KSh)',
              style: theme.textTheme.labelLarge?.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 6),
            TextField(
              controller: _discCtrl,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(hintText: '0', isDense: true),
              onChanged: (v) => ref
                  .read(orderDiscountProvider.notifier)
                  .set(double.tryParse(v.trim()) ?? 0),
            ),
            if (orderStatus == PriceOverrideStatus.needed)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Wrap(
                  spacing: 4,
                  children: [
                    const Text(
                      'Discounts need approval.',
                      style: TextStyle(fontSize: 12, color: Color(0xFFFBBF24)),
                    ),
                    InkWell(
                      onTap: () => showPriceOverrideDialog(
                        context,
                        orderAmount: orderDiscount.floorToDouble(),
                      ),
                      child: Text(
                        'Request approval',
                        style: TextStyle(
                          fontSize: 12,
                          color: theme.colorScheme.primary,
                          decoration: TextDecoration.underline,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            if (orderStatus == PriceOverrideStatus.pending)
              const Padding(
                padding: EdgeInsets.only(top: 6),
                child: Text(
                  'Awaiting approval. It will unlock here once approved.',
                  style: TextStyle(fontSize: 12, color: Color(0xFFFBBF24)),
                ),
              ),
            if (orderStatus == PriceOverrideStatus.approved)
              const Padding(
                padding: EdgeInsets.only(top: 6),
                child: Text(
                  'Discount approved.',
                  style: TextStyle(fontSize: 12, color: Color(0xFF34D399)),
                ),
              ),
            const SizedBox(height: 14),
            Text(
              'Payment Method',
              style: theme.textTheme.labelLarge?.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 6),
            DropdownButtonFormField<String>(
              initialValue:
                  availableMethods.any((m) => m.$1 == _method)
                      ? _method
                      : 'cash',
              isDense: true,
              items: [
                for (final m in availableMethods)
                  DropdownMenuItem(value: m.$1, child: Text(m.$2)),
              ],
              onChanged: (v) {
                if (v == null) return;
                setState(() {
                  _method = v;
                  _amountTendered = 0;
                  _tenderCtrl.clear();
                  _confirmed = v == 'cash' || v == 'credit';
                  _refCtrl.clear();
                });
              },
            ),
            const SizedBox(height: 14),
          ],
          if (showPaymentControls && needsExternalConfirmation) ...[
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFFFEF3C7).withValues(alpha: 0.08),
                border: Border.all(
                  color: const Color(0xFFFBBF24).withValues(alpha: 0.4),
                ),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Payment reference',
                    style: theme.textTheme.labelLarge?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 6),
                  TextField(
                    controller: _refCtrl,
                    maxLength: 120,
                    decoration: const InputDecoration(
                      hintText: 'M-Pesa code, card slip, cheque number…',
                      isDense: true,
                      counterText: '',
                    ),
                    onChanged: (_) => setState(() {}),
                  ),
                  CheckboxListTile(
                    value: _confirmed,
                    onChanged: (v) => setState(() => _confirmed = v ?? false),
                    controlAffinity: ListTileControlAffinity.leading,
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                    title: const Text(
                      'I confirm this payment has been received and verified.',
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
          ],
          if (isSale && isCash) ...[
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: theme.colorScheme.surfaceContainerLow.withValues(
                  alpha: 0.65,
                ),
                border: Border.all(
                  color: theme.colorScheme.outlineVariant.withValues(
                    alpha: 0.7,
                  ),
                ),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Amount Tendered',
                    style: theme.textTheme.labelLarge?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 6),
                  TextField(
                    controller: _tenderCtrl,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    style: theme.textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                    decoration: InputDecoration(
                      hintText: '0.00',
                      isDense: true,
                      suffixIcon: IconButton(
                        tooltip: 'Open numpad',
                        icon: const Icon(Icons.dialpad_outlined, size: 18),
                        onPressed: () => _showNumpad(context, total),
                      ),
                    ),
                    onChanged: (v) {
                      setState(() {
                        _amountTendered = double.tryParse(v.trim()) ?? 0;
                      });
                    },
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          onPressed: total > 0
                              ? () => _setAmountTendered(total)
                              : null,
                          style: OutlinedButton.styleFrom(
                            minimumSize: const Size(0, 36),
                            padding: EdgeInsets.zero,
                          ),
                          child: const Text(
                            'Exact',
                            style: TextStyle(fontSize: 12),
                          ),
                        ),
                      ),
                      for (final amount in const [1000.0, 2000.0, 5000.0]) ...[
                        const SizedBox(width: 6),
                        Expanded(
                          child: OutlinedButton(
                            onPressed: () => _setAmountTendered(amount),
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size(0, 36),
                              padding: EdgeInsets.zero,
                            ),
                            child: Text(
                              amount.toInt().toString(),
                              style: const TextStyle(fontSize: 12),
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                  if (_amountTendered > 0) ...[
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: theme.colorScheme.surface,
                        border: Border.all(
                          color: theme.colorScheme.outlineVariant.withValues(
                            alpha: 0.6,
                          ),
                        ),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                'Change Due',
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: theme.colorScheme.onSurfaceVariant,
                                ),
                              ),
                              Text(
                                'KSh ${_changeFor(total).toStringAsFixed(2)}',
                                style: theme.textTheme.titleMedium?.copyWith(
                                  color: _amountTendered < total
                                      ? theme.colorScheme.error
                                      : const Color(0xFF34D399),
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                          if (_amountTendered < total) ...[
                            const SizedBox(height: 2),
                            Text(
                              'Insufficient amount tendered',
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: theme.colorScheme.error,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 14),
          ],
          // Notes shown in Draft/Quote mode (matches web POS)
          if (!isSale) ...[
            Text(
              'Notes (Optional)',
              style: theme.textTheme.labelMedium?.copyWith(
                color: const Color(0xFF6EE7B7),
              ),
            ),
            const SizedBox(height: 6),
            TextField(
              controller: _noteCtrl,
              maxLines: 2,
              decoration: const InputDecoration(
                hintText: 'Add sale notes...',
                isDense: true,
              ),
            ),
            const SizedBox(height: 14),
          ],
          if (canConvert) ...[
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: theme.colorScheme.surfaceContainerLow.withValues(
                  alpha: 0.65,
                ),
                border: Border.all(
                  color: theme.colorScheme.outlineVariant.withValues(
                    alpha: 0.7,
                  ),
                ),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Amount received (KSh)',
                    style: theme.textTheme.labelMedium?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 6),
                  TextField(
                    controller: _tenderCtrl,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: const InputDecoration(
                      hintText: '0',
                      isDense: true,
                    ),
                    onChanged: (v) => setState(
                      () => _amountTendered = (double.tryParse(v.trim()) ?? 0)
                          .clamp(0, double.infinity),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Outstanding balance and any change are calculated automatically.',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
          ],
          // Primary action button based on docMode
          if (isSale)
            FilledButton.icon(
              icon: checkoutStatus == CheckoutStatus.loading
                  ? const SizedBox(
                      height: 18,
                      width: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.check_circle_outline),
              label: Text(
                checkoutStatus == CheckoutStatus.loading
                    ? 'Processing...'
                    : 'Complete Sale',
              ),
              style: FilledButton.styleFrom(
                minimumSize: const Size(0, 54),
                textStyle: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                ),
              ),
              onPressed: (cart.isEmpty ||
                      checkoutStatus == CheckoutStatus.loading ||
                      !canPay ||
                      orderStatus == PriceOverrideStatus.needed ||
                      orderStatus == PriceOverrideStatus.pending)
                  ? null
                  : () => _checkout(total, preview),
            )
          else ...[
            FilledButton.icon(
              icon: checkoutStatus == CheckoutStatus.loading
                  ? const SizedBox(
                      height: 18,
                      width: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.description_outlined),
              label: Text(
                checkoutStatus == CheckoutStatus.loading
                    ? 'Saving...'
                    : 'Save ${docMode == PosDocMode.draft ? 'Draft' : 'Quote'}',
              ),
              style: FilledButton.styleFrom(
                minimumSize: const Size(0, 54),
                backgroundColor: const Color(0xFF2563EB),
                foregroundColor: Colors.white,
                textStyle: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                ),
              ),
              onPressed: (cart.isEmpty ||
                      checkoutStatus == CheckoutStatus.loading)
                  ? null
                  : () => _saveDocument(docMode),
            ),
            if (canConvert) ...[
              const SizedBox(height: 10),
              OutlinedButton.icon(
                icon: const Icon(Icons.receipt_long_outlined, size: 18),
                label: const Text('Convert to Invoice'),
                style: OutlinedButton.styleFrom(minimumSize: const Size(0, 48)),
                onPressed: (cart.isEmpty ||
                        checkoutStatus == CheckoutStatus.loading ||
                        (_amountTendered > 0 &&
                            needsExternalConfirmation &&
                            (!_confirmed || _refCtrl.text.trim().isEmpty)))
                    ? null
                    : () => _convertDocument(total),
              ),
            ],
          ],
          const SizedBox(height: 10),
          Text(
            canConvert
                ? 'F9: Convert to Invoice • F4: Clear Cart • ESC: Focus Search'
                : 'F4: Clear Cart • ESC: Focus Search',
            textAlign: TextAlign.center,
            style: theme.textTheme.labelSmall?.copyWith(
              color: const Color(0xFF34D399),
            ),
          ),
        ],
      ),
    );
  }

  void _showNumpad(BuildContext context, double total) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      constraints: const BoxConstraints(maxWidth: 420),
      builder: (_) => Numpad(
        initialValue: total,
        onConfirm: (value) {
          _setAmountTendered(value);
          Navigator.pop(context);
        },
      ),
    );
  }
}

// ── Sale success dialog (matches web POSSaleSuccess) ──────────────────────────

class _SaleSuccessDialog extends StatelessWidget {
  final CheckoutResult result;
  final List<CartItem> items;
  final SalePreview preview;
  final String? customerName;

  const _SaleSuccessDialog({
    required this.result,
    required this.items,
    required this.preview,
    this.customerName,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final total = result.total ?? preview.total;
    final subtotal = result.subtotal ?? preview.subtotal;
    final discount = result.discount ?? preview.discount;
    final tax = result.tax ?? preview.tax;
    final paid = result.amountPaid ?? total;
    final change = result.change ?? (paid > total ? paid - total : 0);

    return Dialog(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 460),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  const CircleAvatar(
                    backgroundColor: Color(0xFF064E3B),
                    child: Icon(Icons.check, color: Color(0xFF34D399)),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Sale Complete',
                          style: theme.textTheme.titleLarge?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        if (result.invoiceNo != null)
                          Text(
                            'Invoice ${result.invoiceNo}',
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: colors.onSurfaceVariant,
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              if (customerName != null) ...[
                Text(
                  'Customer: $customerName',
                  style: theme.textTheme.bodyMedium?.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 8),
              ],
              Container(
                constraints: const BoxConstraints(maxHeight: 180),
                decoration: BoxDecoration(
                  color: colors.surfaceContainerLow,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: colors.outlineVariant),
                ),
                child: ListView.separated(
                  shrinkWrap: true,
                  padding: const EdgeInsets.all(10),
                  itemCount: items.length,
                  separatorBuilder: (_, _) => const Divider(height: 12),
                  itemBuilder: (_, i) {
                    final item = items[i];
                    return Row(
                      children: [
                        Expanded(
                          child: Text(
                            '${item.qty}x ${item.product.name}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        Text(
                          'KSh ${item.lineTotal.toStringAsFixed(2)}',
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                      ],
                    );
                  },
                ),
              ),
              const SizedBox(height: 12),
              _SummaryRow('Subtotal', subtotal),
              const SizedBox(height: 4),
              _SummaryRow('VAT', tax),
              if (discount > 0) ...[
                const SizedBox(height: 4),
                _SummaryRow('Discount', discount, negative: true),
              ],
              const Divider(height: 16),
              _SummaryRow('Total', total, bold: true),
              const SizedBox(height: 4),
              _SummaryRow('Paid (${result.paymentMethod ?? 'cash'})', paid),
              if (result.paymentReference != null &&
                  result.paymentReference!.isNotEmpty) ...[
                const SizedBox(height: 4),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('Reference'),
                    Text(
                      result.paymentReference!,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                  ],
                ),
              ],
              if (result.paymentMethod == 'cash') ...[
                const SizedBox(height: 4),
                _SummaryRow('Change Due', change, bold: true),
              ],
              const SizedBox(height: 16),
              FilledButton.icon(
                icon: const Icon(Icons.add_shopping_cart),
                label: const Text('New Sale'),
                onPressed: () => Navigator.pop(context),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ── Cart table ────────────────────────────────────────────────────────────────

const double _skuW = 110;
const double _qtyW = 130;
const double _priceW = 90;
const double _discW = 80;
const double _totalW = 100;
const double _actW = 48;

class _CartItems extends StatelessWidget {
  final List<CartItem> cart;
  final ScrollController? controller;
  final bool editablePrice;

  const _CartItems({
    required this.cart,
    this.controller,
    this.editablePrice = false,
  });

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final wide = constraints.maxWidth >= 640;
        return Column(
          children: [
            if (wide) const _CartHeaderRow(),
            Expanded(
              child: ListView.separated(
                controller: controller,
                padding: const EdgeInsets.symmetric(vertical: 4),
                itemCount: cart.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (ctx, i) => wide
                    ? _CartRow(item: cart[i], editablePrice: editablePrice)
                    : _CartItemTile(item: cart[i]),
              ),
            ),
          ],
        );
      },
    );
  }
}

class _CartHeaderRow extends StatelessWidget {
  const _CartHeaderRow();

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final style = theme.textTheme.labelMedium?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
      fontWeight: FontWeight.w700,
    );
    Widget cell(String text, double width, TextAlign align) =>
        SizedBox(width: width, child: Text(text, style: style, textAlign: align));

    return Container(
      color: theme.colorScheme.surfaceContainerLow,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      child: Row(
        children: [
          cell('Item Code', _skuW, TextAlign.left),
          Expanded(child: Text('Name', style: style)),
          cell('Qty', _qtyW, TextAlign.center),
          cell('Price', _priceW, TextAlign.right),
          cell('Discount', _discW, TextAlign.center),
          cell('Total', _totalW, TextAlign.right),
          cell('Action', _actW, TextAlign.center),
        ],
      ),
    );
  }
}

class _CartRow extends ConsumerWidget {
  final CartItem item;
  final bool editablePrice;
  const _CartRow({required this.item, this.editablePrice = false});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final notifier = ref.read(cartProvider.notifier);
    final hasDiscount = item.discount > 0;
    final canOverride = ref.watch(
      authControllerProvider.select(
        (s) => s.user?.can('sales.price.override') ?? false,
      ),
    );
    final overrides = ref.watch(myOverridesProvider);
    final status = priceStatusFor(
      canOverridePrice: canOverride,
      overrides: overrides,
      item: item,
    );

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      child: Row(
        children: [
          SizedBox(
            width: _skuW,
            child: Text(
              item.product.sku,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.bodySmall?.copyWith(
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          Expanded(
            child: Text(
              item.product.name,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.bodyMedium?.copyWith(
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
          SizedBox(width: _qtyW, child: _QtyStepper(item: item)),
          SizedBox(
            width: _priceW,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              mainAxisSize: MainAxisSize.min,
              children: [
                editablePrice
                    ? _InlinePriceField(
                        value: item.unitPrice,
                        onChanged: (v) =>
                            notifier.updatePrice(item.product.id, v),
                      )
                    : Text(
                        item.unitPrice.toStringAsFixed(0),
                        textAlign: TextAlign.right,
                        style: theme.textTheme.bodyMedium,
                      ),
                if (status != PriceOverrideStatus.none)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: status == PriceOverrideStatus.needed
                        ? InkWell(
                            onTap: () =>
                                showPriceOverrideDialog(context, item: item),
                            child: Text(
                              'needs approval',
                              textAlign: TextAlign.right,
                              style: TextStyle(
                                fontSize: 10,
                                color: theme.colorScheme.primary,
                                decoration: TextDecoration.underline,
                              ),
                            ),
                          )
                        : Text(
                            status == PriceOverrideStatus.approved
                                ? 'List ${item.product.price.toStringAsFixed(0)} · ok'
                                : 'awaiting',
                            textAlign: TextAlign.right,
                            style: TextStyle(
                              fontSize: 10,
                              color: status == PriceOverrideStatus.approved
                                  ? const Color(0xFF34D399)
                                  : const Color(0xFFFBBF24),
                            ),
                          ),
                  ),
              ],
            ),
          ),
          SizedBox(
            width: _discW,
            child: TextButton(
              onPressed: () => _editDiscount(context, notifier, item),
              style: TextButton.styleFrom(
                minimumSize: const Size(0, 32),
                padding: EdgeInsets.zero,
              ),
              child: Text(
                hasDiscount ? item.discount.toStringAsFixed(0) : '0',
                style: TextStyle(
                  color: hasDiscount
                      ? const Color(0xFF34D399)
                      : theme.colorScheme.onSurfaceVariant,
                  fontWeight: hasDiscount ? FontWeight.w600 : null,
                ),
              ),
            ),
          ),
          SizedBox(
            width: _totalW,
            child: Text(
              item.lineTotal.toStringAsFixed(0),
              textAlign: TextAlign.right,
              style: theme.textTheme.bodyMedium?.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          SizedBox(
            width: _actW,
            child: IconButton(
              tooltip: 'Remove',
              icon: const Icon(Icons.delete_outline, size: 20),
              color: theme.colorScheme.error,
              onPressed: () => notifier.removeProduct(item.product.id),
            ),
          ),
        ],
      ),
    );
  }
}

class _InlinePriceField extends StatefulWidget {
  final double value;
  final ValueChanged<double> onChanged;
  const _InlinePriceField({required this.value, required this.onChanged});

  @override
  State<_InlinePriceField> createState() => _InlinePriceFieldState();
}

class _InlinePriceFieldState extends State<_InlinePriceField> {
  late final TextEditingController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = TextEditingController(text: widget.value.toStringAsFixed(0));
  }

  @override
  void didUpdateWidget(covariant _InlinePriceField oldWidget) {
    super.didUpdateWidget(oldWidget);
    final parsed = double.tryParse(_ctrl.text.trim());
    if (oldWidget.value != widget.value && parsed != widget.value) {
      _ctrl.text = widget.value.toStringAsFixed(0);
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 32,
      child: TextField(
        controller: _ctrl,
        textAlign: TextAlign.right,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        decoration: const InputDecoration(
          isDense: true,
          contentPadding: EdgeInsets.symmetric(horizontal: 6, vertical: 6),
        ),
        onChanged: (v) {
          final n = double.tryParse(v.trim());
          if (n != null && n >= 0) widget.onChanged(n);
        },
      ),
    );
  }
}

class _QtyStepper extends ConsumerWidget {
  final CartItem item;
  const _QtyStepper({required this.item});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final notifier = ref.read(cartProvider.notifier);
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        IconButton(
          icon: const Icon(Icons.remove, size: 18),
          onPressed: () => notifier.updateQty(item.product.id, item.qty - 1),
          visualDensity: VisualDensity.compact,
        ),
        SizedBox(
          width: 32,
          child: Text(
            '${item.qty}',
            textAlign: TextAlign.center,
            style: Theme.of(context).textTheme.bodyMedium,
          ),
        ),
        IconButton(
          icon: const Icon(Icons.add, size: 18),
          onPressed: () {
            if (item.qty + 1 > item.product.stockQty) {
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(content: Text('Insufficient inventory')),
              );
              return;
            }
            notifier.updateQty(item.product.id, item.qty + 1);
          },
          visualDensity: VisualDensity.compact,
        ),
      ],
    );
  }
}

class _CartItemTile extends ConsumerWidget {
  final CartItem item;
  const _CartItemTile({required this.item});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final notifier = ref.read(cartProvider.notifier);
    final colors = Theme.of(context).colorScheme;

    return ListTile(
      dense: true,
      onTap: () => _editDiscount(context, notifier, item),
      title: Text(
        item.product.name,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
      ),
      subtitle: Text(
        item.discount > 0
            ? 'KSh ${item.unitPrice.toStringAsFixed(2)}  •  Discount ${item.discount.toStringAsFixed(0)}'
            : 'KSh ${item.unitPrice.toStringAsFixed(2)}',
      ),
      leading: _QtyStepper(item: item),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            'KSh ${item.lineTotal.toStringAsFixed(2)}',
            style: const TextStyle(fontWeight: FontWeight.w500),
          ),
          IconButton(
            tooltip: 'Remove',
            icon: const Icon(Icons.delete_outline, size: 20),
            color: colors.error,
            onPressed: () => notifier.removeProduct(item.product.id),
          ),
        ],
      ),
    );
  }
}

Future<void> _editDiscount(
  BuildContext context,
  CartNotifier notifier,
  CartItem item,
) async {
  final result = await showDialog<(double, double)>(
    context: context,
    builder: (_) => _DiscountDialog(item: item),
  );
  if (result != null) {
    notifier.setDiscount(item.product.id, result.$1, percent: result.$2);
  }
}

class _DiscountDialog extends StatefulWidget {
  final CartItem item;
  const _DiscountDialog({required this.item});

  @override
  State<_DiscountDialog> createState() => _DiscountDialogState();
}

class _DiscountDialogState extends State<_DiscountDialog> {
  late final TextEditingController _ctrl;
  bool _percent = true;

  @override
  void initState() {
    super.initState();
    final p = widget.item.discountPercent;
    _ctrl = TextEditingController(text: p > 0 ? p.toStringAsFixed(2) : '');
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  (double, double) get _computed {
    final value = double.tryParse(_ctrl.text.trim()) ?? 0;
    final gross = widget.item.lineGross;
    if (_percent) {
      final pct = value < 0 ? 0.0 : (value > 100 ? 100.0 : value);
      final amt = (gross * pct / 100).floorToDouble();
      return (amt, pct);
    } else {
      final amt = value < 0
          ? 0.0
          : (value.floorToDouble() > gross ? gross : value.floorToDouble());
      final pct = gross > 0 ? (amt / gross) * 100 : 0.0;
      return (amt, pct);
    }
  }

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    final (amount, _) = _computed;
    return AlertDialog(
      title: Text('Apply Discount to ${item.product.name}'),
      content: SizedBox(
        width: 340,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                ChoiceChip(
                  label: const Text('Percentage'),
                  selected: _percent,
                  onSelected: (_) => setState(() => _percent = true),
                ),
                const SizedBox(width: 8),
                ChoiceChip(
                  label: const Text('Fixed amount'),
                  selected: !_percent,
                  onSelected: (_) => setState(() => _percent = false),
                ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _ctrl,
              autofocus: true,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
              ),
              decoration: InputDecoration(
                labelText: _percent ? 'Percent (0-100)' : 'Amount (KSh)',
              ),
              onChanged: (_) => setState(() {}),
              onSubmitted: (_) => Navigator.pop(context, _computed),
            ),
            const SizedBox(height: 12),
            Text('Line total: KSh ${item.lineGross.toStringAsFixed(2)}'),
            Text(
              'After discount: KSh ${(item.lineGross - amount).toStringAsFixed(2)}',
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        if (item.discount > 0)
          TextButton(
            onPressed: () => Navigator.pop(context, (0.0, 0.0)),
            child: const Text('Remove'),
          ),
        FilledButton(
          onPressed: () => Navigator.pop(context, _computed),
          child: const Text('Apply Discount'),
        ),
      ],
    );
  }
}

// ── Helper widgets ────────────────────────────────────────────────────────────

class _SummaryRow extends StatelessWidget {
  final String label;
  final double amount;
  final bool bold;
  final bool negative;

  const _SummaryRow(
    this.label,
    this.amount, {
    this.bold = false,
    this.negative = false,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final labelStyle = bold
        ? theme.textTheme.bodyLarge?.copyWith(fontWeight: FontWeight.w700)
        : theme.textTheme.bodyMedium?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          );
    final amountStyle = bold
        ? theme.textTheme.titleLarge?.copyWith(
            color: theme.colorScheme.primary,
            fontWeight: FontWeight.w700,
          )
        : theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600);
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: labelStyle),
        Text(
          '${negative ? '-' : ''}KSh ${amount.toStringAsFixed(2)}',
          style: amountStyle,
        ),
      ],
    );
  }
}
