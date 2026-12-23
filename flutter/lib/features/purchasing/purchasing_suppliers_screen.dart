import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'purchasing_models.dart';

class PurchasingSuppliersScreen extends ConsumerStatefulWidget {
  const PurchasingSuppliersScreen({super.key});

  @override
  ConsumerState<PurchasingSuppliersScreen> createState() =>
      _PurchasingSuppliersScreenState();
}

class _PurchasingSuppliersScreenState
    extends ConsumerState<PurchasingSuppliersScreen> {
  final _searchCtrl = TextEditingController();
  String _search = '';

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  void _refresh() => ref.invalidate(supplierScorecardsProvider(_search));

  Future<void> _openDetail(SupplierScorecardRow row) async {
    final changed = await showDialog<bool>(
      context: context,
      builder: (_) => _ScorecardDetailDialog(vendorId: row.id),
    );
    if (changed == true) _refresh();
  }

  String _pct(double? v) => v == null ? '—' : '${v.toStringAsFixed(0)}%';
  String _sc(double? v) => v == null ? '—' : '${v.toStringAsFixed(1)}/5';

  @override
  Widget build(BuildContext context) {
    final scorecardsAsync = ref.watch(supplierScorecardsProvider(_search));
    final colors = Theme.of(context).colorScheme;

    return AppShell(
      title: 'Supplier Scorecards',
      actions: [
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: _refresh,
        ),
        const SizedBox(width: 8),
      ],
      child: scorecardsAsync.when(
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
        data: (rows) => RefreshIndicator(
          onRefresh: () async => _refresh(),
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              Text(
                'Supplier Scorecards',
                style: Theme.of(context)
                    .textTheme
                    .headlineSmall
                    ?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 4),
              Text(
                '12-month delivery performance (on time, fill rate) blended with staff evaluations (40%).',
                style: Theme.of(context)
                    .textTheme
                    .bodyMedium
                    ?.copyWith(color: colors.onSurfaceVariant),
              ),
              const SizedBox(height: 16),
              SizedBox(
                width: 300,
                child: TextField(
                  controller: _searchCtrl,
                  onSubmitted: (v) => setState(() => _search = v.trim()),
                  decoration: InputDecoration(
                    hintText: 'Search suppliers…',
                    prefixIcon: const Icon(Icons.search, size: 18),
                    suffixIcon: IconButton(
                      icon: const Icon(Icons.arrow_forward, size: 18),
                      onPressed: () =>
                          setState(() => _search = _searchCtrl.text.trim()),
                    ),
                    isDense: true,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Card(
                clipBehavior: Clip.antiAlias,
                child: AppDataTable<SupplierScorecardRow>(
                  rows: rows,
                  emptyMessage: 'No suppliers found.',
                  onRowTap: _openDetail,
                  columns: [
                    AppTableColumn(
                      label: 'Supplier',
                      sortKey: (r) => r.name,
                      cellBuilder: (r) => Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(r.name,
                              style:
                                  const TextStyle(fontWeight: FontWeight.w600)),
                          Text(
                            r.code,
                            style: Theme.of(context)
                                .textTheme
                                .bodySmall
                                ?.copyWith(color: colors.onSurfaceVariant),
                          ),
                        ],
                      ),
                    ),
                    AppTableColumn(
                      label: 'LPOs (12m)',
                      numeric: true,
                      sortKey: (r) => r.score.poCount,
                      cellBuilder: (r) => Text('${r.score.poCount}'),
                    ),
                    AppTableColumn(
                      label: 'On Time',
                      numeric: true,
                      sortKey: (r) => r.score.onTimePct ?? -1,
                      cellBuilder: (r) => Text(_pct(r.score.onTimePct)),
                    ),
                    AppTableColumn(
                      label: 'Fill Rate',
                      numeric: true,
                      sortKey: (r) => r.score.fillRatePct ?? -1,
                      cellBuilder: (r) => Text(_pct(r.score.fillRatePct)),
                    ),
                    AppTableColumn(
                      label: 'Manual',
                      numeric: true,
                      sortKey: (r) => r.score.manualOverall ?? -1,
                      cellBuilder: (r) => Text(_sc(r.score.manualOverall)),
                    ),
                    AppTableColumn(
                      label: 'Overall',
                      numeric: true,
                      sortKey: (r) => r.score.combined ?? -1,
                      cellBuilder: (r) => Text(
                        _sc(r.score.combined),
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ScorecardDetailDialog extends ConsumerStatefulWidget {
  final String vendorId;
  const _ScorecardDetailDialog({required this.vendorId});

  @override
  ConsumerState<_ScorecardDetailDialog> createState() =>
      _ScorecardDetailDialogState();
}

class _ScorecardDetailDialogState
    extends ConsumerState<_ScorecardDetailDialog> {
  SupplierScorecardDetail? _detail;
  bool _loading = true;
  bool _saving = false;
  bool _changed = false;
  double _delivery = 4;
  double _quality = 4;
  double _price = 4;
  double _service = 4;
  final _commentsCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _commentsCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await ref
          .read(apiClientProvider)
          .get<dynamic>('/supplier-performance/${widget.vendorId}');
      if (res.data is Map && mounted) {
        setState(() {
          _detail = SupplierScorecardDetail.fromJson(
            Map<String, dynamic>.from(res.data as Map),
          );
        });
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(errorMessage(e))),
        );
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _submitEvaluation() async {
    setState(() => _saving = true);
    try {
      await ref.read(apiClientProvider).post<dynamic>(
        '/supplier-performance/${widget.vendorId}/evaluations',
        data: {
          'delivery': _delivery.round(),
          'quality': _quality.round(),
          'price': _price.round(),
          'service': _service.round(),
          if (_commentsCtrl.text.trim().isNotEmpty)
            'comments': _commentsCtrl.text.trim(),
        },
      );
      _changed = true;
      _commentsCtrl.clear();
      await _load();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Evaluation saved for this month')),
        );
      }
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

  Widget _ratingRow(String label, double val, ValueChanged<double> onChanged) {
    return Row(
      children: [
        SizedBox(width: 80, child: Text(label)),
        Expanded(
          child: Slider(
            value: val,
            min: 1,
            max: 5,
            divisions: 4,
            label: val.round().toString(),
            onChanged: onChanged,
          ),
        ),
        SizedBox(width: 32, child: Text('${val.round()}/5')),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final d = _detail;
    return AlertDialog(
      title: Text(d == null ? 'Supplier Scorecard' : '${d.name} (${d.code})'),
      content: SizedBox(
        width: 520,
        child: _loading
            ? const Padding(
                padding: EdgeInsets.all(32),
                child: Center(child: CircularProgressIndicator()),
              )
            : d == null
                ? const Text('Could not load scorecard')
                : SingleChildScrollView(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'LPOs (12m): ${d.score.poCount} · Quotes submitted: ${d.quotesSubmitted} · Lead time: ${d.leadTimeDays}d',
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          'Submit Monthly Evaluation',
                          style: TextStyle(fontWeight: FontWeight.w700),
                        ),
                        _ratingRow('Delivery', _delivery,
                            (v) => setState(() => _delivery = v)),
                        _ratingRow('Quality', _quality,
                            (v) => setState(() => _quality = v)),
                        _ratingRow(
                            'Price', _price, (v) => setState(() => _price = v)),
                        _ratingRow('Service', _service,
                            (v) => setState(() => _service = v)),
                        TextField(
                          controller: _commentsCtrl,
                          maxLines: 2,
                          decoration: const InputDecoration(
                            labelText: 'Comments (optional)',
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: 10),
                        Align(
                          alignment: Alignment.centerRight,
                          child: FilledButton(
                            onPressed: _saving ? null : _submitEvaluation,
                            child: const Text('Save Evaluation'),
                          ),
                        ),
                        if (d.evaluations.isNotEmpty) ...[
                          const Divider(height: 24),
                          const Text(
                            'Recent Evaluations',
                            style: TextStyle(fontWeight: FontWeight.w700),
                          ),
                          const SizedBox(height: 6),
                          for (final ev in d.evaluations.take(5))
                            ListTile(
                              dense: true,
                              contentPadding: EdgeInsets.zero,
                              title: Text(
                                  '${ev.period} · Overall ${ev.overall.toStringAsFixed(1)}/5'),
                              subtitle: Text(
                                'D:${ev.delivery.round()} Q:${ev.quality.round()} P:${ev.price.round()} S:${ev.service.round()} · ${ev.evaluator}${ev.comments?.isNotEmpty == true ? ' — ${ev.comments}' : ''}',
                              ),
                            ),
                        ],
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
