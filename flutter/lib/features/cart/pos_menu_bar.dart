import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../models/product.dart';
import '../auth/auth_controller.dart';
import '../customer/customer_select.dart';
import '../products/product_grid.dart';
import '../products/product_search.dart';
import 'sale_preview.dart';

// ── Types & helpers ───────────────────────────────────────────────────────────

enum _DocFilter { all, invoice, creditNote, quote, draft }

extension _DocFilterExt on _DocFilter {
  String get apiValue => switch (this) {
    _DocFilter.all => 'ALL',
    _DocFilter.invoice => 'INVOICE',
    _DocFilter.creditNote => 'CREDIT_NOTE',
    _DocFilter.quote => 'QUOTE',
    _DocFilter.draft => 'DRAFT',
  };

  String get label => switch (this) {
    _DocFilter.all => 'All Transactions',
    _DocFilter.invoice => 'Closed Invoices',
    _DocFilter.creditNote => 'Credit Notes',
    _DocFilter.quote => 'Quotations (Unconverted)',
    _DocFilter.draft => 'Sales Drafts',
  };
}

class _SalesDocItem {
  final String id;
  final String productId;
  final String description;
  final String? productName;
  final String? sku;
  final int quantity;
  final double unitPrice;
  final double taxRate;

  /// Discount on the whole invoice line (KSh).
  final double discount;

  const _SalesDocItem({
    required this.id,
    required this.productId,
    required this.description,
    this.productName,
    this.sku,
    required this.quantity,
    required this.unitPrice,
    required this.taxRate,
    this.discount = 0,
  });

  /// What crediting [qty] of this line returns to the customer. Mirrors the
  /// backend, which ignores prices in the request and gives back the line's
  /// own discount in proportion to the quantity.
  double creditAmount(int qty) {
    final gross = (unitPrice * qty).floorToDouble();
    final returnedDiscount =
        quantity > 0 ? (discount * qty / quantity).floorToDouble() : 0.0;
    return gross - returnedDiscount;
  }

  factory _SalesDocItem.fromJson(Map<String, dynamic> j) {
    final prod = j['product'] as Map<String, dynamic>?;
    return _SalesDocItem(
      id: '${j['id'] ?? ''}',
      productId: '${j['productId'] ?? ''}',
      description: '${j['description'] ?? ''}',
      productName: prod?['name']?.toString(),
      sku: prod?['sku']?.toString(),
      quantity: (j['quantity'] as num?)?.toInt() ?? 0,
      unitPrice: _toDouble(j['unitPrice']),
      taxRate: j['taxRate'] == null ? 0.16 : _toDouble(j['taxRate']),
      discount: _toDouble(j['discount']),
    );
  }
}

class _SalesDoc {
  final String id;
  final String documentId;
  final String type;
  final String status;
  final DateTime issueDate;
  final double total;
  final double balance;
  final String? pendingApprovalLabel;
  final String? customerId;
  final String? customerName;
  final List<_SalesDocItem> items;

  const _SalesDoc({
    required this.id,
    required this.documentId,
    required this.type,
    required this.status,
    required this.issueDate,
    required this.total,
    required this.balance,
    this.pendingApprovalLabel,
    this.customerId,
    this.customerName,
    required this.items,
  });

  bool get isEditable =>
      (type == 'DRAFT' || (type == 'QUOTE' && status != 'CONVERTED')) &&
      status != 'VOID';

  bool get canCredit =>
      type == 'INVOICE' &&
      (status == 'PAID' || status == 'PARTIALLY_PAID' || status == 'SENT');

  bool get canRecordPayment =>
      type == 'INVOICE' &&
      (status == 'SENT' || status == 'PARTIALLY_PAID') &&
      balance > 0;

  String get badgeLabel =>
      type == 'QUOTE' && status == 'CONVERTED' ? 'Quote → Invoice' : type;

  factory _SalesDoc.fromJson(Map<String, dynamic> j) {
    final cust = j['customer'] as Map<String, dynamic>?;
    final pending = j['pendingApproval'] as Map<String, dynamic>?;
    final rawItems = j['items'] as List? ?? const [];
    return _SalesDoc(
      id: '${j['id'] ?? ''}',
      documentId: '${j['documentId'] ?? ''}',
      type: '${j['type'] ?? ''}',
      status: '${j['status'] ?? ''}',
      issueDate: DateTime.tryParse('${j['issueDate'] ?? ''}') ?? DateTime.now(),
      total: _toDouble(j['total']),
      balance: _toDouble(j['balance']),
      pendingApprovalLabel: pending?['label']?.toString(),
      customerId: cust?['id']?.toString(),
      customerName: cust?['name']?.toString(),
      items: rawItems
          .whereType<Map<String, dynamic>>()
          .map(_SalesDocItem.fromJson)
          .toList(),
    );
  }
}

double _toDouble(dynamic v) =>
    v is num ? v.toDouble() : (double.tryParse('$v') ?? 0);

String _isoDate(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

String _formatKes(double amount) => 'KSh ${amount.toStringAsFixed(2)}';

/// Enforces the same credit window rule as `POSMenuBar.tsx`:
/// 6 months for named customers, 3 days for counter sales.
String? _checkCreditWindow(_SalesDoc doc) {
  final deadline = doc.customerId != null
      ? DateTime(doc.issueDate.year, doc.issueDate.month + 6, doc.issueDate.day)
      : doc.issueDate.add(const Duration(days: 3));
  if (DateTime.now().isAfter(deadline)) {
    return doc.customerId != null
        ? 'This invoice is older than 6 months, so a credit note can no longer be raised'
        : 'A counter sale can only be credited within 3 days of the purchase';
  }
  return null;
}

/// Loads a saved Draft or Quote directly into the POS cart so it can be edited
/// or converted to an invoice.
Future<void> loadDocumentIntoCart(
  BuildContext context,
  WidgetRef ref,
  String docId,
) async {
  final messenger = ScaffoldMessenger.of(context);
  try {
    final res = await ref
        .read(apiClientProvider)
        .get<dynamic>('/sales-documents/documents/$docId');
    final doc = res.data;
    if (doc is! Map<String, dynamic>) {
      messenger.showSnackBar(
        const SnackBar(content: Text('Failed to load document')),
      );
      return;
    }

    final type = doc['type']?.toString() ?? 'DRAFT';
    final rawItems = doc['items'] as List? ?? const [];
    final catalogue = ref.read(allProductsProvider).value ?? const <Product>[];
    final byId = {for (final p in catalogue) p.id: p};

    double itemDiscounts = 0;
    final loadedItems = <CartItem>[];
    for (final raw in rawItems.whereType<Map<String, dynamic>>()) {
      final pid = '${raw['productId'] ?? ''}';
      final prodMap = raw['product'] as Map<String, dynamic>?;
      final unitPrice = _toDouble(raw['unitPrice']);
      final discount = _toDouble(raw['discount']);
      itemDiscounts += discount;
      final existing = byId[pid];
      final product =
          existing ??
          Product(
            id: pid,
            name:
                prodMap?['name']?.toString() ??
                raw['description']?.toString() ??
                'Item',
            sku: prodMap?['sku']?.toString() ?? '',
            price: _toDouble(prodMap?['unit_price'] ?? unitPrice),
            stockQty: (prodMap?['available'] as num?)?.toInt() ?? 999,
            taxRate: raw['taxRate'] == null ? 0.16 : _toDouble(raw['taxRate']),
          );
      loadedItems.add(
        CartItem(
          product: product,
          qty: (raw['quantity'] as num?)?.toInt() ?? 1,
          unitPriceOverride: unitPrice,
          discount: discount,
        ),
      );
    }

    ref
        .read(posDocModeProvider.notifier)
        .set(type == 'QUOTE' ? PosDocMode.quote : PosDocMode.draft);
    ref.read(editingDocIdProvider.notifier).set(docId);

    final cartNotifier = ref.read(cartProvider.notifier);
    cartNotifier.clear();
    for (final item in loadedItems) {
      cartNotifier.addProduct(item.product);
      cartNotifier.updateQty(item.product.id, item.qty);
      if (item.unitPriceOverride != null) {
        cartNotifier.updatePrice(item.product.id, item.unitPriceOverride!);
      }
      if (item.discount > 0) {
        cartNotifier.setDiscount(item.product.id, item.discount);
      }
    }

    final docDiscount = _toDouble(doc['discount']);
    ref
        .read(orderDiscountProvider.notifier)
        .set((docDiscount - itemDiscounts).clamp(0, double.infinity));

    final cust = doc['customer'] as Map<String, dynamic>?;
    if (cust != null) {
      ref.read(selectedCustomerProvider.notifier).set(Customer.fromJson(cust));
    }

    messenger.showSnackBar(
      SnackBar(
        content: Text(
          'Loaded ${type.toLowerCase()}: ${doc['documentId'] ?? docId}',
        ),
      ),
    );
  } catch (e) {
    messenger.showSnackBar(
      SnackBar(content: Text('Failed to load document: ${errorMessage(e)}')),
    );
  }
}

/// Runs the credit note flow: look up the original invoice by number, then
/// choose the items to return. Shared by the POS menu bar and the POS
/// transactions list.
Future<void> startCreditNote(BuildContext context) async {
  final inv = await showDialog<_SalesDoc>(
    context: context,
    builder: (_) => const _CreditNoteLookupDialog(),
  );
  if (inv == null || !context.mounted) return;
  await showDialog<void>(
    context: context,
    builder: (_) => _CreditNoteDialog(invoice: inv),
  );
}

// ── Menu bar widget ───────────────────────────────────────────────────────────

/// Matches web `POSMenuBar.tsx`: quick navigation, Master -> New Customer,
/// Transactions slide-over with date filter and search, branch/user live clock,
/// and the green New Document chooser button.
class PosMenuBar extends ConsumerStatefulWidget {
  const PosMenuBar({super.key});

  @override
  ConsumerState<PosMenuBar> createState() => _PosMenuBarState();
}

class _PosMenuBarState extends ConsumerState<PosMenuBar> {
  Timer? _clockTimer;
  Timer? _searchDebounce;
  DateTime _now = DateTime.now();
  DateTime? _fromDate;
  DateTime? _toDate;
  bool _searchOpen = false;
  final _searchCtrl = TextEditingController();
  final _searchFocus = FocusNode();

  @override
  void initState() {
    super.initState();
    final today = DateTime.now();
    _fromDate = DateTime(today.year, today.month, today.day);
    _toDate = DateTime(today.year, today.month, today.day);
    _clockTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() => _now = DateTime.now());
    });
  }

  @override
  void dispose() {
    _clockTimer?.cancel();
    _searchDebounce?.cancel();
    _searchCtrl.dispose();
    _searchFocus.dispose();
    super.dispose();
  }

  void _openTransactionsPanel(_DocFilter filter, {String initialSearch = ''}) {
    showDialog<void>(
      context: context,
      barrierColor: Colors.black54,
      builder: (_) => _TransactionsPanel(
        initialFilter: filter,
        fromDate: _fromDate,
        toDate: _toDate,
        initialSearch: initialSearch,
        onEditDocument: (id) => loadDocumentIntoCart(context, ref, id),
      ),
    );
  }

  Future<void> _openFilterDialog() async {
    final result = await showDialog<(DateTime?, DateTime?)>(
      context: context,
      builder: (_) => _DateFilterDialog(fromDate: _fromDate, toDate: _toDate),
    );
    if (result != null && mounted) {
      setState(() {
        _fromDate = result.$1;
        _toDate = result.$2;
      });
    }
  }

  Future<void> _openNewDocumentChooser() async {
    final choice = await showDialog<String>(
      context: context,
      builder: (_) => const _NewDocumentChooserDialog(),
    );
    if (choice == null || !mounted) return;
    if (choice == 'DRAFT') {
      ref.read(posDocModeProvider.notifier).set(PosDocMode.draft);
      ref.read(editingDocIdProvider.notifier).set(null);
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Draft mode activated')));
    } else if (choice == 'QUOTE') {
      ref.read(posDocModeProvider.notifier).set(PosDocMode.quote);
      ref.read(editingDocIdProvider.notifier).set(null);
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Quote mode activated')));
    } else if (choice == 'CREDIT_NOTE') {
      await startCreditNote(context);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    final hasDates = _fromDate != null || _toDate != null;
    final timeStr = DateFormat('HH:mm:ss').format(_now);

    return Card(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        child: Wrap(
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 8,
          runSpacing: 8,
          children: [
            OutlinedButton(
              onPressed: () => context.go('/pos/transactions'),
              style: OutlinedButton.styleFrom(
                minimumSize: const Size(0, 36),
                padding: const EdgeInsets.symmetric(horizontal: 12),
              ),
              child: const Text('Transactions list'),
            ),
            // Master dropdown
            PopupMenuButton<String>(
              tooltip: 'Master',
              onSelected: (v) async {
                if (v == 'new_customer') {
                  final messenger = ScaffoldMessenger.of(context);
                  final created = await showAddCustomerDialog(context);
                  if (created != null && mounted) {
                    ref.read(selectedCustomerProvider.notifier).set(created);
                    messenger.showSnackBar(
                      SnackBar(
                        content: Text('Customer "${created.name}" created'),
                      ),
                    );
                  }
                }
              },
              itemBuilder: (_) => const [
                PopupMenuItem(
                  value: 'new_customer',
                  child: Row(
                    children: [
                      Icon(Icons.person_add_alt_1_outlined, size: 18),
                      SizedBox(width: 8),
                      Text('New Customer'),
                    ],
                  ),
                ),
              ],
              child: _MenuChipButton(label: 'Master', showChevron: true),
            ),
            // Transactions dropdown
            PopupMenuButton<_DocFilter>(
              tooltip: 'Transactions',
              onSelected: (f) => _openTransactionsPanel(f),
              itemBuilder: (_) => [
                for (final f in [
                  _DocFilter.invoice,
                  _DocFilter.creditNote,
                  _DocFilter.quote,
                  _DocFilter.draft,
                  _DocFilter.all,
                ]) ...[
                  if (f == _DocFilter.creditNote) const PopupMenuDivider(),
                  PopupMenuItem(value: f, child: Text(f.label)),
                ],
              ],
              child: _MenuChipButton(label: 'Transactions', showChevron: true),
            ),
            // Filter button
            OutlinedButton.icon(
              onPressed: _openFilterDialog,
              icon: const Icon(Icons.tune, size: 16),
              label: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Text('Filter'),
                  if (hasDates) ...[
                    const SizedBox(width: 6),
                    Container(
                      width: 6,
                      height: 6,
                      decoration: const BoxDecoration(
                        color: Color(0xFFFBBF24),
                        shape: BoxShape.circle,
                      ),
                    ),
                  ],
                ],
              ),
              style: OutlinedButton.styleFrom(
                minimumSize: const Size(0, 36),
                padding: const EdgeInsets.symmetric(horizontal: 12),
              ),
            ),
            // Search toggle + input
            if (_searchOpen)
              SizedBox(
                width: 210,
                height: 36,
                child: TextField(
                  controller: _searchCtrl,
                  focusNode: _searchFocus,
                  decoration: InputDecoration(
                    hintText: 'Invoice no. or customer…',
                    isDense: true,
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 8,
                    ),
                    suffixIcon: IconButton(
                      icon: const Icon(Icons.close, size: 16),
                      padding: EdgeInsets.zero,
                      onPressed: () {
                        setState(() {
                          _searchOpen = false;
                          _searchCtrl.clear();
                        });
                      },
                    ),
                  ),
                  onSubmitted: (v) {
                    _openTransactionsPanel(
                      _DocFilter.all,
                      initialSearch: v.trim(),
                    );
                  },
                ),
              )
            else
              OutlinedButton.icon(
                onPressed: () {
                  setState(() => _searchOpen = true);
                  WidgetsBinding.instance.addPostFrameCallback(
                    (_) => _searchFocus.requestFocus(),
                  );
                },
                icon: const Icon(Icons.search, size: 16),
                label: const Text('Search'),
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size(0, 36),
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                ),
              ),
            // Branch • User • Live clock
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    '${user?.branchName ?? "Main Branch"} • ${user?.fullName ?? ""}',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    timeStr,
                    style: theme.textTheme.bodySmall?.copyWith(
                      fontWeight: FontWeight.w700,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ],
              ),
            ),
            // New document button (matches emerald web button)
            FilledButton.icon(
              onPressed: _openNewDocumentChooser,
              icon: const Icon(Icons.note_add_outlined, size: 16),
              label: const Text('New document'),
              style: FilledButton.styleFrom(
                minimumSize: const Size(0, 36),
                backgroundColor: const Color(0xFF059669),
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 12),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _MenuChipButton extends StatelessWidget {
  final String label;
  final bool showChevron;
  const _MenuChipButton({required this.label, this.showChevron = false});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Container(
      height: 36,
      padding: const EdgeInsets.symmetric(horizontal: 12),
      decoration: BoxDecoration(
        border: Border.all(color: colors.outlineVariant),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            label,
            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
          ),
          if (showChevron) ...[
            const SizedBox(width: 4),
            const Icon(Icons.keyboard_arrow_down, size: 16),
          ],
        ],
      ),
    );
  }
}

// ── Date filter dialog ────────────────────────────────────────────────────────

class _DateFilterDialog extends StatefulWidget {
  final DateTime? fromDate;
  final DateTime? toDate;
  const _DateFilterDialog({this.fromDate, this.toDate});

  @override
  State<_DateFilterDialog> createState() => _DateFilterDialogState();
}

class _DateFilterDialogState extends State<_DateFilterDialog> {
  DateTime? _from;
  DateTime? _to;

  @override
  void initState() {
    super.initState();
    _from = widget.fromDate;
    _to = widget.toDate;
  }

  Future<void> _pick({required bool isFrom}) async {
    final now = DateTime.now();
    final initial = (isFrom ? _from : _to) ?? now;
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(2020),
      lastDate: DateTime(now.year + 2),
    );
    if (picked != null) {
      setState(() {
        if (isFrom) {
          _from = picked;
        } else {
          _to = picked;
        }
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final fmt = DateFormat('yyyy-MM-dd');
    return AlertDialog(
      title: const Text('Filter by Date Range'),
      content: SizedBox(
        width: 300,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            OutlinedButton.icon(
              onPressed: () => _pick(isFrom: true),
              icon: const Icon(Icons.calendar_today_outlined, size: 16),
              label: Text(
                'From: ${_from != null ? fmt.format(_from!) : "Any"}',
              ),
            ),
            const SizedBox(height: 10),
            OutlinedButton.icon(
              onPressed: () => _pick(isFrom: false),
              icon: const Icon(Icons.calendar_today_outlined, size: 16),
              label: Text('To: ${_to != null ? fmt.format(_to!) : "Any"}'),
            ),
            if (_from != null || _to != null) ...[
              const SizedBox(height: 8),
              TextButton.icon(
                onPressed: () => setState(() {
                  _from = null;
                  _to = null;
                }),
                icon: const Icon(Icons.close, size: 16),
                label: const Text('Clear dates'),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(context, (_from, _to)),
          child: const Text('Apply'),
        ),
      ],
    );
  }
}

// ── New Document chooser ──────────────────────────────────────────────────────

class _NewDocumentChooserDialog extends StatelessWidget {
  const _NewDocumentChooserDialog();

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    return AlertDialog(
      title: const Text('New Document'),
      content: SizedBox(
        width: 560,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Choose what you\'re creating. Invoices are never created directly here — save a Draft or Quote first, then convert it to an Invoice when ready.',
              style: theme.textTheme.bodySmall?.copyWith(
                color: colors.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: _DocChoiceCard(
                    icon: Icons.edit_note,
                    title: 'Draft',
                    description: 'Save items for later. Converts to an invoice when ready.',
                    accent: const Color(0xFF94A3B8),
                    onTap: () => Navigator.pop(context, 'DRAFT'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _DocChoiceCard(
                    icon: Icons.description_outlined,
                    title: 'Quote',
                    description:
                        'Send a price quotation to a customer for approval.',
                    accent: const Color(0xFF60A5FA),
                    onTap: () => Navigator.pop(context, 'QUOTE'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _DocChoiceCard(
                    icon: Icons.receipt_long_outlined,
                    title: 'Credit Note',
                    description:
                        'Return items against an already-closed invoice.',
                    accent: const Color(0xFFFB7185),
                    onTap: () => Navigator.pop(context, 'CREDIT_NOTE'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _DocChoiceCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String description;
  final Color accent;
  final VoidCallback onTap;

  const _DocChoiceCard({
    required this.icon,
    required this.title,
    required this.description,
    required this.accent,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: accent.withValues(alpha: 0.1),
          border: Border.all(color: accent.withValues(alpha: 0.45), width: 1.5),
          borderRadius: BorderRadius.circular(12),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, color: accent, size: 24),
            const SizedBox(height: 8),
            Text(
              title,
              style: theme.textTheme.titleSmall?.copyWith(
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              description,
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ── Transactions slide-over panel ─────────────────────────────────────────────

class _TransactionsPanel extends ConsumerStatefulWidget {
  final _DocFilter initialFilter;
  final DateTime? fromDate;
  final DateTime? toDate;
  final String initialSearch;
  final ValueChanged<String> onEditDocument;

  const _TransactionsPanel({
    required this.initialFilter,
    required this.fromDate,
    required this.toDate,
    required this.initialSearch,
    required this.onEditDocument,
  });

  @override
  ConsumerState<_TransactionsPanel> createState() => _TransactionsPanelState();
}

class _TransactionsPanelState extends ConsumerState<_TransactionsPanel> {
  late _DocFilter _filter;
  late final TextEditingController _searchCtrl;
  List<_SalesDoc> _docs = const [];
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _filter = widget.initialFilter;
    _searchCtrl = TextEditingController(text: widget.initialSearch);
    _fetch();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _fetch() async {
    final branchId = ref.read(authControllerProvider).user?.branchId;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final params = <String, dynamic>{
        'salespersonOnly': 'true',
        'limit': '500',
        'branchId': ?branchId,
        if (_filter != _DocFilter.all) 'type': _filter.apiValue,
        if (widget.fromDate != null) 'startDate': _isoDate(widget.fromDate!),
        if (widget.toDate != null) 'endDate': _isoDate(widget.toDate!),
        if (_searchCtrl.text.trim().length >= 2)
          'search': _searchCtrl.text.trim(),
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
      var docs = list
          .whereType<Map<String, dynamic>>()
          .map(_SalesDoc.fromJson)
          .toList();
      final q = _searchCtrl.text.trim().toLowerCase();
      if (q.length >= 2) {
        docs = docs
            .where(
              (d) =>
                  d.documentId.toLowerCase().contains(q) ||
                  (d.customerName?.toLowerCase().contains(q) ?? false),
            )
            .toList();
      }
      if (mounted) {
        setState(() {
          _docs = docs;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _loading = false;
          _error = errorMessage(e);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final dateFmt = DateFormat('dd/MM/yyyy');

    return CallbackShortcuts(
      bindings: <ShortcutActivator, VoidCallback>{
        const SingleActivator(LogicalKeyboardKey.escape): () =>
            Navigator.pop(context),
      },
      child: Align(
        alignment: Alignment.centerRight,
        child: Material(
          color: colors.surface,
          elevation: 16,
          child: SizedBox(
            width: 860,
            height: double.infinity,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Header
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 18,
                    vertical: 12,
                  ),
                  decoration: BoxDecoration(
                    color: colors.surfaceContainerLow,
                    border: Border(
                      bottom: BorderSide(color: colors.outlineVariant),
                    ),
                  ),
                  child: Row(
                    children: [
                      Text(
                        'Transactions',
                        style: theme.textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Chip(
                        label: Text(_filter.label),
                        visualDensity: VisualDensity.compact,
                      ),
                      if (widget.fromDate != null || widget.toDate != null) ...[
                        const SizedBox(width: 8),
                        Text(
                          '${widget.fromDate != null ? _isoDate(widget.fromDate!) : "…"} → ${widget.toDate != null ? _isoDate(widget.toDate!) : "…"}',
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: colors.onSurfaceVariant,
                          ),
                        ),
                      ],
                      const Spacer(),
                      SizedBox(
                        width: 210,
                        height: 34,
                        child: TextField(
                          controller: _searchCtrl,
                          decoration: const InputDecoration(
                            hintText: 'Invoice no. or customer…',
                            prefixIcon: Icon(Icons.search, size: 16),
                            isDense: true,
                            contentPadding: EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 6,
                            ),
                          ),
                          onSubmitted: (_) => _fetch(),
                        ),
                      ),
                      const SizedBox(width: 8),
                      IconButton(
                        tooltip: 'Refresh',
                        icon: const Icon(Icons.refresh, size: 20),
                        onPressed: _fetch,
                      ),
                      IconButton(
                        tooltip: 'Close',
                        icon: const Icon(Icons.close, size: 20),
                        onPressed: () => Navigator.pop(context),
                      ),
                    ],
                  ),
                ),
                // Body
                Expanded(
                  child: _loading
                      ? const Center(child: CircularProgressIndicator())
                      : _error != null
                      ? Center(
                          child: Text(
                            _error!,
                            style: TextStyle(color: colors.error),
                          ),
                        )
                      : _docs.isEmpty
                      ? const Center(child: Text('No documents found'))
                      : ListView.separated(
                          padding: const EdgeInsets.all(12),
                          itemCount: _docs.length,
                          separatorBuilder: (_, _) => const Divider(height: 1),
                          itemBuilder: (_, i) {
                            final doc = _docs[i];
                            return Padding(
                              padding: const EdgeInsets.symmetric(
                                vertical: 8,
                                horizontal: 6,
                              ),
                              child: Row(
                                children: [
                                  SizedBox(
                                    width: 130,
                                    child: Text(
                                      doc.documentId,
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w700,
                                        fontFamily: 'monospace',
                                      ),
                                    ),
                                  ),
                                  SizedBox(
                                    width: 90,
                                    child: Text(
                                      dateFmt.format(doc.issueDate),
                                      style: theme.textTheme.bodySmall
                                          ?.copyWith(
                                            color: colors.onSurfaceVariant,
                                          ),
                                    ),
                                  ),
                                  Expanded(
                                    child: Text(
                                      doc.customerName ?? 'Counter Customer',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: doc.customerName == null
                                          ? TextStyle(
                                              fontStyle: FontStyle.italic,
                                              color: colors.onSurfaceVariant,
                                            )
                                          : null,
                                    ),
                                  ),
                                  SizedBox(
                                    width: 120,
                                    child: Text(
                                      doc.badgeLabel,
                                      style: theme.textTheme.labelSmall,
                                    ),
                                  ),
                                  SizedBox(
                                    width: 115,
                                    child: Text(
                                      doc.pendingApprovalLabel ?? doc.status,
                                      style: theme.textTheme.labelSmall
                                          ?.copyWith(
                                            color:
                                                doc.pendingApprovalLabel != null
                                                ? const Color(0xFFFBBF24)
                                                : colors.onSurfaceVariant,
                                          ),
                                    ),
                                  ),
                                  SizedBox(
                                    width: 105,
                                    child: Text(
                                      _formatKes(doc.total),
                                      textAlign: TextAlign.right,
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  if (doc.isEditable)
                                    IconButton(
                                      tooltip: 'Edit / Convert to Invoice',
                                      icon: const Icon(
                                        Icons.edit_outlined,
                                        size: 18,
                                      ),
                                      onPressed: () {
                                        Navigator.pop(context);
                                        widget.onEditDocument(doc.id);
                                      },
                                    ),
                                  if (doc.canCredit)
                                    IconButton(
                                      tooltip: 'Raise Credit Note',
                                      icon: const Icon(
                                        Icons.receipt_long_outlined,
                                        size: 18,
                                      ),
                                      onPressed: () async {
                                        Navigator.pop(context);
                                        await showDialog<void>(
                                          context: context,
                                          builder: (_) =>
                                              _CreditNoteDialog(invoice: doc),
                                        );
                                      },
                                    ),
                                  // Payments are handled by finance only.
                                  if (doc.canRecordPayment &&
                                      (ref
                                              .read(authControllerProvider)
                                              .user
                                              ?.can('finance.payment.record') ??
                                          false))
                                    IconButton(
                                      tooltip: 'Record Payment',
                                      icon: const Icon(
                                        Icons.payments_outlined,
                                        size: 18,
                                      ),
                                      onPressed: () async {
                                        Navigator.pop(context);
                                        await showDialog<void>(
                                          context: context,
                                          builder: (_) => _RecordPaymentDialog(
                                            invoice: doc,
                                          ),
                                        );
                                      },
                                    ),
                                  IconButton(
                                    tooltip: 'View',
                                    icon: const Icon(
                                      Icons.visibility_outlined,
                                      size: 18,
                                    ),
                                    onPressed: () {
                                      Navigator.pop(context);
                                      context.go('/invoices/${doc.id}');
                                    },
                                  ),
                                ],
                              ),
                            );
                          },
                        ),
                ),
                // Footer
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 18,
                    vertical: 10,
                  ),
                  decoration: BoxDecoration(
                    color: colors.surfaceContainerLow,
                    border: Border(
                      top: BorderSide(color: colors.outlineVariant),
                    ),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        '${_docs.length} document${_docs.length == 1 ? '' : 's'}',
                        style: theme.textTheme.labelSmall?.copyWith(
                          color: colors.onSurfaceVariant,
                        ),
                      ),
                      Text(
                        'Press Esc to close',
                        style: theme.textTheme.labelSmall?.copyWith(
                          color: colors.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

// ── Credit Note lookup dialog ─────────────────────────────────────────────────

class _CreditNoteLookupDialog extends ConsumerStatefulWidget {
  const _CreditNoteLookupDialog();

  @override
  ConsumerState<_CreditNoteLookupDialog> createState() =>
      _CreditNoteLookupDialogState();
}

class _CreditNoteLookupDialogState
    extends ConsumerState<_CreditNoteLookupDialog> {
  final _ctrl = TextEditingController();
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  Future<void> _find() async {
    final number = _ctrl.text.trim();
    if (number.length < 2) {
      setState(() => _error = 'Enter the original invoice number');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final branchId = ref.read(authControllerProvider).user?.branchId;
      final res = await ref
          .read(apiClientProvider)
          .get<dynamic>(
            '/sales-documents/documents',
            params: {
              'type': 'INVOICE',
              'search': number,
              'limit': '20',
              'salespersonOnly': 'true',
              'branchId': ?branchId,
            },
          );
      final raw = res.data;
      final list = raw is List
          ? raw
          : (raw is Map && raw['data'] is List
                ? raw['data'] as List
                : const []);
      final match = list
          .whereType<Map<String, dynamic>>()
          .map(_SalesDoc.fromJson)
          .where((d) => d.documentId.toLowerCase() == number.toLowerCase())
          .firstOrNull;
      if (match == null) {
        setState(
          () => _error =
              'No invoice with that number was found among your transactions',
        );
        return;
      }
      if (const {'VOID', 'DRAFT', 'PARKED', 'HELD'}.contains(match.status)) {
        setState(
          () => _error =
              'This invoice is ${match.status.toLowerCase()} and cannot be credited',
        );
        return;
      }
      final windowError = _checkCreditWindow(match);
      if (windowError != null) {
        setState(() => _error = windowError);
        return;
      }
      if (mounted) Navigator.pop(context, match);
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Credit Note'),
      content: SizedBox(
        width: 380,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextField(
              controller: _ctrl,
              autofocus: true,
              decoration: const InputDecoration(
                labelText: 'Original invoice number',
                hintText: 'e.g. INV-0042',
              ),
              onSubmitted: (_) => _find(),
            ),
            const SizedBox(height: 8),
            Text(
              'A credit note is allowed for 6 months if the customer is in the system, and for only 3 days for a counter sale.',
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: Theme.of(context).colorScheme.onSurfaceVariant,
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: 10),
              Text(
                _error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _loading ? null : () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _loading ? null : _find,
          child: Text(_loading ? 'Finding…' : 'Find invoice'),
        ),
      ],
    );
  }
}

// ── Credit Note creation dialog ───────────────────────────────────────────────

class _CreditNoteDialog extends ConsumerStatefulWidget {
  final _SalesDoc invoice;
  const _CreditNoteDialog({required this.invoice});

  @override
  ConsumerState<_CreditNoteDialog> createState() => _CreditNoteDialogState();
}

class _CreditNoteDialogState extends ConsumerState<_CreditNoteDialog> {
  final _reasonCtrl = TextEditingController();
  final Map<String, int> _returnQty = {};
  final Map<String, int> _alreadyCredited = {};
  String _settlement = 'CASH';
  bool _loading = true;
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    _settlement = widget.invoice.customerId != null ? 'ACCOUNT' : 'CASH';
    _loadPriorCredits();
  }

  @override
  void dispose() {
    _reasonCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadPriorCredits() async {
    try {
      final res = await ref
          .read(apiClientProvider)
          .get<dynamic>(
            '/sales-documents/documents',
            params: {
              'type': 'CREDIT_NOTE',
              'sourceDocumentId': widget.invoice.id,
            },
          );
      final raw = res.data;
      final list = raw is List
          ? raw
          : (raw is Map && raw['data'] is List
                ? raw['data'] as List
                : const []);
      for (final cn in list.whereType<Map<String, dynamic>>()) {
        for (final item
            in (cn['items'] as List? ?? const [])
                .whereType<Map<String, dynamic>>()) {
          final pid = '${item['productId'] ?? ''}';
          final q = ((item['quantity'] as num?)?.toInt() ?? 0).abs();
          _alreadyCredited[pid] = (_alreadyCredited[pid] ?? 0) + q;
        }
      }
    } catch (_) {
      // Non-fatal
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _submit() async {
    final messenger = ScaffoldMessenger.of(context);
    final items = widget.invoice.items
        .where((it) => (_returnQty[it.id] ?? 0) > 0)
        .map(
          (it) => {
            'productId': it.productId,
            'description': it.description,
            'quantity': _returnQty[it.id],
            'unitPrice': it.unitPrice,
            'taxRate': it.taxRate,
            'discount': 0,
          },
        )
        .toList();
    if (items.isEmpty) {
      messenger.showSnackBar(
        const SnackBar(content: Text('Select at least one item to return')),
      );
      return;
    }
    if (_reasonCtrl.text.trim().length < 10) {
      messenger.showSnackBar(
        const SnackBar(content: Text('Reason must be at least 10 characters')),
      );
      return;
    }
    setState(() => _submitting = true);
    try {
      final res = await ref
          .read(apiClientProvider)
          .post<dynamic>(
            '/sales-documents/invoices/${widget.invoice.id}/credit-notes',
            data: {
              'items': items,
              'reason': _reasonCtrl.text.trim(),
              'settlement': _settlement,
            },
          );
      final data = res.data as Map<String, dynamic>?;
      if (!mounted) return;
      Navigator.pop(context);
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            'Credit note ${data?['documentId'] ?? ''} sent for manager approval.',
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      messenger.showSnackBar(
        SnackBar(
          content: Text('Failed to create credit note: ${errorMessage(e)}'),
        ),
      );
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final inv = widget.invoice;
    return AlertDialog(
      title: Text('Credit Note — ${inv.documentId}'),
      content: SizedBox(
        width: 580,
        child: _loading
            ? const SizedBox(
                height: 120,
                child: Center(child: CircularProgressIndicator()),
              )
            : SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (final item in inv.items) ...[
                      Builder(
                        builder: (ctx) {
                          final credited =
                              _alreadyCredited[item.productId] ?? 0;
                          final remaining = (item.quantity - credited).clamp(
                            0,
                            item.quantity,
                          );
                          final qty = _returnQty[item.id] ?? 0;
                          return Padding(
                            padding: const EdgeInsets.symmetric(vertical: 6),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        item.productName ?? item.description,
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                      Text(
                                        'Invoiced: ${item.quantity} • Credited: $credited',
                                        style: Theme.of(ctx)
                                            .textTheme
                                            .labelSmall,
                                      ),
                                    ],
                                  ),
                                ),
                                IconButton(
                                  icon: const Icon(Icons.remove, size: 18),
                                  onPressed: qty > 0
                                      ? () => setState(
                                          () => _returnQty[item.id] = qty - 1,
                                        )
                                      : null,
                                ),
                                SizedBox(
                                  width: 28,
                                  child: Text(
                                    '$qty',
                                    textAlign: TextAlign.center,
                                  ),
                                ),
                                IconButton(
                                  icon: const Icon(Icons.add, size: 18),
                                  onPressed: qty < remaining
                                      ? () => setState(
                                          () => _returnQty[item.id] = qty + 1,
                                        )
                                      : null,
                                ),
                                SizedBox(
                                  width: 90,
                                  child: Text(
                                    _formatKes(item.creditAmount(qty)),
                                    textAlign: TextAlign.right,
                                  ),
                                ),
                              ],
                            ),
                          );
                        },
                      ),
                    ],
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      initialValue: _settlement,
                      decoration: const InputDecoration(
                        labelText: 'How is the customer paid back?',
                        isDense: true,
                      ),
                      items: [
                        if (inv.customerId != null)
                          const DropdownMenuItem(
                            value: 'ACCOUNT',
                            child: Text('Credit to customer account'),
                          ),
                        const DropdownMenuItem(
                          value: 'CASH',
                          child: Text('Cash refund'),
                        ),
                        const DropdownMenuItem(
                          value: 'GOODS',
                          child: Text('Goods of the same value'),
                        ),
                      ],
                      onChanged: (v) {
                        if (v != null) setState(() => _settlement = v);
                      },
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _reasonCtrl,
                      maxLines: 3,
                      decoration: const InputDecoration(
                        labelText: 'Reason (required)',
                        hintText: 'Why is this being returned/credited? (min. 10 characters)',
                      ),
                    ),
                  ],
                ),
              ),
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: (_submitting || _loading) ? null : _submit,
          style: FilledButton.styleFrom(
            backgroundColor: const Color(0xFFE11D48),
            foregroundColor: Colors.white,
          ),
          child: Text(_submitting ? 'Submitting…' : 'Raise Credit Note'),
        ),
      ],
    );
  }
}

// ── Record Payment (split / partial) dialog ───────────────────────────────────

class _PaymentLine {
  String method;
  double amount;
  String reference;
  _PaymentLine({this.amount = 0}) : method = 'cash', reference = '';
}

class _RecordPaymentDialog extends ConsumerStatefulWidget {
  final _SalesDoc invoice;
  const _RecordPaymentDialog({required this.invoice});

  @override
  ConsumerState<_RecordPaymentDialog> createState() =>
      _RecordPaymentDialogState();
}

class _RecordPaymentDialogState extends ConsumerState<_RecordPaymentDialog> {
  late final List<_PaymentLine> _lines;
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    _lines = [_PaymentLine(amount: widget.invoice.balance)];
  }

  double get _totalEntered => _lines.fold(0, (s, l) => s + l.amount);

  Future<void> _submit() async {
    final messenger = ScaffoldMessenger.of(context);
    final valid = _lines.where((l) => l.amount > 0).toList();
    if (valid.isEmpty) {
      messenger.showSnackBar(
        const SnackBar(content: Text('Enter at least one payment amount')),
      );
      return;
    }
    if (_totalEntered > widget.invoice.balance + 0.01) {
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            'Total entered (${_formatKes(_totalEntered)}) exceeds balance due (${_formatKes(widget.invoice.balance)})',
          ),
        ),
      );
      return;
    }
    setState(() => _submitting = true);
    try {
      // One payment per submit, so a failure never leaves a half-recorded set.
      final line = valid.first;
      await ref
          .read(apiClientProvider)
          .post<dynamic>(
            '/sales-documents/documents/${widget.invoice.id}/payments',
            data: {
              'amount': line.amount,
              'payment_method': line.method,
              if (line.reference.trim().isNotEmpty)
                'reference': line.reference.trim(),
            },
          );
      if (!mounted) return;
      Navigator.pop(context);
      final remaining = widget.invoice.balance - _totalEntered;
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            remaining <= 0.01
                ? 'Invoice ${widget.invoice.documentId} fully paid'
                : 'Payment recorded — balance remaining: ${_formatKes(remaining)}',
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      messenger.showSnackBar(
        SnackBar(content: Text('Failed to record payment: ${errorMessage(e)}')),
      );
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final inv = widget.invoice;
    final remaining = inv.balance - _totalEntered;

    return AlertDialog(
      title: Text('Record Payment — ${inv.documentId}'),
      content: SizedBox(
        width: 500,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Theme.of(context).colorScheme.surfaceContainerLow,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    _MiniStat('Invoice Total', _formatKes(inv.total)),
                    _MiniStat(
                      'Already Paid',
                      _formatKes(inv.total - inv.balance),
                    ),
                    _MiniStat('Balance Due', _formatKes(inv.balance)),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              const Text(
                'Payment',
                style: TextStyle(fontWeight: FontWeight.w600, fontSize: 12),
              ),
              for (int i = 0; i < _lines.length; i++) ...[
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 130,
                        child: DropdownButtonFormField<String>(
                          initialValue: _lines[i].method,
                          isDense: true,
                          items: const [
                            DropdownMenuItem(
                              value: 'cash',
                              child: Text('Cash'),
                            ),
                            DropdownMenuItem(
                              value: 'card',
                              child: Text('Card'),
                            ),
                            DropdownMenuItem(
                              value: 'mpesa',
                              child: Text('M-Pesa'),
                            ),
                            DropdownMenuItem(
                              value: 'cheque',
                              child: Text('Cheque'),
                            ),
                            DropdownMenuItem(
                              value: 'bank_transfer',
                              child: Text('Bank'),
                            ),
                          ],
                          onChanged: (v) {
                            if (v != null) {
                              setState(() => _lines[i].method = v);
                            }
                          },
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextFormField(
                          initialValue: _lines[i].amount == 0
                              ? ''
                              : _lines[i].amount.toStringAsFixed(2),
                          keyboardType: const TextInputType.numberWithOptions(
                            decimal: true,
                          ),
                          decoration: const InputDecoration(
                            hintText: 'Amount',
                            isDense: true,
                          ),
                          onChanged: (v) => setState(
                            () => _lines[i].amount =
                                double.tryParse(v.trim()) ?? 0,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      SizedBox(
                        width: 110,
                        child: TextFormField(
                          initialValue: _lines[i].reference,
                          decoration: const InputDecoration(
                            hintText: 'Ref (opt.)',
                            isDense: true,
                          ),
                          onChanged: (v) => _lines[i].reference = v,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 8),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('Total entered: ${_formatKes(_totalEntered)}'),
                  Text(
                    remaining > 0.01
                        ? 'Remaining: ${_formatKes(remaining)}'
                        : remaining < -0.01
                        ? 'Exceeds balance due'
                        : 'Fully settled',
                    style: TextStyle(
                      color: remaining < -0.01
                          ? Theme.of(context).colorScheme.error
                          : null,
                      fontWeight: remaining < -0.01 ? FontWeight.w700 : null,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _submitting ? null : _submit,
          style: FilledButton.styleFrom(
            backgroundColor: const Color(0xFF059669),
            foregroundColor: Colors.white,
          ),
          child: Text(_submitting ? 'Recording…' : 'Record Payment'),
        ),
      ],
    );
  }
}

class _MiniStat extends StatelessWidget {
  final String label;
  final String value;
  const _MiniStat(this.label, this.value);

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: Theme.of(context).textTheme.labelSmall),
        Text(value, style: const TextStyle(fontWeight: FontWeight.w700)),
      ],
    );
  }
}
