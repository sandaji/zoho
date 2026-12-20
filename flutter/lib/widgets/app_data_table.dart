import 'package:material_ui/material_ui.dart';

/// Column definition for [AppDataTable], mirroring the web app's
/// TanStack Table column helper + `DataTableColumnHeader`.
class AppTableColumn<T> {
  final String label;
  final Widget Function(T row) cellBuilder;

  /// When provided, clicking this column's header sorts rows by the returned
  /// value (ascending on first tap, descending on second tap).
  final Comparable<Object?>? Function(T row)? sortKey;

  final bool numeric;

  const AppTableColumn({
    required this.label,
    required this.cellBuilder,
    this.sortKey,
    this.numeric = false,
  });
}

/// Reusable, sortable, paginated data table matching the web app's
/// `<Table>` + `<DataTableColumnHeader>` + `<DataTablePagination>` pattern.
///
/// Use this anywhere a web module renders a table so Flutter stays consistent.
class AppDataTable<T> extends StatefulWidget {
  final List<T> rows;
  final List<AppTableColumn<T>> columns;
  final int initialRowsPerPage;
  final List<int> rowsPerPageOptions;
  final String emptyMessage;
  final IconData emptyIcon;
  final ValueChanged<T>? onRowTap;

  const AppDataTable({
    super.key,
    required this.rows,
    required this.columns,
    this.initialRowsPerPage = 10,
    this.rowsPerPageOptions = const [10, 20, 50],
    this.emptyMessage = 'No records found.',
    this.emptyIcon = Icons.inbox_outlined,
    this.onRowTap,
  });

  @override
  State<AppDataTable<T>> createState() => _AppDataTableState<T>();
}

class _AppDataTableState<T> extends State<AppDataTable<T>> {
  int? _sortColumnIndex;
  bool _sortAscending = true;
  late int _rowsPerPage;
  int _pageIndex = 0;

  @override
  void initState() {
    super.initState();
    _rowsPerPage = widget.initialRowsPerPage;
  }

  @override
  void didUpdateWidget(covariant AppDataTable<T> oldWidget) {
    super.didUpdateWidget(oldWidget);
    final totalPages = _totalPages(widget.rows.length);
    if (_pageIndex >= totalPages) {
      _pageIndex = totalPages > 0 ? totalPages - 1 : 0;
    }
  }

  int _totalPages(int totalRows) =>
      totalRows == 0 ? 1 : (totalRows / _rowsPerPage).ceil();

  List<T> _sortedRows() {
    final copy = List<T>.from(widget.rows);
    final idx = _sortColumnIndex;
    if (idx == null || idx < 0 || idx >= widget.columns.length) return copy;

    final getter = widget.columns[idx].sortKey;
    if (getter == null) return copy;

    copy.sort((a, b) {
      final av = getter(a);
      final bv = getter(b);
      if (av == null && bv == null) return 0;
      if (av == null) return _sortAscending ? 1 : -1;
      if (bv == null) return _sortAscending ? -1 : 1;
      final cmp = Comparable.compare(av, bv);
      return _sortAscending ? cmp : -cmp;
    });
    return copy;
  }

  void _onSort(int columnIndex, bool ascending) {
    setState(() {
      _sortColumnIndex = columnIndex;
      _sortAscending = ascending;
      _pageIndex = 0;
    });
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;

    if (widget.rows.isEmpty) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(vertical: 48, horizontal: 24),
        decoration: BoxDecoration(
          color: colors.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: colors.outlineVariant.withValues(alpha: 0.7),
          ),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              widget.emptyIcon,
              size: 44,
              color: colors.onSurfaceVariant.withValues(alpha: 0.6),
            ),
            const SizedBox(height: 12),
            Text(
              widget.emptyMessage,
              style: TextStyle(color: colors.onSurfaceVariant),
              textAlign: TextAlign.center,
            ),
          ],
        ),
      );
    }

    final sorted = _sortedRows();
    final totalRows = sorted.length;
    final totalPages = _totalPages(totalRows);
    final safePage = _pageIndex.clamp(0, totalPages - 1);
    final start = safePage * _rowsPerPage;
    final end = (start + _rowsPerPage).clamp(0, totalRows);
    final pageRows = sorted.sublist(start, end);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          decoration: BoxDecoration(
            color: colors.surface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
              color: colors.outlineVariant.withValues(alpha: 0.7),
            ),
          ),
          clipBehavior: Clip.antiAlias,
          child: LayoutBuilder(
            builder: (context, constraints) => SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: ConstrainedBox(
                constraints: BoxConstraints(minWidth: constraints.maxWidth),
                child: DataTable(
                  sortColumnIndex: _sortColumnIndex,
                  sortAscending: _sortAscending,
                  showCheckboxColumn: false,
                  headingRowColor: WidgetStatePropertyAll(
                    colors.surfaceContainerLow,
                  ),
                  dividerThickness: 0.8,
                  horizontalMargin: 18,
                  columnSpacing: 24,
                  dataRowMinHeight: 52,
                  dataRowMaxHeight: 64,
                  headingTextStyle:
                      Theme.of(context).textTheme.bodySmall?.copyWith(
                            fontWeight: FontWeight.w700,
                            color: colors.onSurface,
                          ),
                  columns: [
                    for (var i = 0; i < widget.columns.length; i++)
                      DataColumn(
                        numeric: widget.columns[i].numeric,
                        onSort: widget.columns[i].sortKey != null
                            ? (colIdx, asc) => _onSort(colIdx, asc)
                            : null,
                        label: Text(widget.columns[i].label),
                      ),
                  ],
                  rows: [
                    for (final row in pageRows)
                      DataRow(
                        onSelectChanged: widget.onRowTap != null
                            ? (_) => widget.onRowTap!(row)
                            : null,
                        cells: [
                          for (final col in widget.columns)
                            DataCell(col.cellBuilder(row)),
                        ],
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
        const SizedBox(height: 12),

        // Pagination footer matching web DataTablePagination
        Wrap(
          spacing: 12,
          runSpacing: 8,
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text(
              'Showing ${start + 1}\u2013$end of $totalRows',
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: colors.onSurfaceVariant,
                  ),
            ),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Rows:',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: colors.onSurfaceVariant,
                      ),
                ),
                const SizedBox(width: 8),
                DropdownButton<int>(
                  value: widget.rowsPerPageOptions.contains(_rowsPerPage)
                      ? _rowsPerPage
                      : widget.rowsPerPageOptions.first,
                  isDense: true,
                  underline: const SizedBox.shrink(),
                  items: [
                    for (final opt in widget.rowsPerPageOptions)
                      DropdownMenuItem(value: opt, child: Text('$opt')),
                  ],
                  onChanged: (v) {
                    if (v == null) return;
                    setState(() {
                      _rowsPerPage = v;
                      _pageIndex = 0;
                    });
                  },
                ),
                const SizedBox(width: 12),
                Text(
                  'Page ${safePage + 1} of $totalPages',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: colors.onSurfaceVariant,
                      ),
                ),
                IconButton(
                  tooltip: 'Previous page',
                  visualDensity: VisualDensity.compact,
                  onPressed: safePage > 0
                      ? () => setState(() => _pageIndex = safePage - 1)
                      : null,
                  icon: const Icon(Icons.chevron_left),
                ),
                IconButton(
                  tooltip: 'Next page',
                  visualDensity: VisualDensity.compact,
                  onPressed: safePage < totalPages - 1
                      ? () => setState(() => _pageIndex = safePage + 1)
                      : null,
                  icon: const Icon(Icons.chevron_right),
                ),
              ],
            ),
          ],
        ),
      ],
    );
  }
}
