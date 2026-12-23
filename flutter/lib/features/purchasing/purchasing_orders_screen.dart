import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'purchasing_models.dart';

class PurchasingOrdersScreen extends ConsumerStatefulWidget {
  const PurchasingOrdersScreen({super.key});

  @override
  ConsumerState<PurchasingOrdersScreen> createState() =>
      _PurchasingOrdersScreenState();
}

class _PurchasingOrdersScreenState
    extends ConsumerState<PurchasingOrdersScreen> {
  final _searchCtrl = TextEditingController();
  String _statusFilter = 'ALL';

  static const _statuses = [
    'ALL',
    'DRAFT',
    'SUBMITTED',
    'ACKNOWLEDGED',
    'APPROVED',
    'PARTIALLY_RECEIVED',
    'RECEIVED',
    'CLOSED',
    'CANCELLED',
  ];

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  void _refresh() {
    ref.invalidate(purchaseOrdersProvider);
  }

  Future<void> _openCreateOrderDialog() async {
    final created = await showDialog<bool>(
      context: context,
      builder: (_) => const _CreateOrderDialog(),
    );
    if (created == true) _refresh();
  }

  Future<void> _openOrderDetail(PurchaseOrder order) async {
    final changed = await showDialog<bool>(
      context: context,
      builder: (_) => _OrderDetailDialog(orderId: order.id, initial: order),
    );
    if (changed == true) _refresh();
  }

  @override
  Widget build(BuildContext context) {
    final ordersAsync = ref.watch(purchaseOrdersProvider);
    final colors = Theme.of(context).colorScheme;
    final query = _searchCtrl.text.trim().toLowerCase();

    return AppShell(
      title: 'Purchase Orders',
      actions: [
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: _refresh,
        ),
        const SizedBox(width: 8),
        FilledButton.icon(
          onPressed: _openCreateOrderDialog,
          icon: const Icon(Icons.add, size: 18),
          label: const Text('Create PO'),
        ),
        const SizedBox(width: 12),
      ],
      child: ordersAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.error_outline, color: colors.error, size: 40),
                const SizedBox(height: 12),
                Text(errorMessage(err), textAlign: TextAlign.center),
                const SizedBox(height: 12),
                FilledButton(onPressed: _refresh, child: const Text('Retry')),
              ],
            ),
          ),
        ),
        data: (orders) {
          final filtered = orders.where((o) {
            final matchesStatus =
                _statusFilter == 'ALL' || o.status == _statusFilter;
            final matchesQuery = query.isEmpty ||
                o.poNumber.toLowerCase().contains(query) ||
                o.vendorName.toLowerCase().contains(query) ||
                (o.destinationWarehouseName ?? '')
                    .toLowerCase()
                    .contains(query);
            return matchesStatus && matchesQuery;
          }).toList();

          return RefreshIndicator(
            onRefresh: () async => _refresh(),
            child: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                Text(
                  'Purchase Orders',
                  style: Theme.of(context)
                      .textTheme
                      .headlineSmall
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 4),
                Text(
                  'Manage local purchase orders (LPOs) and goods receipt.',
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
                      width: 300,
                      child: TextField(
                        controller: _searchCtrl,
                        onChanged: (_) => setState(() {}),
                        decoration: InputDecoration(
                          hintText: 'Search PO number, vendor, warehouse…',
                          prefixIcon: const Icon(Icons.search, size: 18),
                          isDense: true,
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 210,
                      child: DropdownButtonFormField<String>(
                        initialValue: _statusFilter,
                        isDense: true,
                        decoration: InputDecoration(
                          labelText: 'Status',
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                        items: _statuses
                            .map((s) => DropdownMenuItem(
                                  value: s,
                                  child: Text(s == 'ALL'
                                      ? 'All Statuses'
                                      : s.replaceAll('_', ' ')),
                                ))
                            .toList(),
                        onChanged: (v) {
                          if (v != null) setState(() => _statusFilter = v);
                        },
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                Card(
                  clipBehavior: Clip.antiAlias,
                  child: AppDataTable<PurchaseOrder>(
                    rows: filtered,
                    emptyMessage: 'No purchase orders found.',
                    onRowTap: _openOrderDetail,
                    columns: [
                      AppTableColumn(
                        label: 'PO Number',
                        sortKey: (r) => r.poNumber,
                        cellBuilder: (r) => Text(
                          r.poNumber,
                          style: TextStyle(
                            color: colors.primary,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      AppTableColumn(
                        label: 'Vendor',
                        sortKey: (r) => r.vendorName,
                        cellBuilder: (r) => Text(r.vendorName),
                      ),
                      AppTableColumn(
                        label: 'Destination',
                        sortKey: (r) => r.destinationWarehouseName ?? '',
                        cellBuilder: (r) =>
                            Text(r.destinationWarehouseName ?? '—'),
                      ),
                      AppTableColumn(
                        label: 'Date',
                        sortKey: (r) => r.createdAt,
                        cellBuilder: (r) => Text(formatDateShort(r.createdAt)),
                      ),
                      AppTableColumn(
                        label: 'Items',
                        numeric: true,
                        sortKey: (r) => r.items.length,
                        cellBuilder: (r) => Text('${r.items.length}'),
                      ),
                      AppTableColumn(
                        label: 'Total',
                        numeric: true,
                        sortKey: (r) => r.total,
                        cellBuilder: (r) => Text(
                          formatKes(r.total),
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                      ),
                      AppTableColumn(
                        label: 'Status',
                        sortKey: (r) => r.status,
                        cellBuilder: (r) =>
                            statusPill(r.status, poStatusColor(r.status)),
                      ),
                      AppTableColumn(
                        label: 'Action',
                        cellBuilder: (r) => IconButton(
                          tooltip: 'View PO',
                          icon: const Icon(Icons.visibility_outlined, size: 18),
                          onPressed: () => _openOrderDetail(r),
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

class _DraftPoLine {
  final TextEditingController description = TextEditingController();
  final TextEditingController qty = TextEditingController(text: '1');
  final TextEditingController price = TextEditingController(text: '0');
  String lineType = 'STOCKED';

  void dispose() {
    description.dispose();
    qty.dispose();
    price.dispose();
  }
}

class _CreateOrderDialog extends ConsumerStatefulWidget {
  const _CreateOrderDialog();

  @override
  ConsumerState<_CreateOrderDialog> createState() => _CreateOrderDialogState();
}

class _CreateOrderDialogState extends ConsumerState<_CreateOrderDialog> {
  String? _vendorId;
  final _notesCtrl = TextEditingController();
  final List<_DraftPoLine> _lines = [_DraftPoLine()];
  bool _saving = false;

  @override
  void dispose() {
    _notesCtrl.dispose();
    for (final l in _lines) {
      l.dispose();
    }
    super.dispose();
  }

  double get _total => _lines.fold<double>(
        0,
        (s, l) =>
            s +
            (double.tryParse(l.qty.text) ?? 0) *
                (double.tryParse(l.price.text) ?? 0),
      );

  Future<void> _submit() async {
    if (_vendorId == null || _vendorId!.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Select a vendor')),
      );
      return;
    }
    final items = _lines
        .where((l) => l.description.text.trim().isNotEmpty)
        .map((l) => {
              'description': l.description.text.trim(),
              'lineType': l.lineType,
              'quantity': double.tryParse(l.qty.text) ?? 1,
              'unitPrice': double.tryParse(l.price.text) ?? 0,
            })
        .toList();
    if (items.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Add at least one line item')),
      );
      return;
    }

    setState(() => _saving = true);
    try {
      await ref.read(apiClientProvider).post<dynamic>(
        '/purchasing/orders',
        data: {
          'vendorId': _vendorId,
          if (_notesCtrl.text.trim().isNotEmpty)
            'notes': _notesCtrl.text.trim(),
          'items': items,
        },
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(errorMessage(e))),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final vendorsAsync = ref.watch(vendorsProvider);
    final colors = Theme.of(context).colorScheme;

    return AlertDialog(
      title: const Text('Create Purchase Order'),
      content: SizedBox(
        width: 580,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              vendorsAsync.when(
                loading: () => const LinearProgressIndicator(),
                error: (e, _) => Text(errorMessage(e)),
                data: (vendors) => DropdownButtonFormField<String>(
                  initialValue: _vendorId,
                  decoration: const InputDecoration(
                    labelText: 'Vendor *',
                    border: OutlineInputBorder(),
                  ),
                  items: vendors
                      .where((v) => v.isActive)
                      .map((v) => DropdownMenuItem(
                            value: v.id,
                            child: Text('${v.name} (${v.code})'),
                          ))
                      .toList(),
                  onChanged: (v) => setState(() => _vendorId = v),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _notesCtrl,
                maxLines: 2,
                decoration: const InputDecoration(
                  labelText: 'Notes (optional)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 16),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'Line Items',
                    style: Theme.of(context)
                        .textTheme
                        .titleSmall
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  TextButton.icon(
                    onPressed: () => setState(() => _lines.add(_DraftPoLine())),
                    icon: const Icon(Icons.add, size: 16),
                    label: const Text('Add Item'),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              for (int i = 0; i < _lines.length; i++) ...[
                Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    border: Border.all(color: colors.outlineVariant),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Column(
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: _lines[i].description,
                              decoration: const InputDecoration(
                                labelText: 'Description *',
                                isDense: true,
                                border: OutlineInputBorder(),
                              ),
                            ),
                          ),
                          if (_lines.length > 1)
                            IconButton(
                              icon: const Icon(Icons.delete_outline, size: 18),
                              color: colors.error,
                              onPressed: () => setState(() {
                                _lines[i].dispose();
                                _lines.removeAt(i);
                              }),
                            ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: _lines[i].qty,
                              keyboardType: TextInputType.number,
                              onChanged: (_) => setState(() {}),
                              decoration: const InputDecoration(
                                labelText: 'Qty',
                                isDense: true,
                                border: OutlineInputBorder(),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: TextField(
                              controller: _lines[i].price,
                              keyboardType: TextInputType.number,
                              onChanged: (_) => setState(() {}),
                              decoration: const InputDecoration(
                                labelText: 'Unit Price (KSh)',
                                isDense: true,
                                border: OutlineInputBorder(),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: DropdownButtonFormField<String>(
                              initialValue: _lines[i].lineType,
                              isDense: true,
                              decoration: const InputDecoration(
                                labelText: 'Type',
                                border: OutlineInputBorder(),
                              ),
                              items: const [
                                DropdownMenuItem(
                                    value: 'STOCKED', child: Text('Stocked')),
                                DropdownMenuItem(
                                    value: 'NON_STOCK',
                                    child: Text('Non-Stock')),
                              ],
                              onChanged: (v) {
                                if (v != null) {
                                  setState(() => _lines[i].lineType = v);
                                }
                              },
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 8),
              Align(
                alignment: Alignment.centerRight,
                child: Text(
                  'Estimated Total: ${formatKes(_total)}',
                  style: Theme.of(context)
                      .textTheme
                      .titleSmall
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
              ),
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
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('Create Draft PO'),
        ),
      ],
    );
  }
}

class _OrderDetailDialog extends ConsumerStatefulWidget {
  final String orderId;
  final PurchaseOrder initial;

  const _OrderDetailDialog({required this.orderId, required this.initial});

  @override
  ConsumerState<_OrderDetailDialog> createState() => _OrderDetailDialogState();
}

class _OrderDetailDialogState extends ConsumerState<_OrderDetailDialog> {
  late PurchaseOrder _order;
  bool _busy = false;
  bool _changed = false;

  @override
  void initState() {
    super.initState();
    _order = widget.initial;
    _reload();
  }

  Future<void> _reload() async {
    try {
      final res = await ref
          .read(apiClientProvider)
          .get<dynamic>('/purchasing/orders/${widget.orderId}');
      if (res.data is Map && mounted) {
        final raw = res.data['order'] is Map
            ? Map<String, dynamic>.from(res.data['order'] as Map)
            : Map<String, dynamic>.from(res.data as Map);
        setState(() => _order = PurchaseOrder.fromJson(raw));
      }
    } catch (_) {}
  }

  Future<void> _patchStatus(String path, {Map<String, dynamic>? data}) async {
    setState(() => _busy = true);
    try {
      await ref.read(apiClientProvider).patch<dynamic>(path, data: data);
      _changed = true;
      await _reload();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Purchase order updated')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(errorMessage(e))),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _receiveGoods() async {
    final received = await showDialog<bool>(
      context: context,
      builder: (_) => _ReceiveGoodsDialog(order: _order),
    );
    if (received == true) {
      _changed = true;
      await _reload();
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final st = _order.status.toUpperCase();

    return AlertDialog(
      title: Row(
        children: [
          Expanded(child: Text(_order.poNumber)),
          statusPill(_order.status, poStatusColor(_order.status)),
        ],
      ),
      content: SizedBox(
        width: 560,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Vendor: ${_order.vendorName}',
                  style: const TextStyle(fontWeight: FontWeight.w600)),
              if (_order.destinationWarehouseName != null)
                Text('Destination: ${_order.destinationWarehouseName}'),
              Text('Created: ${formatDateShort(_order.createdAt)}'),
              if (_order.notes != null && _order.notes!.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text('Notes: ${_order.notes}',
                    style: TextStyle(color: colors.onSurfaceVariant)),
              ],
              const SizedBox(height: 16),
              Text('Items',
                  style: Theme.of(context)
                      .textTheme
                      .titleSmall
                      ?.copyWith(fontWeight: FontWeight.w700)),
              const SizedBox(height: 8),
              for (final item in _order.items)
                ListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  title: Text(item.description),
                  subtitle: Text(
                    'Qty: ${item.quantity.toStringAsFixed(0)} · Received: ${item.receivedQuantity.toStringAsFixed(0)} · ${formatKes(item.unitPrice)} each',
                  ),
                  trailing: Text(
                    formatKes(item.lineTotal),
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                ),
              const Divider(),
              Align(
                alignment: Alignment.centerRight,
                child: Text(
                  'Total: ${formatKes(_order.total)}',
                  style: Theme.of(context)
                      .textTheme
                      .titleMedium
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  if (st == 'DRAFT')
                    FilledButton.icon(
                      onPressed: _busy
                          ? null
                          : () => _patchStatus(
                                '/purchasing/orders/${_order.id}/status',
                                data: {'status': 'SUBMITTED'},
                              ),
                      icon: const Icon(Icons.send_outlined, size: 16),
                      label: const Text('Submit'),
                    ),
                  if (st == 'SUBMITTED')
                    FilledButton.icon(
                      onPressed: _busy
                          ? null
                          : () => _patchStatus(
                                '/purchasing/orders/${_order.id}/acknowledge',
                              ),
                      icon: const Icon(Icons.fact_check_outlined, size: 16),
                      label: const Text('Acknowledge'),
                    ),
                  if (st == 'SUBMITTED' || st == 'ACKNOWLEDGED')
                    FilledButton.icon(
                      onPressed: _busy
                          ? null
                          : () => _patchStatus(
                                '/purchasing/orders/${_order.id}/approve',
                              ),
                      icon: const Icon(Icons.check_circle_outline, size: 16),
                      label: const Text('Approve'),
                    ),
                  if (st == 'APPROVED' || st == 'PARTIALLY_RECEIVED')
                    FilledButton.icon(
                      onPressed: _busy ? null : _receiveGoods,
                      icon: const Icon(Icons.inventory_outlined, size: 16),
                      label: const Text('Receive Goods'),
                    ),
                  if (st == 'RECEIVED')
                    OutlinedButton(
                      onPressed: _busy
                          ? null
                          : () => _patchStatus(
                                '/purchasing/orders/${_order.id}/status',
                                data: {'status': 'CLOSED'},
                              ),
                      child: const Text('Close PO'),
                    ),
                  if (st == 'DRAFT' || st == 'SUBMITTED')
                    TextButton(
                      onPressed: _busy
                          ? null
                          : () => _patchStatus(
                                '/purchasing/orders/${_order.id}/status',
                                data: {'status': 'CANCELLED'},
                              ),
                      child: Text('Cancel PO',
                          style: TextStyle(color: colors.error)),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(_changed),
          child: const Text('Close'),
        ),
      ],
    );
  }
}

class _ReceiveGoodsDialog extends ConsumerStatefulWidget {
  final PurchaseOrder order;
  const _ReceiveGoodsDialog({required this.order});

  @override
  ConsumerState<_ReceiveGoodsDialog> createState() =>
      _ReceiveGoodsDialogState();
}

class _ReceiveGoodsDialogState extends ConsumerState<_ReceiveGoodsDialog> {
  final Map<String, TextEditingController> _qtyCtrls = {};
  final _notesCtrl = TextEditingController();
  String? _warehouseId;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    for (final item in widget.order.items) {
      _qtyCtrls[item.id] = TextEditingController(
        text: item.remainingQty.toStringAsFixed(0),
      );
    }
  }

  @override
  void dispose() {
    for (final c in _qtyCtrls.values) {
      c.dispose();
    }
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit(String? warehouseId) async {
    final items = <Map<String, dynamic>>[];
    var needsWarehouse = false;
    for (final item in widget.order.items) {
      final raw = _qtyCtrls[item.id]?.text.trim() ?? '';
      final quantity = raw.isEmpty ? 0 : int.tryParse(raw);
      if (quantity == null || quantity < 0 || quantity > item.remainingQty ||
          (quantity > 0 && item.id.isEmpty)) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Enter valid whole quantities within the remaining amounts')),
        );
        return;
      }
      if (quantity == 0) continue;
      if (item.lineType.toUpperCase() == 'STOCKED') needsWarehouse = true;
      items.add({'poItemId': item.id, 'quantity': quantity});
    }

    if (items.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Enter a received quantity above 0')),
      );
      return;
    }
    if (needsWarehouse && warehouseId == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Select a warehouse in the purchase order branch')),
      );
      return;
    }

    setState(() => _saving = true);
    try {
      await ref.read(apiClientProvider).post<dynamic>(
        '/purchasing/orders/${widget.order.id}/receive',
        data: {
          'items': items,
          if (needsWarehouse) 'warehouseId': warehouseId,
          if (_notesCtrl.text.trim().isNotEmpty)
            'notes': _notesCtrl.text.trim(),
        },
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(errorMessage(e))),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final hasStockedLines = widget.order.items.any(
      (item) => item.lineType.toUpperCase() == 'STOCKED' && item.remainingQty > 0,
    );
    final warehouses = hasStockedLines
        ? ref.watch(purchaseWarehousesProvider(widget.order.branchId))
        : null;
    final options = warehouses?.asData?.value ?? const <WarehouseOption>[];
    final preferredId = _warehouseId ?? widget.order.destinationWarehouseId;
    final selectedId = options.any((w) => w.id == preferredId) ? preferredId : null;
    return AlertDialog(
      title: Text('Receive Goods — ${widget.order.poNumber}'),
      content: SizedBox(
        width: 480,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (hasStockedLines) ...[
                if (widget.order.branchId.isEmpty)
                  const Text('The purchase order branch is missing. Reload the order to select a warehouse.')
                else
                  warehouses!.when(
                    loading: () => const LinearProgressIndicator(),
                    error: (error, _) => TextButton(
                      onPressed: () => ref.invalidate(purchaseWarehousesProvider(widget.order.branchId)),
                      child: const Text('Could not load warehouses. Retry'),
                    ),
                    data: (_) => options.isEmpty
                        ? const Text('No active warehouses found in this branch.')
                        : DropdownButtonFormField<String>(
                            initialValue: selectedId,
                            decoration: const InputDecoration(labelText: 'Receiving warehouse'),
                            items: options.map((w) => DropdownMenuItem(
                              value: w.id,
                              child: Text(w.name),
                            )).toList(),
                            onChanged: (value) => setState(() => _warehouseId = value),
                          ),
                  ),
                const SizedBox(height: 16),
              ],
              for (final item in widget.order.items) ...[
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(item.description,
                                style: const TextStyle(
                                    fontWeight: FontWeight.w600)),
                            Text(
                              'Remaining: ${item.remainingQty.toStringAsFixed(0)} of ${item.quantity.toStringAsFixed(0)}',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 12),
                      SizedBox(
                        width: 100,
                        child: TextField(
                          controller: _qtyCtrls[item.id],
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(
                            labelText: 'Qty',
                            isDense: true,
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              TextField(
                controller: _notesCtrl,
                decoration: const InputDecoration(
                  labelText: 'Delivery note / reference (optional)',
                  border: OutlineInputBorder(),
                ),
              ),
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
          onPressed: _saving ? null : () => _submit(selectedId),
          child: _saving
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('Confirm Receipt'),
        ),
      ],
    );
  }
}
