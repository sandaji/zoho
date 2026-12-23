import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'purchasing_models.dart';

class PurchasingForecastScreen extends ConsumerStatefulWidget {
  const PurchasingForecastScreen({super.key});

  @override
  ConsumerState<PurchasingForecastScreen> createState() =>
      _PurchasingForecastScreenState();
}

class _PurchasingForecastScreenState
    extends ConsumerState<PurchasingForecastScreen> {
  int _coverDays = 30;
  String _filter = 'ACTION';
  final _searchCtrl = TextEditingController();
  final Map<String, int> _picked = {};

  static const _filters = [
    'ACTION',
    'STOCKOUT',
    'CRITICAL',
    'REORDER',
    'OK',
    'OVERSTOCK',
    'NO_DEMAND',
    'ALL',
  ];

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  void _refresh() => ref.invalidate(forecastProvider(_coverDays));

  Future<void> _createRequisition(List<ForecastRow> allRows) async {
    final pickedRows =
        allRows.where((r) => _picked.containsKey(r.productId)).toList();
    if (pickedRows.isEmpty) return;

    final branches = await ref.read(purchasingBranchesProvider.future);
    if (!mounted) return;
    String? branchId = branches.isNotEmpty ? branches.first.id : null;
    final notesCtrl = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: Text('Create Draft Requisition (${pickedRows.length} items)'),
          content: SizedBox(
            width: 420,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: branchId,
                  decoration: const InputDecoration(
                    labelText: 'Branch *',
                    border: OutlineInputBorder(),
                  ),
                  items: branches
                      .map((b) => DropdownMenuItem(
                            value: b.id,
                            child: Text(b.name),
                          ))
                      .toList(),
                  onChanged: (v) => setS(() => branchId = v),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: notesCtrl,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    labelText: 'Notes (optional)',
                    border: OutlineInputBorder(),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('Create Requisition'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || branchId == null) {
      notesCtrl.dispose();
      return;
    }

    try {
      await ref.read(apiClientProvider).post<dynamic>(
        '/forecast/requisition',
        data: {
          'branchId': branchId,
          if (notesCtrl.text.trim().isNotEmpty) 'notes': notesCtrl.text.trim(),
          'items': pickedRows
              .map((r) => {
                    'productId': r.productId,
                    'quantity': _picked[r.productId] ?? r.suggestedQty,
                  })
              .toList(),
        },
      );
      setState(() => _picked.clear());
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Draft requisition created')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(errorMessage(e))),
        );
      }
    } finally {
      notesCtrl.dispose();
    }
  }

  @override
  Widget build(BuildContext context) {
    final forecastAsync = ref.watch(forecastProvider(_coverDays));
    final colors = Theme.of(context).colorScheme;
    final query = _searchCtrl.text.trim().toLowerCase();

    return AppShell(
      title: 'Demand Forecast',
      actions: [
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: _refresh,
        ),
        if (_picked.isNotEmpty) ...[
          const SizedBox(width: 8),
          FilledButton.icon(
            onPressed: forecastAsync.value == null
                ? null
                : () => _createRequisition(forecastAsync.value!.rows),
            icon: const Icon(Icons.shopping_cart_checkout, size: 18),
            label: Text('Requisition (${_picked.length})'),
          ),
        ],
        const SizedBox(width: 12),
      ],
      child: forecastAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(errorMessage(err)),
              const SizedBox(height: 10),
              FilledButton(onPressed: _refresh, child: const Text('Retry')),
            ],
          ),
        ),
        data: (result) {
          final rows = result.rows.where((r) {
            final matchesFilter = _filter == 'ALL'
                ? true
                : _filter == 'ACTION'
                    ? r.suggestedQty > 0
                    : r.urgency == _filter;
            final matchesQuery = query.isEmpty ||
                r.name.toLowerCase().contains(query) ||
                r.sku.toLowerCase().contains(query);
            return matchesFilter && matchesQuery;
          }).toList();

          final totalSuggestedCost = _picked.entries.fold<double>(0, (sum, e) {
            final row =
                result.rows.where((r) => r.productId == e.key).firstOrNull;
            return sum + (row == null ? 0 : row.costPrice * e.value);
          });

          return RefreshIndicator(
            onRefresh: () async => _refresh(),
            child: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                Text(
                  'Demand Forecast & Reorder',
                  style: Theme.of(context)
                      .textTheme
                      .headlineSmall
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 4),
                Text(
                  'Sales-velocity reorder suggestions across stocked items.',
                  style: Theme.of(context)
                      .textTheme
                      .bodyMedium
                      ?.copyWith(color: colors.onSurfaceVariant),
                ),
                const SizedBox(height: 16),
                Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    SizedBox(
                      width: 260,
                      child: TextField(
                        controller: _searchCtrl,
                        onChanged: (_) => setState(() {}),
                        decoration: InputDecoration(
                          hintText: 'Search SKU or product…',
                          prefixIcon: const Icon(Icons.search, size: 18),
                          isDense: true,
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 160,
                      child: DropdownButtonFormField<int>(
                        initialValue: _coverDays,
                        isDense: true,
                        decoration: InputDecoration(
                          labelText: 'Cover Days',
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                        items: const [14, 30, 60, 90]
                            .map((d) => DropdownMenuItem(
                                  value: d,
                                  child: Text('$d days'),
                                ))
                            .toList(),
                        onChanged: (v) {
                          if (v != null) setState(() => _coverDays = v);
                        },
                      ),
                    ),
                    if (_picked.isNotEmpty)
                      Text(
                        'Selected est. cost: ${formatKes(totalSuggestedCost, decimals: false)}',
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                  ],
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    for (final f in _filters)
                      ChoiceChip(
                        label: Text(
                          f == 'ACTION'
                              ? 'Needs Reorder'
                              : f == 'ALL'
                                  ? 'All'
                                  : urgencyLabel(f),
                        ),
                        selected: _filter == f,
                        onSelected: (_) => setState(() => _filter = f),
                      ),
                  ],
                ),
                const SizedBox(height: 16),
                Card(
                  clipBehavior: Clip.antiAlias,
                  child: AppDataTable<ForecastRow>(
                    rows: rows,
                    emptyMessage: 'No forecast items match the current filter.',
                    columns: [
                      AppTableColumn(
                        label: 'Pick',
                        cellBuilder: (r) => Checkbox(
                          value: _picked.containsKey(r.productId),
                          onChanged: (sel) => setState(() {
                            if (sel == true) {
                              _picked[r.productId] =
                                  r.suggestedQty > 0 ? r.suggestedQty : 1;
                            } else {
                              _picked.remove(r.productId);
                            }
                          }),
                        ),
                      ),
                      AppTableColumn(
                        label: 'Product',
                        sortKey: (r) => r.name,
                        cellBuilder: (r) => Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Text(r.name,
                                style: const TextStyle(
                                    fontWeight: FontWeight.w600)),
                            Text(
                              r.sku,
                              style: Theme.of(context)
                                  .textTheme
                                  .bodySmall
                                  ?.copyWith(color: colors.onSurfaceVariant),
                            ),
                          ],
                        ),
                      ),
                      AppTableColumn(
                        label: 'On Hand',
                        numeric: true,
                        sortKey: (r) => r.onHand,
                        cellBuilder: (r) => Text(r.onHand.toStringAsFixed(0)),
                      ),
                      AppTableColumn(
                        label: 'On Order',
                        numeric: true,
                        sortKey: (r) => r.onOrder,
                        cellBuilder: (r) => Text(r.onOrder.toStringAsFixed(0)),
                      ),
                      AppTableColumn(
                        label: 'Days Cover',
                        numeric: true,
                        sortKey: (r) => r.daysOfCover ?? 9999,
                        cellBuilder: (r) => Text(r.daysOfCover == null
                            ? '—'
                            : r.daysOfCover!.toStringAsFixed(0)),
                      ),
                      AppTableColumn(
                        label: 'Suggested Qty',
                        numeric: true,
                        sortKey: (r) => r.suggestedQty,
                        cellBuilder: (r) => Text(
                          '${r.suggestedQty}',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ),
                      AppTableColumn(
                        label: 'Est. Cost',
                        numeric: true,
                        sortKey: (r) => r.suggestedCost,
                        cellBuilder: (r) => Text(
                          formatKes(r.suggestedCost, decimals: false),
                        ),
                      ),
                      AppTableColumn(
                        label: 'Urgency',
                        sortKey: (r) => r.urgency,
                        cellBuilder: (r) => statusPill(
                          urgencyLabel(r.urgency),
                          urgencyColor(r.urgency),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}
