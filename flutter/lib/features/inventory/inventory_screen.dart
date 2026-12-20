import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'inventory_models.dart';

class InventoryScreen extends ConsumerStatefulWidget {
  const InventoryScreen({super.key});

  @override
  ConsumerState<InventoryScreen> createState() => _InventoryScreenState();
}

class _InventoryScreenState extends ConsumerState<InventoryScreen> {
  final _searchCtrl = TextEditingController();
  String _categoryFilter = 'all';
  static final _currency = NumberFormat.currency(
    symbol: 'KSh ',
    decimalDigits: 0,
  );

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _openAdjustDialog(InventoryRow item) async {
    final updated = await showDialog<bool>(
      context: context,
      builder: (_) => _AdjustStockDialog(item: item),
    );
    if (updated == true) {
      ref.invalidate(inventoryItemsProvider);
    }
  }

  @override
  Widget build(BuildContext context) {
    final inventoryAsync = ref.watch(inventoryItemsProvider);
    final colors = Theme.of(context).colorScheme;
    final query = _searchCtrl.text.trim().toLowerCase();

    return AppShell(
      title: 'Inventory',
      actions: [
        IconButton(
          tooltip: 'Refresh data',
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(inventoryItemsProvider),
        ),
        const SizedBox(width: 8),
      ],
      child: RefreshIndicator(
        onRefresh: () async => ref.invalidate(inventoryItemsProvider),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            // Header
            Text(
              'Inventory',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              'Review stock levels and manage products.',
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: colors.onSurfaceVariant,
                  ),
            ),
            const SizedBox(height: 18),

            inventoryAsync.when(
              loading: () => const Center(
                child: Padding(
                  padding: EdgeInsets.all(56),
                  child: CircularProgressIndicator(),
                ),
              ),
              error: (err, _) => Card(
                color: colors.errorContainer,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(
                    'Failed to load inventory: $err',
                    style: TextStyle(color: colors.onErrorContainer),
                  ),
                ),
              ),
              data: (allRows) {
                final summary = InventorySummary.fromRows(allRows);
                final effectiveCategory =
                    summary.categories.contains(_categoryFilter)
                        ? _categoryFilter
                        : 'all';

                final filtered = allRows.where((r) {
                  if (effectiveCategory != 'all' &&
                      r.category != effectiveCategory) {
                    return false;
                  }
                  if (query.isEmpty) return true;
                  return r.name.toLowerCase().contains(query) ||
                      r.sku.toLowerCase().contains(query) ||
                      r.category.toLowerCase().contains(query);
                }).toList();

                final attentionItems = allRows
                    .where((r) => r.status != StockStatus.inStock)
                    .toList();

                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    // Search and Category filter card (matching web page.tsx)
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Wrap(
                          spacing: 12,
                          runSpacing: 12,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            ConstrainedBox(
                              constraints: const BoxConstraints(
                                minWidth: 260,
                                maxWidth: 520,
                              ),
                              child: TextField(
                                controller: _searchCtrl,
                                onChanged: (_) => setState(() {}),
                                decoration: const InputDecoration(
                                  hintText: 'Search items by name or SKU...',
                                  prefixIcon: Icon(Icons.search),
                                ),
                              ),
                            ),
                            SizedBox(
                              width: 220,
                              child: DropdownButtonFormField<String>(
                                initialValue: effectiveCategory,
                                decoration: const InputDecoration(
                                  labelText: 'Category',
                                ),
                                items: [
                                  const DropdownMenuItem(
                                    value: 'all',
                                    child: Text('All Categories'),
                                  ),
                                  for (final c in summary.categories)
                                    DropdownMenuItem(value: c, child: Text(c)),
                                ],
                                onChanged: (v) => setState(
                                  () => _categoryFilter = v ?? 'all',
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 18),

                    // 4 KPI Cards (matching web kpi-cards.tsx)
                    LayoutBuilder(
                      builder: (context, constraints) {
                        final cols = constraints.maxWidth >= 900
                            ? 4
                            : constraints.maxWidth >= 520
                                ? 2
                                : 1;
                        const spacing = 14.0;
                        final width =
                            (constraints.maxWidth - spacing * (cols - 1)) /
                                cols;
                        return Wrap(
                          spacing: spacing,
                          runSpacing: spacing,
                          children: [
                            _InventoryKpiCard(
                              width: width,
                              title: 'Total Items',
                              value: NumberFormat.decimalPattern()
                                  .format(summary.totalItems),
                              icon: Icons.inventory_2_outlined,
                            ),
                            _InventoryKpiCard(
                              width: width,
                              title: 'Low Stock Alerts',
                              value: '${summary.lowStockCount}',
                              icon: Icons.warning_amber_outlined,
                              warning: summary.lowStockCount > 0,
                            ),
                            _InventoryKpiCard(
                              width: width,
                              title: 'Reserved',
                              value: summary.reservedTotal.toStringAsFixed(0),
                              icon: Icons.local_shipping_outlined,
                            ),
                            _InventoryKpiCard(
                              width: width,
                              title: 'Total Inventory Value',
                              value: _currency.format(summary.totalValue),
                              icon: Icons.payments_outlined,
                            ),
                          ],
                        );
                      },
                    ),
                    const SizedBox(height: 20),

                    // Main Inventory Table (matching web inventory-table.tsx)
                    AppDataTable<InventoryRow>(
                      rows: filtered,
                      emptyIcon: Icons.inventory_2_outlined,
                      emptyMessage: 'No inventory items match your filters.',
                      columns: [
                        AppTableColumn<InventoryRow>(
                          label: 'Item',
                          sortKey: (r) => r.name.toLowerCase(),
                          cellBuilder: (r) => Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Container(
                                width: 32,
                                height: 32,
                                decoration: BoxDecoration(
                                  color: colors.surfaceContainerLow,
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Icon(
                                  Icons.inventory_2_outlined,
                                  size: 16,
                                  color: colors.onSurfaceVariant,
                                ),
                              ),
                              const SizedBox(width: 10),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Text(
                                    r.name,
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                  Text(
                                    r.sku,
                                    style: Theme.of(context)
                                        .textTheme
                                        .labelSmall
                                        ?.copyWith(
                                          fontFamily: 'monospace',
                                          color: colors.onSurfaceVariant,
                                        ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                        AppTableColumn<InventoryRow>(
                          label: 'Category',
                          cellBuilder: (r) => Text(
                            r.category,
                            style: TextStyle(color: colors.onSurfaceVariant),
                          ),
                        ),
                        AppTableColumn<InventoryRow>(
                          label: 'Stock Level',
                          sortKey: (r) => r.currentStock,
                          cellBuilder: (r) {
                            final pct = (r.maxStock > 0
                                    ? r.currentStock / r.maxStock
                                    : 0.0)
                                .clamp(0.0, 1.0);
                            final barColor = switch (r.status) {
                              StockStatus.outOfStock => const Color(0xFFF43F5E),
                              StockStatus.lowStock => const Color(0xFFF59E0B),
                              StockStatus.inStock => pct <= 0.3
                                  ? const Color(0xFFF59E0B)
                                  : pct <= 0.6
                                      ? const Color(0xFF3B82F6)
                                      : const Color(0xFF10B981),
                            };
                            return SizedBox(
                              width: 140,
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Row(
                                    mainAxisAlignment:
                                        MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        '${r.currentStock.toStringAsFixed(r.currentStock == r.currentStock.roundToDouble() ? 0 : 1)} ${r.unit}',
                                        style: const TextStyle(fontSize: 12),
                                      ),
                                      Text(
                                        'Min: ${r.minStock.toStringAsFixed(0)}',
                                        style: TextStyle(
                                          fontSize: 11,
                                          color: colors.onSurfaceVariant,
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 5),
                                  ClipRRect(
                                    borderRadius: BorderRadius.circular(999),
                                    child: LinearProgressIndicator(
                                      value: pct,
                                      minHeight: 6,
                                      color: barColor,
                                      backgroundColor:
                                          colors.surfaceContainerLow,
                                    ),
                                  ),
                                ],
                              ),
                            );
                          },
                        ),
                        AppTableColumn<InventoryRow>(
                          label: 'Price',
                          sortKey: (r) => r.sellingPrice,
                          cellBuilder: (r) => Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Text(
                                _currency.format(r.sellingPrice),
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              Text(
                                'Cost: ${_currency.format(r.costPrice)}',
                                style: Theme.of(context)
                                    .textTheme
                                    .labelSmall
                                    ?.copyWith(color: colors.onSurfaceVariant),
                              ),
                            ],
                          ),
                        ),
                        AppTableColumn<InventoryRow>(
                          label: 'Status',
                          cellBuilder: (r) => _StockStatusBadge(status: r.status),
                        ),
                        AppTableColumn<InventoryRow>(
                          label: 'Branch',
                          cellBuilder: (r) => Text(
                            r.branchLabel,
                            style: TextStyle(color: colors.onSurfaceVariant),
                          ),
                        ),
                        AppTableColumn<InventoryRow>(
                          label: 'Actions',
                          cellBuilder: (r) => IconButton(
                            tooltip: 'Adjust stock',
                            icon: const Icon(Icons.tune, size: 18),
                            onPressed: () => _openAdjustDialog(r),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 20),

                    // Collapsible Inventory insights (matching web <details>)
                    if (allRows.isNotEmpty)
                      Card(
                        clipBehavior: Clip.antiAlias,
                        child: ExpansionTile(
                          title: Row(
                            children: [
                              const Text(
                                'Inventory insights',
                                style: TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              if (attentionItems.isNotEmpty) ...[
                                const SizedBox(width: 10),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: colors.surfaceContainerLow,
                                    borderRadius: BorderRadius.circular(999),
                                  ),
                                  child: Text(
                                    '${attentionItems.length} need attention',
                                    style: Theme.of(context)
                                        .textTheme
                                        .labelSmall
                                        ?.copyWith(
                                          color: colors.onSurfaceVariant,
                                        ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                          childrenPadding:
                              const EdgeInsets.fromLTRB(16, 0, 16, 16),
                          children: [
                            if (attentionItems.isEmpty)
                              Padding(
                                padding: const EdgeInsets.all(16),
                                child: Text(
                                  'All items are currently in stock.',
                                  style:
                                      TextStyle(color: colors.onSurfaceVariant),
                                ),
                              )
                            else
                              for (final item in attentionItems.take(8))
                                ListTile(
                                  dense: true,
                                  contentPadding: EdgeInsets.zero,
                                  title: Text(item.name),
                                  subtitle: Text(
                                    '${item.sku} • ${item.currentStock.toStringAsFixed(0)} ${item.unit} remaining (min ${item.minStock.toStringAsFixed(0)})',
                                  ),
                                  trailing:
                                      _StockStatusBadge(status: item.status),
                                  onTap: () => _openAdjustDialog(item),
                                ),
                          ],
                        ),
                      ),
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}

class _InventoryKpiCard extends StatelessWidget {
  final double width;
  final String title;
  final String value;
  final IconData icon;
  final bool warning;

  const _InventoryKpiCard({
    required this.width,
    required this.title,
    required this.value,
    required this.icon,
    this.warning = false,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final accent = warning ? const Color(0xFFF59E0B) : colors.primary;
    return SizedBox(
      width: width,
      child: Card(
        shape: warning
            ? RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
                side: BorderSide(
                  color: const Color(0xFFF59E0B).withValues(alpha: 0.45),
                ),
              )
            : null,
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Text(
                      title,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                            color: colors.onSurfaceVariant,
                            fontWeight: FontWeight.w600,
                          ),
                    ),
                  ),
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      color: accent.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Icon(icon, size: 18, color: accent),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                value,
                style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _StockStatusBadge extends StatelessWidget {
  final StockStatus status;

  const _StockStatusBadge({required this.status});

  @override
  Widget build(BuildContext context) {
    final (label, bg, fg) = switch (status) {
      StockStatus.inStock => (
          'In Stock',
          const Color(0xFF14532D),
          const Color(0xFF86EFAC),
        ),
      StockStatus.lowStock => (
          'Low Stock',
          const Color(0xFF78350F),
          const Color(0xFFFCD34D),
        ),
      StockStatus.outOfStock => (
          'Out of Stock',
          const Color(0xFF7F1D1D),
          const Color(0xFFFCA5A5),
        ),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: TextStyle(color: fg, fontSize: 11, fontWeight: FontWeight.w600),
      ),
    );
  }
}

class _AdjustStockDialog extends ConsumerStatefulWidget {
  final InventoryRow item;

  const _AdjustStockDialog({required this.item});

  @override
  ConsumerState<_AdjustStockDialog> createState() => _AdjustStockDialogState();
}

class _AdjustStockDialogState extends ConsumerState<_AdjustStockDialog> {
  String _adjustmentType = 'increase';
  String? _warehouseId;
  String _reason = 'count_variance';
  final _qtyCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();
  bool _saving = false;
  String? _error;

  static const _reasons = <String, String>{
    'receipt': 'Receipt / Goods In',
    'damage': 'Damage',
    'theft': 'Theft / Loss',
    'count_variance': 'Count Variance',
    'expiry': 'Expiry',
    'return': 'Customer Return',
    'promotion': 'Promotion / Sample',
    'other': 'Other',
  };

  @override
  void dispose() {
    _qtyCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_warehouseId == null || _warehouseId!.isEmpty) {
      setState(() => _error = 'Select a warehouse.');
      return;
    }
    final qty = int.tryParse(_qtyCtrl.text.trim());
    if (qty == null || qty <= 0) {
      setState(() => _error = 'Enter a whole number greater than 0.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final notes = _notesCtrl.text.trim();
    try {
      await ref.read(apiClientProvider).post<dynamic>(
        '/inventory/adjust',
        data: {
          'productId': widget.item.id,
          'warehouseId': _warehouseId,
          'adjustmentType': _adjustmentType,
          'quantity': qty,
          'reason': _reason,
          if (notes.isNotEmpty) 'notes': notes,
        },
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      setState(() {
        _saving = false;
        _error = errorMessage(e);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final warehousesAsync = ref.watch(warehousesProvider);

    return AlertDialog(
      title: Text('Adjust Stock — ${widget.item.name}'),
      content: SizedBox(
        width: 400,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Current stock: ${widget.item.currentStock.toStringAsFixed(0)} ${widget.item.unit}',
                style: TextStyle(color: colors.onSurfaceVariant),
              ),
              const SizedBox(height: 12),
              warehousesAsync.when(
                loading: () => const LinearProgressIndicator(),
                error: (err, _) => Text(
                  'Failed to load warehouses: $err',
                  style: TextStyle(color: colors.error),
                ),
                data: (warehouses) => DropdownButtonFormField<String>(
                  initialValue: _warehouseId,
                  decoration: const InputDecoration(labelText: 'Warehouse'),
                  items: [
                    for (final w in warehouses)
                      DropdownMenuItem(
                        value: w.id,
                        child: Text(
                          w.code.isNotEmpty ? '${w.name} (${w.code})' : w.name,
                        ),
                      ),
                  ],
                  onChanged: (v) => setState(() => _warehouseId = v),
                ),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _adjustmentType,
                decoration: const InputDecoration(labelText: 'Adjustment Type'),
                items: const [
                  DropdownMenuItem(value: 'increase', child: Text('Increase')),
                  DropdownMenuItem(value: 'decrease', child: Text('Decrease')),
                ],
                onChanged: (v) =>
                    setState(() => _adjustmentType = v ?? 'increase'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _qtyCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Quantity'),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _reason,
                decoration: const InputDecoration(labelText: 'Reason'),
                items: [
                  for (final entry in _reasons.entries)
                    DropdownMenuItem(
                      value: entry.key,
                      child: Text(entry.value),
                    ),
                ],
                onChanged: (v) =>
                    setState(() => _reason = v ?? 'count_variance'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _notesCtrl,
                maxLines: 2,
                decoration: const InputDecoration(
                  labelText: 'Notes (optional)',
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 10),
                Text(_error!, style: TextStyle(color: colors.error)),
              ],
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving ? null : _submit,
          child: _saving
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('Save Adjustment'),
        ),
      ],
    );
  }
}
