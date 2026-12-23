import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'purchasing_models.dart';

class PurchasingRfqsScreen extends ConsumerStatefulWidget {
  const PurchasingRfqsScreen({super.key});

  @override
  ConsumerState<PurchasingRfqsScreen> createState() =>
      _PurchasingRfqsScreenState();
}

class _PurchasingRfqsScreenState extends ConsumerState<PurchasingRfqsScreen> {
  String _statusFilter = 'ALL';
  static const _statuses = ['ALL', 'DRAFT', 'OPEN', 'CLOSED', 'AWARDED', 'CANCELLED'];

  void _refresh() => ref.invalidate(rfqsProvider);

  Future<void> _openCreateDialog() async {
    final created = await showDialog<bool>(
      context: context,
      builder: (_) => const _CreateRfqDialog(),
    );
    if (created == true) _refresh();
  }

  Future<void> _openDetail(RfqRow row) async {
    final changed = await showDialog<bool>(
      context: context,
      builder: (_) => _RfqDetailDialog(rfqId: row.id),
    );
    if (changed == true) _refresh();
  }

  @override
  Widget build(BuildContext context) {
    final rfqsAsync = ref.watch(rfqsProvider);
    final colors = Theme.of(context).colorScheme;

    return AppShell(
      title: 'RFQs',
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
          label: const Text('New RFQ'),
        ),
        const SizedBox(width: 12),
      ],
      child: rfqsAsync.when(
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
        data: (rows) {
          final filtered = _statusFilter == 'ALL'
              ? rows
              : rows.where((r) => r.status == _statusFilter).toList();
          return RefreshIndicator(
            onRefresh: () async => _refresh(),
            child: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                Text(
                  'Requests for Quotation (RFQs)',
                  style: Theme.of(context)
                      .textTheme
                      .headlineSmall
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 4),
                Text(
                  'Invite vendors, record quotes, compare offers, and award winning bids.',
                  style: Theme.of(context)
                      .textTheme
                      .bodyMedium
                      ?.copyWith(color: colors.onSurfaceVariant),
                ),
                const SizedBox(height: 16),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final s in _statuses)
                      ChoiceChip(
                        label: Text(s == 'ALL' ? 'All' : s),
                        selected: _statusFilter == s,
                        onSelected: (_) => setState(() => _statusFilter = s),
                      ),
                  ],
                ),
                const SizedBox(height: 16),
                Card(
                  clipBehavior: Clip.antiAlias,
                  child: AppDataTable<RfqRow>(
                    rows: filtered,
                    emptyMessage: 'No RFQs found.',
                    onRowTap: _openDetail,
                    columns: [
                      AppTableColumn(
                        label: 'RFQ #',
                        sortKey: (r) => r.rfqNumber,
                        cellBuilder: (r) => Text(
                          r.rfqNumber,
                          style: TextStyle(
                            color: colors.primary,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      AppTableColumn(
                        label: 'Title',
                        sortKey: (r) => r.title,
                        cellBuilder: (r) => Text(r.title),
                      ),
                      AppTableColumn(
                        label: 'Closing Date',
                        sortKey: (r) => r.closingDate,
                        cellBuilder: (r) => Text(formatDateShort(r.closingDate)),
                      ),
                      AppTableColumn(
                        label: 'Items',
                        numeric: true,
                        sortKey: (r) => r.itemCount,
                        cellBuilder: (r) => Text('${r.itemCount}'),
                      ),
                      AppTableColumn(
                        label: 'Quotes',
                        numeric: true,
                        sortKey: (r) => r.submitted,
                        cellBuilder: (r) => Text('${r.submitted}/${r.invited}'),
                      ),
                      AppTableColumn(
                        label: 'Status',
                        sortKey: (r) => r.status,
                        cellBuilder: (r) =>
                            statusPill(r.status, rfqStatusColor(r.status)),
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

class _DraftRfqLine {
  final TextEditingController description = TextEditingController();
  final TextEditingController qty = TextEditingController(text: '1');
  void dispose() {
    description.dispose();
    qty.dispose();
  }
}

class _CreateRfqDialog extends ConsumerStatefulWidget {
  const _CreateRfqDialog();

  @override
  ConsumerState<_CreateRfqDialog> createState() => _CreateRfqDialogState();
}

class _CreateRfqDialogState extends ConsumerState<_CreateRfqDialog> {
  final _titleCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();
  DateTime _closingDate = DateTime.now().add(const Duration(days: 7));
  String? _warehouseId;
  final Set<String> _vendorIds = {};
  final List<_DraftRfqLine> _lines = [_DraftRfqLine()];
  bool _saving = false;

  @override
  void dispose() {
    _titleCtrl.dispose();
    _notesCtrl.dispose();
    for (final l in _lines) {
      l.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (_titleCtrl.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Title is required')),
      );
      return;
    }
    if (_vendorIds.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Select at least one vendor')),
      );
      return;
    }
    final items = _lines
        .where((l) => l.description.text.trim().isNotEmpty)
        .map((l) => {
              'description': l.description.text.trim(),
              'quantity': double.tryParse(l.qty.text) ?? 1,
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
        '/rfqs',
        data: {
          'title': _titleCtrl.text.trim(),
          'closingDate': _closingDate.toIso8601String(),
          if (_warehouseId != null) 'warehouseId': _warehouseId,
          if (_notesCtrl.text.trim().isNotEmpty) 'notes': _notesCtrl.text.trim(),
          'vendorIds': _vendorIds.toList(),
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
    final optionsAsync = ref.watch(rfqOptionsProvider);
    final colors = Theme.of(context).colorScheme;

    return AlertDialog(
      title: const Text('New RFQ'),
      content: SizedBox(
        width: 560,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextField(
                controller: _titleCtrl,
                decoration: const InputDecoration(
                  labelText: 'Title *',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () async {
                        final picked = await showDatePicker(
                          context: context,
                          initialDate: _closingDate,
                          firstDate: DateTime.now(),
                          lastDate: DateTime.now().add(const Duration(days: 365)),
                        );
                        if (picked != null) {
                          setState(() => _closingDate = picked);
                        }
                      },
                      icon: const Icon(Icons.event, size: 18),
                      label: Text(
                        'Closes: ${formatDateShort(_closingDate.toIso8601String())}',
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              optionsAsync.when(
                loading: () => const LinearProgressIndicator(),
                error: (e, _) => Text(errorMessage(e)),
                data: (opt) => Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (opt.warehouses.isNotEmpty) ...[
                      DropdownButtonFormField<String>(
                        initialValue: _warehouseId,
                        decoration: const InputDecoration(
                          labelText: 'Destination Warehouse (optional)',
                          border: OutlineInputBorder(),
                        ),
                        items: opt.warehouses
                            .map((w) => DropdownMenuItem(
                                  value: w.id,
                                  child: Text(w.name),
                                ))
                            .toList(),
                        onChanged: (v) => setState(() => _warehouseId = v),
                      ),
                      const SizedBox(height: 12),
                    ],
                    const Text(
                      'Invite Vendors *',
                      style: TextStyle(fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        for (final v in opt.vendors)
                          FilterChip(
                            label: Text(v.name),
                            selected: _vendorIds.contains(v.id),
                            onSelected: (sel) => setState(() {
                              if (sel) {
                                _vendorIds.add(v.id);
                              } else {
                                _vendorIds.remove(v.id);
                              }
                            }),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Items',
                      style: TextStyle(fontWeight: FontWeight.w700)),
                  TextButton.icon(
                    onPressed: () =>
                        setState(() => _lines.add(_DraftRfqLine())),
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
              const SizedBox(height: 8),
              TextField(
                controller: _notesCtrl,
                maxLines: 2,
                decoration: const InputDecoration(
                  labelText: 'Notes (optional)',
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
          onPressed: _saving ? null : _submit,
          child: const Text('Create RFQ'),
        ),
      ],
    );
  }
}

class _RfqDetailDialog extends ConsumerStatefulWidget {
  final String rfqId;
  const _RfqDetailDialog({required this.rfqId});

  @override
  ConsumerState<_RfqDetailDialog> createState() => _RfqDetailDialogState();
}

class _RfqDetailDialogState extends ConsumerState<_RfqDetailDialog> {
  RfqDetail? _detail;
  bool _loading = true;
  bool _busy = false;
  bool _changed = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ref
          .read(apiClientProvider)
          .get<dynamic>('/rfqs/${widget.rfqId}');
      if (res.data is Map && mounted) {
        setState(() {
          _detail = RfqDetail.fromJson(Map<String, dynamic>.from(res.data as Map));
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _action(String path, {Map<String, dynamic>? data, String? msg}) async {
    setState(() => _busy = true);
    try {
      await ref.read(apiClientProvider).post<dynamic>(path, data: data);
      _changed = true;
      await _load();
      if (mounted && msg != null) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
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
    final d = _detail;
    final colors = Theme.of(context).colorScheme;

    return AlertDialog(
      title: d == null
          ? const Text('RFQ Details')
          : Row(
              children: [
                Expanded(child: Text('${d.rfqNumber} — ${d.title}')),
                statusPill(d.status, rfqStatusColor(d.status)),
              ],
            ),
      content: SizedBox(
        width: 600,
        child: _loading
            ? const Padding(
                padding: EdgeInsets.all(32),
                child: Center(child: CircularProgressIndicator()),
              )
            : _error != null
                ? Text(_error!)
                : d == null
                    ? const Text('No data')
                    : SingleChildScrollView(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('Closes: ${formatDateShort(d.closingDate)}'),
                            if (d.poNumber != null)
                              Text('Awarded PO: ${d.poNumber}',
                                  style: TextStyle(
                                      color: colors.primary,
                                      fontWeight: FontWeight.w700)),
                            if (d.notes != null && d.notes!.isNotEmpty) ...[
                              const SizedBox(height: 4),
                              Text(d.notes!,
                                  style: TextStyle(
                                      color: colors.onSurfaceVariant)),
                            ],
                            const SizedBox(height: 14),
                            const Text('Items',
                                style: TextStyle(fontWeight: FontWeight.w700)),
                            for (final i in d.items)
                              Padding(
                                padding: const EdgeInsets.symmetric(vertical: 2),
                                child: Text(
                                    '• ${i.description} (Qty ${i.quantity.toStringAsFixed(0)})'),
                              ),
                            const SizedBox(height: 14),
                            const Text('Vendor Quotes & Ranking',
                                style: TextStyle(fontWeight: FontWeight.w700)),
                            const SizedBox(height: 6),
                            for (final q in d.quotes)
                              Card(
                                margin: const EdgeInsets.only(bottom: 8),
                                child: Padding(
                                  padding: const EdgeInsets.all(12),
                                  child: Row(
                                    children: [
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Wrap(
                                              spacing: 8,
                                              children: [
                                                Text(q.vendorName,
                                                    style: const TextStyle(
                                                        fontWeight:
                                                            FontWeight.w700)),
                                                statusPill(
                                                    q.status,
                                                    q.status == 'SUBMITTED'
                                                        ? const Color(0xFF34D399)
                                                        : const Color(0xFF94A3B8)),
                                                if (q.id == d.recommendedQuoteId)
                                                  statusPill(
                                                      'RECOMMENDED',
                                                      const Color(0xFF38BDF8)),
                                              ],
                                            ),
                                            const SizedBox(height: 4),
                                            Text(
                                              'Total: ${q.total != null ? formatKes(q.total!) : '—'} · Lead: ${q.leadTimeDays ?? '—'}d',
                                              style: Theme.of(context)
                                                  .textTheme
                                                  .bodySmall,
                                            ),
                                          ],
                                        ),
                                      ),
                                      if ((d.status == 'OPEN' ||
                                              d.status == 'CLOSED') &&
                                          q.status == 'SUBMITTED')
                                        FilledButton(
                                          onPressed: _busy
                                              ? null
                                              : () => _action(
                                                    '/rfqs/${d.id}/award',
                                                    data: {'quoteId': q.id},
                                                    msg:
                                                        'Awarded RFQ to ${q.vendorName}',
                                                  ),
                                          child: const Text('Award'),
                                        ),
                                    ],
                                  ),
                                ),
                              ),
                            const SizedBox(height: 10),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: [
                                if (d.status == 'DRAFT')
                                  FilledButton(
                                    onPressed: _busy
                                        ? null
                                        : () => _action('/rfqs/${d.id}/send',
                                            msg: 'RFQ sent to vendors'),
                                    child: const Text('Send RFQ'),
                                  ),
                                if (d.status == 'OPEN')
                                  OutlinedButton(
                                    onPressed: _busy
                                        ? null
                                        : () => _action('/rfqs/${d.id}/close',
                                            msg: 'RFQ closed'),
                                    child: const Text('Close Bidding'),
                                  ),
                                if (d.status == 'DRAFT' || d.status == 'OPEN')
                                  TextButton(
                                    onPressed: _busy
                                        ? null
                                        : () => _action('/rfqs/${d.id}/cancel',
                                            msg: 'RFQ cancelled'),
                                    child: Text('Cancel RFQ',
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
