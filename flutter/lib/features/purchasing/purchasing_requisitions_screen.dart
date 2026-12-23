import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'purchasing_models.dart';

class PurchasingRequisitionsScreen extends ConsumerStatefulWidget {
  const PurchasingRequisitionsScreen({super.key});

  @override
  ConsumerState<PurchasingRequisitionsScreen> createState() =>
      _PurchasingRequisitionsScreenState();
}

class _PurchasingRequisitionsScreenState
    extends ConsumerState<PurchasingRequisitionsScreen> {
  final _searchCtrl = TextEditingController();
  String _statusFilter = 'ALL';

  static const _statuses = [
    'ALL',
    'DRAFT',
    'SUBMITTED',
    'APPROVED',
    'REJECTED',
    'CONVERTED',
    'CANCELLED',
  ];

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  void _refresh() => ref.invalidate(requisitionsProvider);

  Future<void> _openCreateDialog() async {
    final created = await showDialog<bool>(
      context: context,
      builder: (_) => const _CreateRequisitionDialog(),
    );
    if (created == true) _refresh();
  }

  Future<void> _openDetailDialog(PurchaseRequisition req) async {
    final changed = await showDialog<bool>(
      context: context,
      builder: (_) => _RequisitionDetailDialog(req: req),
    );
    if (changed == true) _refresh();
  }

  @override
  Widget build(BuildContext context) {
    final reqAsync = ref.watch(requisitionsProvider);
    final colors = Theme.of(context).colorScheme;
    final query = _searchCtrl.text.trim().toLowerCase();

    return AppShell(
      title: 'Requisitions',
      actions: [
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: _refresh,
        ),
        const SizedBox(width: 8),
        FilledButton.icon(
          onPressed: _openCreateDialog,
          icon: const Icon(Icons.add, size: 18),
          label: const Text('New Requisition'),
        ),
        const SizedBox(width: 12),
      ],
      child: reqAsync.when(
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
        data: (reqs) {
          final filtered = reqs.where((r) {
            final matchesStatus =
                _statusFilter == 'ALL' || r.status == _statusFilter;
            final matchesQuery = query.isEmpty ||
                r.requisitionNumber.toLowerCase().contains(query) ||
                (r.departmentName ?? '').toLowerCase().contains(query) ||
                (r.projectCode ?? '').toLowerCase().contains(query);
            return matchesStatus && matchesQuery;
          }).toList();

          return RefreshIndicator(
            onRefresh: () async => _refresh(),
            child: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                Text(
                  'Purchase Requisitions',
                  style: Theme.of(context)
                      .textTheme
                      .headlineSmall
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 4),
                Text(
                  'Request items without specifying a vendor; procurement sources them after approval.',
                  style: Theme.of(context)
                      .textTheme
                      .bodyMedium
                      ?.copyWith(color: colors.onSurfaceVariant),
                ),
                const SizedBox(height: 16),
                Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  children: [
                    SizedBox(
                      width: 300,
                      child: TextField(
                        controller: _searchCtrl,
                        onChanged: (_) => setState(() {}),
                        decoration: InputDecoration(
                          hintText: 'Search number, department, project…',
                          prefixIcon: const Icon(Icons.search, size: 18),
                          isDense: true,
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 200,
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
                  child: AppDataTable<PurchaseRequisition>(
                    rows: filtered,
                    emptyMessage: 'No purchase requisitions found.',
                    onRowTap: _openDetailDialog,
                    columns: [
                      AppTableColumn(
                        label: 'Requisition #',
                        sortKey: (r) => r.requisitionNumber,
                        cellBuilder: (r) => Text(
                          r.requisitionNumber,
                          style: TextStyle(
                            color: colors.primary,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      AppTableColumn(
                        label: 'Department',
                        sortKey: (r) => r.departmentName ?? '',
                        cellBuilder: (r) => Text(r.departmentName ?? '—'),
                      ),
                      AppTableColumn(
                        label: 'Project',
                        sortKey: (r) => r.projectCode ?? '',
                        cellBuilder: (r) => Text(r.projectCode ?? '—'),
                      ),
                      AppTableColumn(
                        label: 'Est. Total',
                        numeric: true,
                        sortKey: (r) => r.estimatedTotal,
                        cellBuilder: (r) => Text(
                          formatKes(r.estimatedTotal),
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                      ),
                      AppTableColumn(
                        label: 'Status',
                        sortKey: (r) => r.status,
                        cellBuilder: (r) =>
                            statusPill(r.status, reqStatusColor(r.status)),
                      ),
                      AppTableColumn(
                        label: 'Action',
                        cellBuilder: (r) => IconButton(
                          tooltip: 'View requisition',
                          icon: const Icon(Icons.visibility_outlined, size: 18),
                          onPressed: () => _openDetailDialog(r),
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

class _DraftReqLine {
  final TextEditingController description = TextEditingController();
  final TextEditingController qty = TextEditingController(text: '1');
  final TextEditingController estCost = TextEditingController(text: '0');

  void dispose() {
    description.dispose();
    qty.dispose();
    estCost.dispose();
  }
}

class _CreateRequisitionDialog extends ConsumerStatefulWidget {
  const _CreateRequisitionDialog();

  @override
  ConsumerState<_CreateRequisitionDialog> createState() =>
      _CreateRequisitionDialogState();
}

class _CreateRequisitionDialogState
    extends ConsumerState<_CreateRequisitionDialog> {
  String? _branchId;
  final _projectCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();
  final List<_DraftReqLine> _lines = [_DraftReqLine()];
  bool _saving = false;

  @override
  void dispose() {
    _projectCtrl.dispose();
    _notesCtrl.dispose();
    for (final l in _lines) {
      l.dispose();
    }
    super.dispose();
  }

  Future<void> _save(String status) async {
    if (_branchId == null || _branchId!.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Select a branch')),
      );
      return;
    }
    final items = _lines
        .where((l) => l.description.text.trim().isNotEmpty)
        .map((l) => {
              'description': l.description.text.trim(),
              'quantity': double.tryParse(l.qty.text) ?? 1,
              'estimatedUnitCost': double.tryParse(l.estCost.text) ?? 0,
            })
        .toList();
    if (items.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Add at least one item')),
      );
      return;
    }
    setState(() => _saving = true);
    try {
      await ref.read(apiClientProvider).post<dynamic>(
        '/purchasing/requisitions',
        data: {
          'branchId': _branchId,
          if (_projectCtrl.text.trim().isNotEmpty)
            'projectCode': _projectCtrl.text.trim(),
          if (_notesCtrl.text.trim().isNotEmpty)
            'notes': _notesCtrl.text.trim(),
          'status': status,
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
    final branchesAsync = ref.watch(purchasingBranchesProvider);
    final colors = Theme.of(context).colorScheme;

    return AlertDialog(
      title: const Text('New Purchase Requisition'),
      content: SizedBox(
        width: 540,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              branchesAsync.when(
                loading: () => const LinearProgressIndicator(),
                error: (e, _) => Text(errorMessage(e)),
                data: (branches) {
                  if (_branchId == null && branches.length == 1) {
                    _branchId = branches.first.id;
                  }
                  return DropdownButtonFormField<String>(
                    initialValue: _branchId,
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
                    onChanged: (v) => setState(() => _branchId = v),
                  );
                },
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _projectCtrl,
                decoration: const InputDecoration(
                  labelText: 'Project Code (optional)',
                  border: OutlineInputBorder(),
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
                    'Requested Items',
                    style: Theme.of(context)
                        .textTheme
                        .titleSmall
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  TextButton.icon(
                    onPressed: () =>
                        setState(() => _lines.add(_DraftReqLine())),
                    icon: const Icon(Icons.add, size: 16),
                    label: const Text('Add Item'),
                  ),
                ],
              ),
              for (int i = 0; i < _lines.length; i++)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    children: [
                      Expanded(
                        flex: 3,
                        child: TextField(
                          controller: _lines[i].description,
                          decoration: const InputDecoration(
                            labelText: 'Description *',
                            isDense: true,
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextField(
                          controller: _lines[i].qty,
                          keyboardType: TextInputType.number,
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
                          controller: _lines[i].estCost,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(
                            labelText: 'Est. Cost',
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
        OutlinedButton(
          onPressed: _saving ? null : () => _save('DRAFT'),
          child: const Text('Save Draft'),
        ),
        FilledButton(
          onPressed: _saving ? null : () => _save('SUBMITTED'),
          child: const Text('Submit'),
        ),
      ],
    );
  }
}

class _RequisitionDetailDialog extends ConsumerStatefulWidget {
  final PurchaseRequisition req;
  const _RequisitionDetailDialog({required this.req});

  @override
  ConsumerState<_RequisitionDetailDialog> createState() =>
      _RequisitionDetailDialogState();
}

class _RequisitionDetailDialogState
    extends ConsumerState<_RequisitionDetailDialog> {
  bool _busy = false;
  bool _changed = false;

  Future<void> _updateStatus(String status, {String? reason}) async {
    setState(() => _busy = true);
    try {
      await ref.read(apiClientProvider).patch<dynamic>(
        '/purchasing/requisitions/${widget.req.id}/status',
        data: {
          'status': status,
          if (reason != null && reason.isNotEmpty) 'rejectionReason': reason,
        },
      );
      _changed = true;
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Requisition marked $status')),
        );
        Navigator.of(context).pop(true);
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

  Future<void> _convertToPo() async {
    final vendors = await ref.read(vendorsProvider.future);
    if (!mounted) return;
    String? vendorId = vendors.isNotEmpty ? vendors.first.id : null;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('Convert to Purchase Order'),
          content: DropdownButtonFormField<String>(
            initialValue: vendorId,
            decoration: const InputDecoration(
              labelText: 'Select Vendor *',
              border: OutlineInputBorder(),
            ),
            items: vendors
                .where((v) => v.isActive)
                .map((v) => DropdownMenuItem(
                      value: v.id,
                      child: Text(v.name),
                    ))
                .toList(),
            onChanged: (v) => setS(() => vendorId = v),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('Convert'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || vendorId == null) return;

    setState(() => _busy = true);
    try {
      await ref.read(apiClientProvider).post<dynamic>(
        '/purchasing/requisitions/${widget.req.id}/convert',
        data: {
          'vendorId': vendorId,
          'items': widget.req.items
              .where((i) => i.id != null)
              .map((i) => {
                    'requisitionItemId': i.id,
                    if (i.productId != null) 'productId': i.productId,
                    'lineType': i.productId != null ? 'STOCKED' : 'NON_STOCK',
                    'unitPrice': i.estimatedUnitCost,
                  })
              .toList(),
        },
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Converted to Purchase Order')),
        );
        Navigator.of(context).pop(true);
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

  @override
  Widget build(BuildContext context) {
    final r = widget.req;
    final st = r.status.toUpperCase();
    final colors = Theme.of(context).colorScheme;

    return AlertDialog(
      title: Row(
        children: [
          Expanded(child: Text(r.requisitionNumber)),
          statusPill(r.status, reqStatusColor(r.status)),
        ],
      ),
      content: SizedBox(
        width: 500,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (r.departmentName != null)
                Text('Department: ${r.departmentName}'),
              if (r.projectCode != null) Text('Project: ${r.projectCode}'),
              if (r.requestedByName != null)
                Text('Requested by: ${r.requestedByName}'),
              Text('Created: ${formatDateShort(r.createdAt)}'),
              if (r.notes != null && r.notes!.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text('Notes: ${r.notes}',
                    style: TextStyle(color: colors.onSurfaceVariant)),
              ],
              if (r.rejectedReason != null && r.rejectedReason!.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text('Rejection reason: ${r.rejectedReason}',
                    style: TextStyle(color: colors.error)),
              ],
              const SizedBox(height: 14),
              for (final item in r.items)
                ListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  title: Text(item.description),
                  subtitle: Text(
                    'Qty: ${item.quantity.toStringAsFixed(0)} × ${formatKes(item.estimatedUnitCost)}',
                  ),
                  trailing: Text(
                    formatKes(item.estimatedSubtotal),
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                ),
              const Divider(),
              Align(
                alignment: Alignment.centerRight,
                child: Text(
                  'Est. Total: ${formatKes(r.estimatedTotal)}',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  if (st == 'DRAFT')
                    FilledButton(
                      onPressed: _busy ? null : () => _updateStatus('SUBMITTED'),
                      child: const Text('Submit'),
                    ),
                  if (st == 'SUBMITTED') ...[
                    FilledButton(
                      onPressed: _busy ? null : () => _updateStatus('APPROVED'),
                      child: const Text('Approve'),
                    ),
                    OutlinedButton(
                      onPressed: _busy
                          ? null
                          : () => _updateStatus('REJECTED',
                              reason: 'Rejected via mobile ERP'),
                      child: Text('Reject',
                          style: TextStyle(color: colors.error)),
                    ),
                  ],
                  if (st == 'APPROVED')
                    FilledButton.icon(
                      onPressed: _busy ? null : _convertToPo,
                      icon: const Icon(Icons.transform, size: 16),
                      label: const Text('Convert to PO'),
                    ),
                  if (st == 'DRAFT' || st == 'SUBMITTED')
                    TextButton(
                      onPressed: _busy ? null : () => _updateStatus('CANCELLED'),
                      child: Text('Cancel',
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
