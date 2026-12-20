import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/config.dart';
import '../../models/product.dart';
import '../../widgets/app_shell.dart';
import '../products/product_search.dart';
import 'quotation_controller.dart';

class QuotationEditorScreen extends ConsumerStatefulWidget {
  /// Null when creating a new quotation.
  final String? quotationId;

  const QuotationEditorScreen({super.key, this.quotationId});

  @override
  ConsumerState<QuotationEditorScreen> createState() =>
      _QuotationEditorScreenState();
}

class _QuotationEditorScreenState
    extends ConsumerState<QuotationEditorScreen> {
  final _customerCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();
  final List<_Line> _lines = [];

  bool _loadingExisting = false;
  String? _status; // status of the quotation being edited
  String? _localError;

  bool get _isEditing => widget.quotationId != null;

  /// The backend only lets active quotations be changed.
  bool get _readOnly => _isEditing && _status != null && _status != 'active';

  @override
  void initState() {
    super.initState();
    if (_isEditing) {
      _loadingExisting = true;
      WidgetsBinding.instance.addPostFrameCallback((_) async {
        await ref
            .read(quotationControllerProvider.notifier)
            .selectQuotation(widget.quotationId!);
        if (!mounted) return;
        _populateFromSelected();
      });
    }
  }

  void _populateFromSelected() {
    final q = ref.read(quotationControllerProvider).selected;
    if (q == null) {
      // Loading failed; the controller's error message is shown on screen.
      setState(() => _loadingExisting = false);
      return;
    }
    setState(() {
      _loadingExisting = false;
      _status = q.status;
      _customerCtrl.text = q.customerName ?? '';
      _notesCtrl.text = q.notes ?? '';
      _lines
        ..clear()
        ..addAll(
          q.items.map(
            (i) => _Line(
              productId: i.productId,
              name: i.name,
              unitPrice: i.unitPrice,
              qty: i.qty,
            ),
          ),
        );
    });
  }

  @override
  void dispose() {
    _customerCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  double get _subtotal =>
      _lines.fold(0, (sum, l) => sum + l.unitPrice * l.qty);

  Future<void> _addProduct() async {
    final product = await showModalBottomSheet<Product>(
      context: context,
      isScrollControlled: true,
      builder: (_) => const _ProductPickerSheet(),
    );
    if (product == null || !mounted) return;

    setState(() {
      _localError = null;
      final i = _lines.indexWhere((l) => l.productId == product.id);
      if (i >= 0) {
        _lines[i] = _lines[i].copyWith(qty: _lines[i].qty + 1);
      } else {
        _lines.add(_Line(
          productId: product.id,
          name: product.name,
          unitPrice: product.price,
          qty: 1,
        ));
      }
    });
  }

  void _changeQty(int index, int delta) {
    setState(() {
      final qty = _lines[index].qty + delta;
      if (qty <= 0) {
        _lines.removeAt(index);
      } else {
        _lines[index] = _lines[index].copyWith(qty: qty);
      }
    });
  }

  Future<void> _save() async {
    if (_lines.isEmpty) {
      setState(() => _localError = 'Add at least one item');
      return;
    }
    setState(() => _localError = null);

    // The server prices each line from the product record, so only the
    // product and quantity matter; unit_price is sent for reference.
    final payload = {
      'customer_name': _customerCtrl.text.trim(),
      'notes': _notesCtrl.text.trim(),
      'items': _lines
          .map((l) => {
                'product_id': l.productId,
                'qty': l.qty,
                'unit_price': l.unitPrice,
              })
          .toList(),
    };

    final controller = ref.read(quotationControllerProvider.notifier);
    final ok = _isEditing
        ? await controller.updateQuotation(widget.quotationId!, payload)
        : await controller.createQuotation(payload);

    if (ok && mounted) context.pop();
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(quotationControllerProvider);
    final saving = state.status == QuotationStatus.loading && !_loadingExisting;
    final canSave = !saving && !_readOnly;
    final error = _localError ?? state.errorMessage;
    final symbol = AppConfig.currencySymbol;

    return AppShell(
      title: _isEditing ? 'Edit Quotation' : 'New Quotation',
      actions: [
        IconButton(
          icon: const Icon(Icons.save),
          tooltip: 'Save',
          onPressed: canSave ? _save : null,
        ),
      ],
      child: _loadingExisting
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (_readOnly)
                    Card(
                      color: Theme.of(context).colorScheme.surfaceContainerHighest,
                      child: const Padding(
                        padding: EdgeInsets.all(12),
                        child: Text(
                          'Only active quotations can be edited. '
                          'This one is read-only.',
                        ),
                      ),
                    ),

                  // Customer name
                  TextFormField(
                    controller: _customerCtrl,
                    enabled: !_readOnly,
                    decoration: const InputDecoration(
                      labelText: 'Customer Name (optional)',
                      prefixIcon: Icon(Icons.person_outline),
                    ),
                  ),
                  const SizedBox(height: 12),

                  // Notes
                  TextFormField(
                    controller: _notesCtrl,
                    enabled: !_readOnly,
                    decoration: const InputDecoration(
                      labelText: 'Notes',
                      prefixIcon: Icon(Icons.notes),
                    ),
                    maxLines: 2,
                  ),
                  const SizedBox(height: 20),

                  // Line items header
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text('Items',
                          style: Theme.of(context).textTheme.titleMedium),
                      if (!_readOnly)
                        TextButton.icon(
                          icon: const Icon(Icons.add),
                          label: const Text('Add Item'),
                          onPressed: _addProduct,
                        ),
                    ],
                  ),
                  const Divider(),

                  if (_lines.isEmpty)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 24),
                      child: Center(child: Text('No items yet')),
                    ),

                  // Line items
                  for (var i = 0; i < _lines.length; i++)
                    _LineRow(
                      key: ValueKey(_lines[i].productId),
                      line: _lines[i],
                      readOnly: _readOnly,
                      onIncrement: () => _changeQty(i, 1),
                      onDecrement: () => _changeQty(i, -1),
                      onRemove: () => setState(() => _lines.removeAt(i)),
                    ),
                  const Divider(),

                  // Subtotal
                  Align(
                    alignment: Alignment.centerRight,
                    child: Text(
                      'Subtotal: $symbol ${_subtotal.toStringAsFixed(AppConfig.currencyDecimalPlaces)}',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                  const SizedBox(height: 24),

                  // Error
                  if (error != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: Text(
                        error,
                        style: TextStyle(
                            color: Theme.of(context).colorScheme.error),
                      ),
                    ),

                  // Save button
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: canSave ? _save : null,
                      child: saving
                          ? const SizedBox(
                              height: 20,
                              width: 20,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Text('Save Quotation'),
                    ),
                  ),
                ],
              ),
            ),
    );
  }
}

// ── Data class ────────────────────────────────────────────────────────────────

class _Line {
  final String productId;
  final String name;
  final double unitPrice;
  final int qty;

  const _Line({
    required this.productId,
    required this.name,
    required this.unitPrice,
    required this.qty,
  });

  _Line copyWith({int? qty}) => _Line(
        productId: productId,
        name: name,
        unitPrice: unitPrice,
        qty: qty ?? this.qty,
      );

  double get lineTotal => unitPrice * qty;
}

// ── Line item row ─────────────────────────────────────────────────────────────

class _LineRow extends StatelessWidget {
  final _Line line;
  final bool readOnly;
  final VoidCallback onIncrement;
  final VoidCallback onDecrement;
  final VoidCallback onRemove;

  const _LineRow({
    super.key,
    required this.line,
    required this.readOnly,
    required this.onIncrement,
    required this.onDecrement,
    required this.onRemove,
  });

  @override
  Widget build(BuildContext context) {
    final symbol = AppConfig.currencySymbol;
    final dp = AppConfig.currencyDecimalPlaces;

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(line.name, maxLines: 2, overflow: TextOverflow.ellipsis),
                Text(
                  '$symbol ${line.unitPrice.toStringAsFixed(dp)} each',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
            ),
          ),
          if (readOnly)
            Text('× ${line.qty}')
          else ...[
            IconButton(
              icon: const Icon(Icons.remove_circle_outline, size: 20),
              visualDensity: VisualDensity.compact,
              onPressed: onDecrement,
            ),
            SizedBox(
              width: 28,
              child: Text('${line.qty}', textAlign: TextAlign.center),
            ),
            IconButton(
              icon: const Icon(Icons.add_circle_outline, size: 20),
              visualDensity: VisualDensity.compact,
              onPressed: onIncrement,
            ),
          ],
          SizedBox(
            width: 84,
            child: Text(
              '$symbol ${line.lineTotal.toStringAsFixed(dp)}',
              textAlign: TextAlign.right,
              style: const TextStyle(fontWeight: FontWeight.w500),
            ),
          ),
          if (!readOnly)
            IconButton(
              icon: const Icon(Icons.delete_outline, size: 20),
              color: Theme.of(context).colorScheme.error,
              visualDensity: VisualDensity.compact,
              onPressed: onRemove,
            ),
        ],
      ),
    );
  }
}

// ── Product picker ────────────────────────────────────────────────────────────

/// Bottom sheet that lists the catalogue (searchable) and returns the tapped
/// [Product].
class _ProductPickerSheet extends ConsumerStatefulWidget {
  const _ProductPickerSheet();

  @override
  ConsumerState<_ProductPickerSheet> createState() =>
      _ProductPickerSheetState();
}

class _ProductPickerSheetState extends ConsumerState<_ProductPickerSheet> {
  String _query = '';

  @override
  Widget build(BuildContext context) {
    final async = ref.watch(allProductsProvider);
    final symbol = AppConfig.currencySymbol;
    final dp = AppConfig.currencyDecimalPlaces;

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.8,
        maxChildSize: 0.95,
        builder: (context, scroll) => Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 16, 12, 8),
              child: TextField(
                decoration: const InputDecoration(
                  hintText: 'Search products…',
                  prefixIcon: Icon(Icons.search),
                  isDense: true,
                ),
                onChanged: (v) => setState(() => _query = v.toLowerCase().trim()),
              ),
            ),
            Expanded(
              child: async.when(
                loading: () => const Center(child: CircularProgressIndicator()),
                error: (_, _) => Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Text('Could not load products'),
                      const SizedBox(height: 8),
                      FilledButton.tonal(
                        onPressed: () => ref.invalidate(allProductsProvider),
                        child: const Text('Retry'),
                      ),
                    ],
                  ),
                ),
                data: (all) {
                  final products = _query.isEmpty
                      ? all
                      : all
                          .where((p) =>
                              p.name.toLowerCase().contains(_query) ||
                              p.sku.toLowerCase().contains(_query) ||
                              (p.barcode?.toLowerCase().contains(_query) ??
                                  false))
                          .toList();
                  if (products.isEmpty) {
                    return const Center(child: Text('No products found'));
                  }
                  return ListView.separated(
                    controller: scroll,
                    itemCount: products.length,
                    separatorBuilder: (_, _) => const Divider(height: 1),
                    itemBuilder: (context, i) {
                      final p = products[i];
                      return ListTile(
                        title: Text(p.name),
                        subtitle: Text(
                          '${p.sku}  ·  $symbol ${p.price.toStringAsFixed(dp)}'
                          '  ·  ${p.stockQty} in stock',
                        ),
                        onTap: () => Navigator.pop(context, p),
                      );
                    },
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}
