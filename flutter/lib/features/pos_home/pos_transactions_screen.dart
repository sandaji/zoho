import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../auth/auth_controller.dart';
import '../cart/pos_menu_bar.dart';
import '../cart/sale_preview.dart';
import '../products/product_search.dart';
import 'pos_home_shared.dart';

// ── Model ─────────────────────────────────────────────────────────────────────

double _num(dynamic v) => v is num ? v.toDouble() : (double.tryParse('$v') ?? 0);

String _isoDate(DateTime d) => DateFormat('yyyy-MM-dd').format(d);

DateTime _today() {
  final n = DateTime.now();
  return DateTime(n.year, n.month, n.day);
}

String _kes(double amount) =>
    'KSh ${NumberFormat('#,##0.00').format(amount)}';

/// One row of the POS transactions list (a sales document).
class PosTransaction {
  final String id;
  final String documentId;
  final String type;
  final String status;
  final DateTime issueDate;
  final double total;
  final double balance;
  final String? notes;

  /// Set while accounts or a manager still have to approve the document.
  final String? pendingApprovalLabel;
  final String? customerName;
  final String? customerPhone;
  final String? createdById;
  final String? createdByName;

  const PosTransaction({
    required this.id,
    required this.documentId,
    required this.type,
    required this.status,
    required this.issueDate,
    required this.total,
    required this.balance,
    this.notes,
    this.pendingApprovalLabel,
    this.customerName,
    this.customerPhone,
    this.createdById,
    this.createdByName,
  });

  factory PosTransaction.fromJson(Map<String, dynamic> j) {
    final cust = j['customer'];
    final pending = j['pendingApproval'];
    final by = j['createdBy'];
    return PosTransaction(
      id: '${j['id'] ?? ''}',
      documentId: '${j['documentId'] ?? ''}',
      type: '${j['type'] ?? ''}',
      status: '${j['status'] ?? ''}',
      issueDate: DateTime.tryParse('${j['issueDate'] ?? ''}') ?? DateTime.now(),
      total: _num(j['total']),
      balance: _num(j['balance']),
      notes: j['notes']?.toString(),
      pendingApprovalLabel: pending is Map
          ? pending['label']?.toString()
          : null,
      customerName: cust is Map ? cust['name']?.toString() : null,
      customerPhone: cust is Map ? cust['phone']?.toString() : null,
      createdById: by is Map ? by['id']?.toString() : null,
      createdByName: by is Map ? by['name']?.toString() : null,
    );
  }

  bool get isEditable =>
      (type == 'DRAFT' || (type == 'QUOTE' && status != 'CONVERTED')) &&
      status != 'VOID';

  bool get isVoid => status == 'VOID';
}

enum _DocType { all, quote, draft, invoice, creditNote }

extension on _DocType {
  String get apiValue => switch (this) {
    _DocType.all => 'ALL',
    _DocType.quote => 'QUOTE',
    _DocType.draft => 'DRAFT',
    _DocType.invoice => 'INVOICE',
    _DocType.creditNote => 'CREDIT_NOTE',
  };

  String get label => switch (this) {
    _DocType.all => 'All Transactions',
    _DocType.quote => 'Sales Quotations',
    _DocType.draft => 'Sales Drafts',
    _DocType.invoice => 'Sales Invoices',
    _DocType.creditNote => 'Credit Notes',
  };
}

enum _SortKey {
  documentId,
  issueDate,
  customer,
  mobile,
  type,
  status,
  total,
  balance,
  remarks,
  createdBy,
}

class _Column {
  final _SortKey key;
  final String label;

  /// Fixed width, or null for the one column that takes the spare space.
  final double? width;
  final bool right;

  const _Column(this.key, this.label, this.width, {this.right = false});
}

const _columns = <_Column>[
  _Column(_SortKey.documentId, 'Ref. # (S/N)', 130),
  _Column(_SortKey.issueDate, 'Date', 90),
  _Column(_SortKey.customer, 'Customer', null),
  _Column(_SortKey.mobile, 'Mobile #', 120),
  _Column(_SortKey.type, 'Type', 110),
  _Column(_SortKey.status, 'Status', 150),
  _Column(_SortKey.total, 'Amount', 120, right: true),
  _Column(_SortKey.balance, 'Balance', 120, right: true),
  _Column(_SortKey.remarks, 'Remarks', 180),
  _Column(_SortKey.createdBy, 'Invoiced By', 140),
];

/// Width the table needs before it scrolls sideways (fixed columns plus a
/// minimum for the Customer column).
final double _tableMinWidth =
    _columns.fold<double>(0, (s, c) => s + (c.width ?? 220));

Object _sortValue(PosTransaction d, _SortKey key) => switch (key) {
  _SortKey.documentId => d.documentId.toLowerCase(),
  _SortKey.issueDate => d.issueDate.millisecondsSinceEpoch,
  _SortKey.customer => (d.customerName ?? 'counter customer').toLowerCase(),
  _SortKey.mobile => d.customerPhone ?? '',
  _SortKey.type => d.type,
  _SortKey.status => d.status,
  _SortKey.total => d.total,
  _SortKey.balance => d.balance,
  _SortKey.remarks => (d.notes ?? '').toLowerCase(),
  _SortKey.createdBy => (d.createdByName ?? '').toLowerCase(),
};

int _compare(Object a, Object b) =>
    (a is num && b is num) ? a.compareTo(b) : '$a'.compareTo('$b');

// ── Screen ────────────────────────────────────────────────────────────────────

/// The POS home screen: a full-screen list of the signed-in salesman's
/// transactions, with a Transactions menu to start a Sales Quotation or a
/// Credit Note. Matches `frontend/app/dashboard/pos/transactions/page.tsx`.
///
/// The overview account (sales manager or admin) sees every salesman's
/// transactions, with a User filter, and cannot start or change anything.
class PosTransactionsScreen extends ConsumerStatefulWidget {
  const PosTransactionsScreen({super.key});

  @override
  ConsumerState<PosTransactionsScreen> createState() =>
      _PosTransactionsScreenState();
}

class _PosTransactionsScreenState
    extends ConsumerState<PosTransactionsScreen> {
  _DocType _type = _DocType.all;
  DateTime _from = _today();
  DateTime _to = _today();
  bool _showCancelled = false;
  bool _counterOnly = false;
  String _userFilter = 'ALL';
  final _searchCtrl = TextEditingController();

  List<PosTransaction> _docs = const [];
  bool _loading = true;
  String? _error;
  String? _selectedId;
  _SortKey _sortKey = _SortKey.issueDate;
  bool _sortAsc = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _fetch();
    });
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _fetch() async {
    final user = ref.read(authControllerProvider).user;
    final branchId = user?.branchId;
    if (branchId == null) {
      setState(() => _loading = false);
      return;
    }
    final overview = isOverviewUser(user);
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final params = <String, dynamic>{
        'branchId': branchId,
        'limit': '500',
        // A salesman only ever sees their own transactions.
        if (!overview) 'salespersonOnly': 'true',
        if (_type != _DocType.all) 'type': _type.apiValue,
        'startDate': _isoDate(_from),
        'endDate': _isoDate(_to),
      };
      final res = await ref
          .read(apiClientProvider)
          .get<dynamic>('/sales-documents/documents', params: params);
      final raw = res.data;
      final list = raw is List
          ? raw
          : (raw is Map && raw['data'] is List
                ? raw['data'] as List
                : const []);
      final docs = list
          .whereType<Map<String, dynamic>>()
          .map(PosTransaction.fromJson)
          .toList();
      if (!mounted) return;
      setState(() {
        _docs = docs;
        _loading = false;
        _selectedId = null;
        if (_userFilter != 'ALL' &&
            !docs.any((d) => d.createdById == _userFilter)) {
          _userFilter = 'ALL';
        }
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = errorMessage(e);
      });
    }
  }

  List<PosTransaction> get _rows {
    final q = _searchCtrl.text.trim().toLowerCase();
    final filtered = _docs.where((d) {
      if (!_showCancelled && d.isVoid) return false;
      if (_counterOnly && d.customerName != null) return false;
      if (_userFilter != 'ALL' && d.createdById != _userFilter) return false;
      if (q.isEmpty) return true;
      return d.documentId.toLowerCase().contains(q) ||
          (d.customerName ?? '').toLowerCase().contains(q) ||
          (d.customerPhone ?? '').toLowerCase().contains(q);
    }).toList();
    filtered.sort((a, b) {
      final c = _compare(_sortValue(a, _sortKey), _sortValue(b, _sortKey));
      return _sortAsc ? c : -c;
    });
    return filtered;
  }

  /// Salesmen who appear in the loaded transactions (for the User filter).
  List<MapEntry<String, String>> get _salesmen {
    final byId = <String, String>{};
    for (final d in _docs) {
      final id = d.createdById;
      if (id != null && id.isNotEmpty) byId[id] = d.createdByName ?? 'Unknown';
    }
    return byId.entries.toList()
      ..sort((a, b) => a.value.compareTo(b.value));
  }

  void _toggleSort(_SortKey key) {
    setState(() {
      if (_sortKey == key) {
        _sortAsc = !_sortAsc;
      } else {
        _sortKey = key;
        _sortAsc = !(key == _SortKey.total ||
            key == _SortKey.balance ||
            key == _SortKey.issueDate);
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

  Future<void> _open(PosTransaction doc) async {
    final overview = isOverviewUser(ref.read(authControllerProvider).user);
    final messenger = ScaffoldMessenger.of(context);

    if (doc.isEditable && !overview) {
      // Wait for the catalogue so loaded lines use real stock and prices.
      try {
        await ref.read(allProductsProvider.future);
      } catch (_) {}
      if (!mounted) return;
      await loadDocumentIntoCart(context, ref, doc.id);
      if (!mounted) return;
      // Only leave the list if the document actually loaded into the cart.
      if (ref.read(editingDocIdProvider) == doc.id) context.go('/products');
    } else if (doc.type == 'INVOICE') {
      context.go('/invoices/${doc.id}');
    } else {
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            '${doc.documentId} cannot be opened here yet. Use the transactions panel in the POS.',
          ),
        ),
      );
    }
  }

  void _startQuotation() {
    ref.read(posDocModeProvider.notifier).set(PosDocMode.quote);
    ref.read(editingDocIdProvider.notifier).set(null);
    context.go('/products');
  }

  Future<void> _startCreditNote() async {
    await startCreditNote(context);
    if (mounted) _fetch();
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    final overview = isOverviewUser(user);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final rows = _rows;
    final selected = rows.where((d) => d.id == _selectedId).firstOrNull;
    final totalAmount = rows.fold<double>(0, (s, d) => s + d.total);

    final subtitle = [
      'Welcome, ${user?.fullName ?? user?.username ?? ''}',
      if (user?.branchName != null) '[${user!.branchName}]',
      if (overview) '· all salesmen (view only)',
    ].join(' ');

    return Scaffold(
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Menu
            Container(
              color: colors.surfaceContainerLow,
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              child: Row(
                children: [
                  PopupMenuButton<String>(
                    enabled: !overview,
                    tooltip: 'Transactions',
                    onSelected: (v) {
                      if (v == 'quote') _startQuotation();
                      if (v == 'credit_note') _startCreditNote();
                    },
                    itemBuilder: (_) => const [
                      PopupMenuItem(
                        value: 'quote',
                        child: Text('Sales Quotation'),
                      ),
                      PopupMenuItem(
                        value: 'credit_note',
                        child: Text('Credit Note'),
                      ),
                    ],
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 10,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            'Transactions',
                            style: TextStyle(
                              fontWeight: FontWeight.w600,
                              color: overview
                                  ? colors.onSurface.withValues(alpha: 0.38)
                                  : null,
                            ),
                          ),
                          const Icon(Icons.arrow_drop_down, size: 20),
                        ],
                      ),
                    ),
                  ),
                  TextButton(
                    onPressed: () => context.go('/products'),
                    child: const Text('Point of Sale'),
                  ),
                  if (overview)
                    TextButton(
                      onPressed: () => context.go('/pos/overview'),
                      child: const Text('Overview'),
                    ),
                  TextButton(
                    onPressed: () => exitPos(context, ref),
                    child: const Text('Exit'),
                  ),
                ],
              ),
            ),
            PosHeaderBar(
              subtitle: subtitle,
              actions: [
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
            _buildFilters(context, overview),
            Container(
              color: const Color(0xFF0F172A),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              child: Row(
                children: [
                  PosHeaderButton(
                    icon: Icons.folder_open_outlined,
                    label: 'Open Transaction',
                    onPressed: selected == null ? null : () => _open(selected),
                  ),
                ],
              ),
            ),
            Expanded(child: _buildBody(context, user?.branchId, rows)),
            Container(
              color: colors.surfaceContainerLow,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    '${rows.length} transaction${rows.length == 1 ? '' : 's'} · double-click a row to open it',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                  Text(
                    'Total ${_kes(totalAmount)}',
                    style: theme.textTheme.bodySmall?.copyWith(
                      fontWeight: FontWeight.w700,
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

  Widget _buildFilters(BuildContext context, bool overview) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final fmt = DateFormat('yyyy-MM-dd');
    final salesmen = _salesmen;
    final userLabel = _userFilter == 'ALL'
        ? 'All salesmen'
        : (salesmen
                  .where((e) => e.key == _userFilter)
                  .map((e) => e.value)
                  .firstOrNull ??
              'All salesmen');

    Widget check(String label, bool value, ValueChanged<bool> onChanged) {
      return InkWell(
        onTap: () => onChanged(!value),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            SizedBox(
              width: 28,
              height: 28,
              child: Checkbox(
                value: value,
                onChanged: (v) => onChanged(v ?? false),
              ),
            ),
            Text(label, style: theme.textTheme.bodySmall),
          ],
        ),
      );
    }

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      child: Wrap(
        spacing: 14,
        runSpacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          SizedBox(
            width: 200,
            child: DropdownButtonFormField<_DocType>(
              initialValue: _type,
              isDense: true,
              items: [
                for (final t in _DocType.values)
                  DropdownMenuItem(value: t, child: Text(t.label)),
              ],
              onChanged: (v) {
                if (v == null) return;
                setState(() => _type = v);
                _fetch();
              },
            ),
          ),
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
          Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              check(
                'Show Cancelled Transactions',
                _showCancelled,
                (v) => setState(() => _showCancelled = v),
              ),
              check(
                'Show Counter Sales Only',
                _counterOnly,
                (v) => setState(() => _counterOnly = v),
              ),
            ],
          ),
          if (overview)
            PopupMenuButton<String>(
              tooltip: 'Filter by salesman',
              onSelected: (v) => setState(() => _userFilter = v),
              itemBuilder: (_) => [
                const PopupMenuItem(value: 'ALL', child: Text('All salesmen')),
                for (final e in salesmen)
                  PopupMenuItem(value: e.key, child: Text(e.value)),
              ],
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  border: Border.all(color: colors.outlineVariant),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text('User: $userLabel'),
                    const Icon(Icons.arrow_drop_down, size: 20),
                  ],
                ),
              ),
            ),
          SizedBox(
            width: 260,
            child: TextField(
              controller: _searchCtrl,
              decoration: const InputDecoration(
                hintText: 'Ref. no., customer or mobile',
                prefixIcon: Icon(Icons.search, size: 18),
                isDense: true,
              ),
              onChanged: (_) => setState(() {}),
            ),
          ),
          const PosClock(),
        ],
      ),
    );
  }

  Widget _buildBody(
    BuildContext context,
    String? branchId,
    List<PosTransaction> rows,
  ) {
    final colors = Theme.of(context).colorScheme;

    if (branchId == null) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text(
            'This account has no branch, so there are no transactions to show.',
            textAlign: TextAlign.center,
          ),
        ),
      );
    }

    return LayoutBuilder(
      builder: (context, constraints) {
        final width = constraints.maxWidth < _tableMinWidth
            ? _tableMinWidth
            : constraints.maxWidth;
        return SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: SizedBox(
            width: width,
            child: Column(
              children: [
                _headerRow(context),
                Expanded(
                  child: _loading
                      ? const Center(child: CircularProgressIndicator())
                      : _error != null
                      ? Center(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                _error!,
                                style: TextStyle(color: colors.error),
                              ),
                              const SizedBox(height: 8),
                              FilledButton.tonal(
                                onPressed: _fetch,
                                child: const Text('Retry'),
                              ),
                            ],
                          ),
                        )
                      : rows.isEmpty
                      ? const Center(child: Text('No transactions found'))
                      : ListView.builder(
                          itemCount: rows.length,
                          itemBuilder: (_, i) => _row(context, rows[i]),
                        ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _headerRow(BuildContext context) {
    final theme = Theme.of(context);
    return Container(
      color: theme.colorScheme.surfaceContainerHigh,
      child: Row(
        children: [
          for (final c in _columns)
            _sized(
              c,
              InkWell(
                onTap: () => _toggleSort(c.key),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 10,
                  ),
                  child: Text(
                    '${c.label}${_sortKey == c.key ? (_sortAsc ? ' ▲' : ' ▼') : ''}',
                    textAlign: c.right ? TextAlign.right : TextAlign.left,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.labelLarge?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _sized(_Column c, Widget child) =>
      c.width == null ? Expanded(child: child) : SizedBox(width: c.width, child: child);

  Widget _row(BuildContext context, PosTransaction d) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final selected = d.id == _selectedId;
    final base = d.isVoid
        ? TextStyle(
            color: colors.onSurfaceVariant,
            decoration: TextDecoration.lineThrough,
          )
        : const TextStyle();

    Widget cell(
      _Column c,
      String text, {
      TextStyle? style,
      Widget? custom,
    }) {
      return _sized(
        c,
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          child:
              custom ??
              Text(
                text,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                textAlign: c.right ? TextAlign.right : TextAlign.left,
                style: base.merge(style),
              ),
        ),
      );
    }

    final statusCell = d.pendingApprovalLabel != null
        ? Align(
            alignment: Alignment.centerLeft,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              decoration: BoxDecoration(
                color: const Color(0xFFFBBF24).withValues(alpha: 0.18),
                border: Border.all(color: const Color(0xFFFBBF24)),
                borderRadius: BorderRadius.circular(6),
              ),
              child: Text(
                d.pendingApprovalLabel!,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFFFBBF24),
                ),
              ),
            ),
          )
        : null;

    return InkWell(
      onTap: () => setState(() => _selectedId = d.id),
      onDoubleTap: () => _open(d),
      child: Container(
        decoration: BoxDecoration(
          color: selected
              ? const Color(0xFFFBBF24).withValues(alpha: 0.25)
              : null,
          border: Border(
            bottom: BorderSide(
              color: colors.outlineVariant.withValues(alpha: 0.5),
            ),
          ),
        ),
        child: Row(
          children: [
            cell(
              _columns[0],
              d.documentId,
              style: const TextStyle(
                fontFamily: 'monospace',
                fontWeight: FontWeight.w600,
              ),
            ),
            cell(_columns[1], DateFormat('dd/MM/yy').format(d.issueDate)),
            cell(
              _columns[2],
              d.customerName ?? 'Counter Customer',
              style: d.customerName == null
                  ? const TextStyle(fontStyle: FontStyle.italic)
                  : null,
            ),
            cell(_columns[3], d.customerPhone?.isNotEmpty == true ? d.customerPhone! : '-'),
            cell(_columns[4], d.type),
            cell(_columns[5], d.status, custom: statusCell),
            cell(_columns[6], _kes(d.total)),
            cell(_columns[7], _kes(d.balance)),
            cell(_columns[8], d.notes?.isNotEmpty == true ? d.notes! : '-'),
            cell(_columns[9], d.createdByName?.isNotEmpty == true ? d.createdByName! : '-'),
          ],
        ),
      ),
    );
  }
}
