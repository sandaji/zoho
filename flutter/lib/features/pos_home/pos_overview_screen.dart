import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../auth/auth_controller.dart';
import 'pos_home_shared.dart';

// ── Model ─────────────────────────────────────────────────────────────────────

double _num(dynamic v) => v is num ? v.toDouble() : (double.tryParse('$v') ?? 0);

String _kes(double amount) =>
    'KSh ${NumberFormat('#,##0.00').format(amount)}';

String _isoDate(DateTime d) => DateFormat('yyyy-MM-dd').format(d);

class SalesmanRow {
  final String userId;
  final String name;
  final String? salesPrefix;
  final double totalRevenue;
  final int orderCount;
  final double avgOrderValue;

  const SalesmanRow({
    required this.userId,
    required this.name,
    this.salesPrefix,
    required this.totalRevenue,
    required this.orderCount,
    required this.avgOrderValue,
  });

  factory SalesmanRow.fromJson(Map<String, dynamic> j) => SalesmanRow(
    userId: '${j['userId'] ?? ''}',
    name: '${j['name'] ?? 'Unknown'}',
    salesPrefix: j['salesPrefix']?.toString(),
    totalRevenue: _num(j['totalRevenue']),
    orderCount: _num(j['orderCount']).toInt(),
    avgOrderValue: _num(j['avgOrderValue']),
  );
}

class PerformanceSummary {
  final double totalRevenue;
  final double totalDiscount;
  final int totalOrders;
  final double avgOrderValue;

  const PerformanceSummary({
    this.totalRevenue = 0,
    this.totalDiscount = 0,
    this.totalOrders = 0,
    this.avgOrderValue = 0,
  });

  factory PerformanceSummary.fromJson(Map<String, dynamic> j) =>
      PerformanceSummary(
        totalRevenue: _num(j['totalRevenue']),
        totalDiscount: _num(j['totalDiscount']),
        totalOrders: _num(j['totalOrders']).toInt(),
        avgOrderValue: _num(j['avgOrderValue']),
      );
}

enum _Metric { totalRevenue, orderCount, avgOrderValue }

extension on _Metric {
  String get label => switch (this) {
    _Metric.totalRevenue => 'Sales',
    _Metric.orderCount => 'Orders',
    _Metric.avgOrderValue => 'Average order',
  };

  double of(SalesmanRow r) => switch (this) {
    _Metric.totalRevenue => r.totalRevenue,
    _Metric.orderCount => r.orderCount.toDouble(),
    _Metric.avgOrderValue => r.avgOrderValue,
  };

  String format(double v) =>
      this == _Metric.orderCount ? NumberFormat('#,##0').format(v) : _kes(v);
}

enum _SortKey { rank, name, totalRevenue, orderCount, avgOrderValue, share }

const _maxCompare = 4;

// ── Screen ────────────────────────────────────────────────────────────────────

/// View-only overview for the POS overview account: every salesman's sales in
/// one place, with sorting, ranking and side-by-side comparison. Nothing here
/// can be changed. Matches `frontend/app/dashboard/pos/overview/page.tsx`.
class PosOverviewScreen extends ConsumerStatefulWidget {
  const PosOverviewScreen({super.key});

  @override
  ConsumerState<PosOverviewScreen> createState() => _PosOverviewScreenState();
}

class _PosOverviewScreenState extends ConsumerState<PosOverviewScreen> {
  late DateTime _from;
  late DateTime _to;
  bool _includeUnpaid = true;
  _Metric _rankBy = _Metric.totalRevenue;
  _SortKey _sortKey = _SortKey.totalRevenue;
  bool _sortAsc = false;

  PerformanceSummary _summary = const PerformanceSummary();
  List<SalesmanRow> _salesmen = const [];
  bool _loading = true;
  String? _error;
  final Set<String> _selected = {};

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _from = DateTime(now.year, now.month, 1);
    _to = DateTime(now.year, now.month, now.day);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _fetch();
    });
  }

  bool get _canView => isOverviewUser(ref.read(authControllerProvider).user);

  Future<void> _fetch() async {
    if (!_canView) {
      setState(() => _loading = false);
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ref.read(apiClientProvider).get<dynamic>(
        '/sales-documents/performance',
        params: {
          'limit': '50',
          'startDate': _isoDate(_from),
          'endDate': _isoDate(_to),
          if (_includeUnpaid) 'includeUnpaid': 'true',
        },
      );
      final data = res.data;
      if (data is! Map) throw StateError('Unexpected overview response');
      final summary = data['summary'];
      final by = data['bySalesman'];
      if (!mounted) return;
      setState(() {
        _summary = summary is Map<String, dynamic>
            ? PerformanceSummary.fromJson(summary)
            : const PerformanceSummary();
        _salesmen = by is List
            ? by
                  .whereType<Map<String, dynamic>>()
                  .map(SalesmanRow.fromJson)
                  .toList()
            : const [];
        _selected.clear();
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = errorMessage(e);
      });
    }
  }

  double get _listedTotal =>
      _salesmen.fold<double>(0, (s, r) => s + r.totalRevenue);

  /// Rank follows "Rank by" and does not change when the table is re-sorted.
  Map<String, int> get _rankById {
    final ordered = [..._salesmen]
      ..sort((a, b) => _rankBy.of(b).compareTo(_rankBy.of(a)));
    return {for (var i = 0; i < ordered.length; i++) ordered[i].userId: i + 1};
  }

  List<SalesmanRow> _sortedRows(Map<String, int> ranks) {
    final total = _listedTotal;
    Object value(SalesmanRow r) => switch (_sortKey) {
      _SortKey.rank => ranks[r.userId] ?? 0,
      _SortKey.name => r.name.toLowerCase(),
      _SortKey.totalRevenue => r.totalRevenue,
      _SortKey.orderCount => r.orderCount,
      _SortKey.avgOrderValue => r.avgOrderValue,
      _SortKey.share => total > 0 ? r.totalRevenue / total : 0.0,
    };
    final rows = [..._salesmen];
    rows.sort((a, b) {
      final av = value(a);
      final bv = value(b);
      final c = (av is num && bv is num)
          ? av.compareTo(bv)
          : '$av'.compareTo('$bv');
      return _sortAsc ? c : -c;
    });
    return rows;
  }

  void _toggleSort(_SortKey key) {
    setState(() {
      if (_sortKey == key) {
        _sortAsc = !_sortAsc;
      } else {
        _sortKey = key;
        _sortAsc = key == _SortKey.name || key == _SortKey.rank;
      }
    });
  }

  void _toggleSelected(String userId) {
    setState(() {
      if (_selected.contains(userId)) {
        _selected.remove(userId);
      } else if (_selected.length >= _maxCompare) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'You can compare up to $_maxCompare salesmen at a time',
            ),
          ),
        );
      } else {
        _selected.add(userId);
      }
    });
  }

  Future<void> _pickDate({required bool isFrom}) async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: isFrom ? _from : _to,
      firstDate: DateTime(2020),
      lastDate: DateTime(now.year + 2),
    );
    if (picked == null || !mounted) return;
    setState(() {
      if (isFrom) {
        _from = picked;
        if (_to.isBefore(_from)) _to = _from;
      } else {
        _to = picked;
        if (_from.isAfter(_to)) _from = _to;
      }
    });
    _fetch();
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    if (!isOverviewUser(user)) {
      return Scaffold(
        body: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text('This screen is only for the overview account.'),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: () => context.go('/pos/transactions'),
                child: const Text('Go to my transactions'),
              ),
            ],
          ),
        ),
      );
    }

    final ranks = _rankById;
    final rows = _sortedRows(ranks);
    final total = _listedTotal;
    final compared = _salesmen.where((r) => _selected.contains(r.userId)).toList();
    final fmt = DateFormat('yyyy-MM-dd');

    return Scaffold(
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            PosHeaderBar(
              subtitle:
                  'Welcome, ${user?.fullName ?? user?.username ?? ''} · Overview (view only)',
              actions: [
                PosHeaderButton(
                  icon: Icons.list_alt_outlined,
                  label: 'All transactions',
                  onPressed: () => context.go('/pos/transactions'),
                ),
                PosHeaderButton(
                  icon: Icons.refresh,
                  label: 'Refresh',
                  onPressed: _fetch,
                ),
                PosHeaderButton(
                  icon: Icons.logout,
                  label: 'Exit',
                  onPressed: () => exitPos(context, ref),
                ),
              ],
            ),
            // Filters
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              child: Wrap(
                spacing: 14,
                runSpacing: 8,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  OutlinedButton.icon(
                    onPressed: () => _pickDate(isFrom: true),
                    icon: const Icon(Icons.calendar_today_outlined, size: 16),
                    label: Text('From: ${fmt.format(_from)}'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => _pickDate(isFrom: false),
                    icon: const Icon(Icons.calendar_today_outlined, size: 16),
                    label: Text('To: ${fmt.format(_to)}'),
                  ),
                  SizedBox(
                    width: 220,
                    child: DropdownButtonFormField<_Metric>(
                      initialValue: _rankBy,
                      isDense: true,
                      decoration: const InputDecoration(labelText: 'Rank by'),
                      items: [
                        for (final m in _Metric.values)
                          DropdownMenuItem(value: m, child: Text(m.label)),
                      ],
                      onChanged: (v) {
                        if (v != null) setState(() => _rankBy = v);
                      },
                    ),
                  ),
                  InkWell(
                    onTap: () {
                      setState(() => _includeUnpaid = !_includeUnpaid);
                      _fetch();
                    },
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        SizedBox(
                          width: 28,
                          height: 28,
                          child: Checkbox(
                            value: _includeUnpaid,
                            onChanged: (v) {
                              setState(() => _includeUnpaid = v ?? false);
                              _fetch();
                            },
                          ),
                        ),
                        Text(
                          'Include credit and part-paid sales',
                          style: theme.textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            // Summary
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Wrap(
                spacing: 12,
                runSpacing: 12,
                children: [
                  _SummaryCard('Total sales', _kes(_summary.totalRevenue)),
                  _SummaryCard(
                    'Orders',
                    NumberFormat('#,##0').format(_summary.totalOrders),
                  ),
                  _SummaryCard('Average order', _kes(_summary.avgOrderValue)),
                  _SummaryCard(
                    'Discounts given',
                    _kes(_summary.totalDiscount),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _error != null
                  ? Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(_error!, style: TextStyle(color: colors.error)),
                          const SizedBox(height: 8),
                          FilledButton.tonal(
                            onPressed: _fetch,
                            child: const Text('Retry'),
                          ),
                        ],
                      ),
                    )
                  : ListView(
                      children: [
                        _buildTable(context, rows, ranks, total),
                        _buildCompare(context, compared),
                      ],
                    ),
            ),
            Container(
              color: colors.surfaceContainerLow,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    '${rows.length} salesm${rows.length == 1 ? 'an' : 'en'} · tap a heading to sort',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                  Text(
                    'View only. Sales are before credit notes.',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildTable(
    BuildContext context,
    List<SalesmanRow> rows,
    Map<String, int> ranks,
    double total,
  ) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    Widget head(String label, _SortKey key, double? width, {bool right = false}) {
      final child = InkWell(
        onTap: () => _toggleSort(key),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          child: Text(
            '$label${_sortKey == key ? (_sortAsc ? ' ▲' : ' ▼') : ''}',
            textAlign: right ? TextAlign.right : TextAlign.left,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.labelLarge?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
      );
      return width == null
          ? Expanded(child: child)
          : SizedBox(width: width, child: child);
    }

    Widget cell(
      Widget child,
      double? width, {
      Alignment align = Alignment.centerLeft,
    }) {
      final padded = Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        child: Align(alignment: align, child: child),
      );
      return width == null
          ? Expanded(child: padded)
          : SizedBox(width: width, child: padded);
    }

    const minWidth = 48.0 + 70 + 220 + 140 + 90 + 150 + 200;

    return LayoutBuilder(
      builder: (context, constraints) {
        final width = constraints.maxWidth < minWidth
            ? minWidth
            : constraints.maxWidth;
        return SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: SizedBox(
            width: width,
            child: Column(
              children: [
                Container(
                  color: colors.surfaceContainerHigh,
                  child: Row(
                    children: [
                      const SizedBox(width: 48),
                      head('Rank', _SortKey.rank, 70),
                      head('Salesman', _SortKey.name, null),
                      head('Sales', _SortKey.totalRevenue, 140, right: true),
                      head('Orders', _SortKey.orderCount, 90, right: true),
                      head(
                        'Average order',
                        _SortKey.avgOrderValue,
                        150,
                        right: true,
                      ),
                      head('Share', _SortKey.share, 200),
                    ],
                  ),
                ),
                if (rows.isEmpty)
                  const Padding(
                    padding: EdgeInsets.all(32),
                    child: Text('No sales in this period'),
                  )
                else
                  for (final r in rows)
                    Container(
                      decoration: BoxDecoration(
                        color: _selected.contains(r.userId)
                            ? const Color(0xFFFBBF24).withValues(alpha: 0.2)
                            : null,
                        border: Border(
                          bottom: BorderSide(
                            color: colors.outlineVariant.withValues(alpha: 0.5),
                          ),
                        ),
                      ),
                      child: Row(
                        children: [
                          SizedBox(
                            width: 48,
                            child: Checkbox(
                              value: _selected.contains(r.userId),
                              onChanged: (_) => _toggleSelected(r.userId),
                            ),
                          ),
                          cell(
                            Text(
                              '${ranks[r.userId] ?? ''}',
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            70,
                          ),
                          cell(
                            Text.rich(
                              TextSpan(
                                text: r.name,
                                children: [
                                  if (r.salesPrefix != null &&
                                      r.salesPrefix!.isNotEmpty)
                                    TextSpan(
                                      text: '  ${r.salesPrefix}',
                                      style: theme.textTheme.bodySmall
                                          ?.copyWith(
                                            color: colors.onSurfaceVariant,
                                          ),
                                    ),
                                ],
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                            null,
                          ),
                          cell(
                            Text(_kes(r.totalRevenue)),
                            140,
                            align: Alignment.centerRight,
                          ),
                          cell(
                            Text(NumberFormat('#,##0').format(r.orderCount)),
                            90,
                            align: Alignment.centerRight,
                          ),
                          cell(
                            Text(_kes(r.avgOrderValue)),
                            150,
                            align: Alignment.centerRight,
                          ),
                          cell(
                            _ShareBar(
                              share: total > 0 ? r.totalRevenue / total : 0,
                            ),
                            200,
                          ),
                        ],
                      ),
                    ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildCompare(BuildContext context, List<SalesmanRow> compared) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Compare salesmen',
            style: theme.textTheme.titleSmall?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 4),
          if (compared.length < 2)
            Text(
              'Tick two to $_maxCompare salesmen in the table to compare them side by side.',
              style: theme.textTheme.bodySmall?.copyWith(
                color: colors.onSurfaceVariant,
              ),
            )
          else
            Wrap(
              spacing: 12,
              runSpacing: 12,
              children: [
                for (final metric in _Metric.values)
                  _CompareCard(metric: metric, compared: compared),
              ],
            ),
        ],
      ),
    );
  }
}

// ── Small widgets ─────────────────────────────────────────────────────────────

class _SummaryCard extends StatelessWidget {
  final String label;
  final String value;
  const _SummaryCard(this.label, this.value);

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ConstrainedBox(
      constraints: const BoxConstraints(minWidth: 180),
      child: Card(
        margin: EdgeInsets.zero,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                label,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
              Text(
                value,
                style: theme.textTheme.titleMedium?.copyWith(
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

class _ShareBar extends StatelessWidget {
  final double share; // 0..1
  const _ShareBar({required this.share});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Row(
      children: [
        Expanded(
          child: ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(
              value: share.clamp(0.0, 1.0),
              minHeight: 8,
            ),
          ),
        ),
        const SizedBox(width: 8),
        Text(
          '${(share * 100).toStringAsFixed(1)}%',
          style: theme.textTheme.bodySmall?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
      ],
    );
  }
}

class _CompareCard extends StatelessWidget {
  final _Metric metric;
  final List<SalesmanRow> compared;
  const _CompareCard({required this.metric, required this.compared});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final sorted = [...compared]
      ..sort((a, b) => metric.of(b).compareTo(metric.of(a)));
    final best = sorted.isEmpty ? 0.0 : metric.of(sorted.first);

    return SizedBox(
      width: 320,
      child: Card(
        margin: EdgeInsets.zero,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                metric.label,
                style: theme.textTheme.labelMedium?.copyWith(
                  color: colors.onSurfaceVariant,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 8),
              for (final r in sorted) ...[
                Builder(
                  builder: (_) {
                    final v = metric.of(r);
                    final pctOfBest = best > 0 ? v / best : 0.0;
                    final behind = best - v;
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Flexible(
                                child: Text(
                                  r.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                              Text(metric.format(v)),
                            ],
                          ),
                          const SizedBox(height: 4),
                          ClipRRect(
                            borderRadius: BorderRadius.circular(4),
                            child: LinearProgressIndicator(
                              value: pctOfBest.clamp(0.0, 1.0),
                              minHeight: 8,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            behind <= 0
                                ? 'Highest'
                                : '${metric.format(behind)} behind (${((1 - pctOfBest) * 100).toStringAsFixed(1)}%)',
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: colors.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
