import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'finance_models.dart';

class FinanceGlScreen extends ConsumerStatefulWidget {
  const FinanceGlScreen({super.key});

  @override
  ConsumerState<FinanceGlScreen> createState() => _FinanceGlScreenState();
}

class _FinanceGlScreenState extends ConsumerState<FinanceGlScreen> {
  final _searchCtrl = TextEditingController();
  static final _currency = NumberFormat.currency(
    symbol: 'KES ',
    decimalDigits: 0,
  );
  static final _dateFmt = DateFormat('MMM dd, yyyy');

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  String _fmtDate(String raw) {
    final dt = DateTime.tryParse(raw);
    if (dt == null) return raw.isEmpty ? '-' : raw.split('T').first;
    return _dateFmt.format(dt);
  }

  Future<void> _openNewEntryDialog() async {
    final created = await showDialog<bool>(
      context: context,
      builder: (_) => const _NewJournalEntryDialog(),
    );
    if (created == true && mounted) {
      ref.invalidate(glEntriesProvider);
      ref.invalidate(financialSummaryProvider);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Journal entry posted successfully')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final entriesAsync = ref.watch(glEntriesProvider);
    final entries = entriesAsync.value ?? const <GlJournalEntry>[];
    final colors = Theme.of(context).colorScheme;
    final query = _searchCtrl.text.trim().toLowerCase();
    final now = DateTime.now();

    return AppShell(
      title: 'General Ledger',
      actions: [
        TextButton.icon(
          onPressed: _openNewEntryDialog,
          icon: const Icon(Icons.add, size: 18),
          label: const Text('New Entry'),
        ),
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(glEntriesProvider),
        ),
      ],
      child: RefreshIndicator(
        onRefresh: () async => ref.invalidate(glEntriesProvider),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'General Ledger',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              'View and manage all journal entries and financial transactions.',
              style: TextStyle(color: colors.onSurfaceVariant),
            ),
            const SizedBox(height: 20),

            // 3 Summary cards matching web
            LayoutBuilder(
              builder: (context, constraints) {
                final cols = constraints.maxWidth >= 700 ? 3 : 1;
                const spacing = 12.0;
                final width =
                    (constraints.maxWidth - spacing * (cols - 1)) / cols;
                return Wrap(
                  spacing: spacing,
                  runSpacing: spacing,
                  children: [
                    _GlSummaryCard(
                      width: width,
                      title: 'Total Entries',
                      value: '${entries.length}',
                      accent: Colors.blue.shade300,
                    ),
                    _GlSummaryCard(
                      width: width,
                      title: 'Active Fiscal Year',
                      value: '${now.year}',
                      accent: Colors.green.shade300,
                    ),
                    _GlSummaryCard(
                      width: width,
                      title: 'Open Period',
                      value: DateFormat('MMMM yyyy').format(now),
                      accent: Colors.amber.shade300,
                    ),
                  ],
                );
              },
            ),
            const SizedBox(height: 20),

            SizedBox(
              width: 380,
              child: TextField(
                controller: _searchCtrl,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(
                  hintText: 'Search entries, accounts, or references...',
                  prefixIcon: Icon(Icons.search),
                  isDense: true,
                ),
              ),
            ),
            const SizedBox(height: 16),

            entriesAsync.when(
              loading: () => const Center(
                child: Padding(
                  padding: EdgeInsets.all(48),
                  child: CircularProgressIndicator(),
                ),
              ),
              error: (err, _) => Card(
                color: colors.errorContainer,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(
                    'Failed to load journal entries: $err',
                    style: TextStyle(color: colors.onErrorContainer),
                  ),
                ),
              ),
              data: (rows) {
                final filtered = rows.where((e) {
                  if (query.isEmpty) return true;
                  return e.entryNo.toLowerCase().contains(query) ||
                      e.description.toLowerCase().contains(query) ||
                      e.accountName.toLowerCase().contains(query);
                }).toList();

                return AppDataTable<GlJournalEntry>(
                  rows: filtered,
                  emptyIcon: Icons.menu_book_outlined,
                  emptyMessage: 'No journal entries found.',
                  columns: [
                    AppTableColumn(
                      label: 'Date',
                      sortKey: (e) => e.entryDate,
                      cellBuilder: (e) => Text(_fmtDate(e.entryDate)),
                    ),
                    AppTableColumn(
                      label: 'Entry No',
                      sortKey: (e) => e.entryNo,
                      cellBuilder: (e) => Text(
                        e.entryNo,
                        style: const TextStyle(
                          fontFamily: 'monospace',
                          fontSize: 12,
                        ),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Account',
                      sortKey: (e) => e.accountName.toLowerCase(),
                      cellBuilder: (e) => Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(
                            e.accountName,
                            style: const TextStyle(fontWeight: FontWeight.w500),
                          ),
                          if (e.accountCode.isNotEmpty)
                            Text(
                              e.accountCode,
                              style: TextStyle(
                                fontFamily: 'monospace',
                                fontSize: 10,
                                color: colors.onSurfaceVariant,
                              ),
                            ),
                        ],
                      ),
                    ),
                    AppTableColumn(
                      label: 'Description',
                      cellBuilder: (e) => ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 220),
                        child: Text(
                          e.description,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(color: colors.onSurfaceVariant),
                        ),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Debit',
                      numeric: true,
                      sortKey: (e) => e.debit,
                      cellBuilder: (e) => Text(
                        e.debit > 0 ? _currency.format(e.debit) : '—',
                        style: TextStyle(
                          fontWeight: FontWeight.w600,
                          color: e.debit > 0
                              ? Colors.green.shade300
                              : colors.onSurfaceVariant,
                        ),
                      ),
                    ),
                    AppTableColumn(
                      label: 'Credit',
                      numeric: true,
                      sortKey: (e) => e.credit,
                      cellBuilder: (e) => Text(
                        e.credit > 0 ? _currency.format(e.credit) : '—',
                        style: TextStyle(
                          fontWeight: FontWeight.w600,
                          color: colors.onSurfaceVariant,
                        ),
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

class _GlSummaryCard extends StatelessWidget {
  final double width;
  final String title;
  final String value;
  final Color accent;

  const _GlSummaryCard({
    required this.width,
    required this.title,
    required this.value,
    required this.accent,
  });

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: width,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: accent,
                ),
              ),
              const SizedBox(height: 8),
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

class _NewJournalEntryDialog extends ConsumerStatefulWidget {
  const _NewJournalEntryDialog();

  @override
  ConsumerState<_NewJournalEntryDialog> createState() =>
      _NewJournalEntryDialogState();
}

class _JournalLineDraft {
  String accountId = '';
  final descCtrl = TextEditingController();
  final debitCtrl = TextEditingController();
  final creditCtrl = TextEditingController();

  double get debit => double.tryParse(debitCtrl.text.trim()) ?? 0;
  double get credit => double.tryParse(creditCtrl.text.trim()) ?? 0;

  void dispose() {
    descCtrl.dispose();
    debitCtrl.dispose();
    creditCtrl.dispose();
  }
}

class _NewJournalEntryDialogState
    extends ConsumerState<_NewJournalEntryDialog> {
  final _descCtrl = TextEditingController();
  String _date = DateTime.now().toIso8601String().split('T').first;
  String? _journalId;
  final List<_JournalLineDraft> _lines = [
    _JournalLineDraft(),
    _JournalLineDraft(),
  ];
  bool _submitting = false;
  String? _error;

  @override
  void dispose() {
    _descCtrl.dispose();
    for (final l in _lines) {
      l.dispose();
    }
    super.dispose();
  }

  double get _totalDebit => _lines.fold(0, (s, l) => s + l.debit);
  double get _totalCredit => _lines.fold(0, (s, l) => s + l.credit);
  bool get _isBalanced =>
      (_totalDebit - _totalCredit).abs() < 0.001 && _totalDebit > 0;

  Future<void> _submit() async {
    if (!_isBalanced) {
      setState(() => _error = 'Debits must equal Credits and be above zero.');
      return;
    }

    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      final api = ref.read(apiClientProvider);
      await api.post<dynamic>(
        '/finance/gl/entries',
        data: {
          'date': _date,
          'description': _descCtrl.text.trim(),
          if (_journalId != null) 'journalId': _journalId,
          'lines': [
            for (final l in _lines)
              {
                'accountId': l.accountId,
                'debit': l.debit,
                'credit': l.credit,
                'description': l.descCtrl.text.trim(),
              },
          ],
        },
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _submitting = false;
          _error = 'Failed to post entry: $e';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final journals = ref.watch(glJournalsProvider).value ?? const <GlJournal>[];
    final accounts = ref.watch(glAccountsProvider).value ?? const <GlAccount>[];
    final colors = Theme.of(context).colorScheme;

    return AlertDialog(
      title: const Text('Create Manual Journal Entry'),
      content: SizedBox(
        width: 560,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Record a manual adjustment. Debits must equal Credits.',
                style: TextStyle(color: colors.onSurfaceVariant, fontSize: 13),
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: TextFormField(
                      initialValue: _date,
                      decoration: const InputDecoration(
                        labelText: 'Entry Date (YYYY-MM-DD)',
                        isDense: true,
                      ),
                      onChanged: (v) => _date = v.trim(),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: _journalId,
                      decoration: const InputDecoration(
                        labelText: 'Journal',
                        isDense: true,
                      ),
                      items: [
                        for (final j in journals)
                          DropdownMenuItem(value: j.id, child: Text(j.name)),
                      ],
                      onChanged: (v) => setState(() => _journalId = v),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _descCtrl,
                decoration: const InputDecoration(
                  labelText: 'Description',
                  hintText: 'Reference or overall description',
                  isDense: true,
                ),
              ),
              const SizedBox(height: 16),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'Entry Lines',
                    style: TextStyle(fontWeight: FontWeight.w600),
                  ),
                  TextButton.icon(
                    onPressed: () =>
                        setState(() => _lines.add(_JournalLineDraft())),
                    icon: const Icon(Icons.add, size: 16),
                    label: const Text('Add Line'),
                  ),
                ],
              ),
              for (var i = 0; i < _lines.length; i++) ...[
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      flex: 3,
                      child: DropdownButtonFormField<String>(
                        initialValue: _lines[i].accountId.isEmpty
                            ? null
                            : _lines[i].accountId,
                        isExpanded: true,
                        decoration: const InputDecoration(
                          labelText: 'Account',
                          isDense: true,
                        ),
                        items: [
                          for (final a in accounts)
                            DropdownMenuItem(
                              value: a.id,
                              child: Text(
                                '${a.accountCode} — ${a.accountName}',
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 12),
                              ),
                            ),
                        ],
                        onChanged: (v) {
                          if (v != null) {
                            setState(() => _lines[i].accountId = v);
                          }
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: _lines[i].debitCtrl,
                        keyboardType: const TextInputType.numberWithOptions(
                          decimal: true,
                        ),
                        onChanged: (_) => setState(() {}),
                        decoration: const InputDecoration(
                          labelText: 'Debit',
                          isDense: true,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: _lines[i].creditCtrl,
                        keyboardType: const TextInputType.numberWithOptions(
                          decimal: true,
                        ),
                        onChanged: (_) => setState(() {}),
                        decoration: const InputDecoration(
                          labelText: 'Credit',
                          isDense: true,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
              const SizedBox(height: 14),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  Text(
                    'Debit: ${_totalDebit.toStringAsFixed(0)}',
                    style: TextStyle(
                      fontWeight: FontWeight.w600,
                      color: Colors.green.shade300,
                    ),
                  ),
                  const SizedBox(width: 16),
                  Text(
                    'Credit: ${_totalCredit.toStringAsFixed(0)}',
                    style: TextStyle(
                      fontWeight: FontWeight.w600,
                      color: _isBalanced
                          ? Colors.green.shade300
                          : Colors.red.shade300,
                    ),
                  ),
                ],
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
          onPressed: _submitting ? null : () => Navigator.of(context).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: (_submitting || !_isBalanced) ? null : _submit,
          child: Text(_submitting ? 'Posting...' : 'Post Entry'),
        ),
      ],
    );
  }
}
