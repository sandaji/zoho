import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import 'purchasing_models.dart';

class PurchasingVendorsScreen extends ConsumerStatefulWidget {
  const PurchasingVendorsScreen({super.key});

  @override
  ConsumerState<PurchasingVendorsScreen> createState() =>
      _PurchasingVendorsScreenState();
}

class _PurchasingVendorsScreenState
    extends ConsumerState<PurchasingVendorsScreen> {
  final _searchCtrl = TextEditingController();

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  void _refresh() => ref.invalidate(vendorsProvider);

  Future<void> _openVendorDialog([Vendor? existing]) async {
    final saved = await showDialog<bool>(
      context: context,
      builder: (_) => _VendorFormDialog(existing: existing),
    );
    if (saved == true) _refresh();
  }

  Future<void> _deactivate(Vendor v) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Deactivate Vendor'),
        content: Text('Are you sure you want to deactivate "${v.name}"?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Deactivate'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await ref
          .read(apiClientProvider)
          .delete<dynamic>('/purchasing/vendors/${v.id}');
      _refresh();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Vendor deactivated')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(errorMessage(e))),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final vendorsAsync = ref.watch(vendorsProvider);
    final colors = Theme.of(context).colorScheme;
    final query = _searchCtrl.text.trim().toLowerCase();

    return AppShell(
      title: 'Vendors',
      actions: [
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: _refresh,
        ),
        const SizedBox(width: 8),
        FilledButton.icon(
          onPressed: () => _openVendorDialog(),
          icon: const Icon(Icons.add, size: 18),
          label: const Text('Add Vendor'),
        ),
        const SizedBox(width: 12),
      ],
      child: vendorsAsync.when(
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
        data: (vendors) {
          final filtered = vendors.where((v) {
            if (query.isEmpty) return true;
            return v.name.toLowerCase().contains(query) ||
                v.code.toLowerCase().contains(query) ||
                (v.email ?? '').toLowerCase().contains(query);
          }).toList();

          return RefreshIndicator(
            onRefresh: () async => _refresh(),
            child: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                Text(
                  'Vendors Directory',
                  style: Theme.of(context)
                      .textTheme
                      .headlineSmall
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 4),
                Text(
                  'Manage suppliers, payment terms, and delivery lead times.',
                  style: Theme.of(context)
                      .textTheme
                      .bodyMedium
                      ?.copyWith(color: colors.onSurfaceVariant),
                ),
                const SizedBox(height: 16),
                SizedBox(
                  width: 320,
                  child: TextField(
                    controller: _searchCtrl,
                    onChanged: (_) => setState(() {}),
                    decoration: InputDecoration(
                      hintText: 'Search by name, code, or email…',
                      prefixIcon: const Icon(Icons.search, size: 18),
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
                  child: AppDataTable<Vendor>(
                    rows: filtered,
                    emptyMessage: 'No vendors found.',
                    onRowTap: _openVendorDialog,
                    columns: [
                      AppTableColumn(
                        label: 'Code',
                        sortKey: (v) => v.code,
                        cellBuilder: (v) => Text(
                          v.code,
                          style: const TextStyle(fontFamily: 'monospace'),
                        ),
                      ),
                      AppTableColumn(
                        label: 'Name',
                        sortKey: (v) => v.name,
                        cellBuilder: (v) => Text(
                          v.name,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                      ),
                      AppTableColumn(
                        label: 'Contact',
                        sortKey: (v) => v.email ?? '',
                        cellBuilder: (v) => Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Text(v.email?.isNotEmpty == true ? v.email! : 'N/A'),
                            if (v.phone?.isNotEmpty == true)
                              Text(
                                v.phone!,
                                style: Theme.of(context)
                                    .textTheme
                                    .bodySmall
                                    ?.copyWith(color: colors.onSurfaceVariant),
                              ),
                          ],
                        ),
                      ),
                      AppTableColumn(
                        label: 'Terms',
                        sortKey: (v) => v.paymentTerms ?? '',
                        cellBuilder: (v) => Text(v.paymentTerms ?? '—'),
                      ),
                      AppTableColumn(
                        label: 'Lead Time',
                        numeric: true,
                        sortKey: (v) => v.leadTimeDays,
                        cellBuilder: (v) => Text('${v.leadTimeDays}d'),
                      ),
                      AppTableColumn(
                        label: 'Status',
                        sortKey: (v) => v.isActive ? 1 : 0,
                        cellBuilder: (v) => statusPill(
                          v.isActive ? 'ACTIVE' : 'INACTIVE',
                          v.isActive
                              ? const Color(0xFF34D399)
                              : const Color(0xFF94A3B8),
                        ),
                      ),
                      AppTableColumn(
                        label: 'Actions',
                        cellBuilder: (v) => Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            IconButton(
                              tooltip: 'Edit vendor',
                              icon: const Icon(Icons.edit_outlined, size: 18),
                              onPressed: () => _openVendorDialog(v),
                            ),
                            if (v.isActive)
                              IconButton(
                                tooltip: 'Deactivate vendor',
                                icon: Icon(Icons.delete_outline,
                                    size: 18, color: colors.error),
                                onPressed: () => _deactivate(v),
                              ),
                          ],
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

class _VendorFormDialog extends ConsumerStatefulWidget {
  final Vendor? existing;
  const _VendorFormDialog({this.existing});

  @override
  ConsumerState<_VendorFormDialog> createState() => _VendorFormDialogState();
}

class _VendorFormDialogState extends ConsumerState<_VendorFormDialog> {
  late final TextEditingController _codeCtrl;
  late final TextEditingController _nameCtrl;
  late final TextEditingController _emailCtrl;
  late final TextEditingController _phoneCtrl;
  late final TextEditingController _termsCtrl;
  late final TextEditingController _leadCtrl;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final e = widget.existing;
    _codeCtrl = TextEditingController(text: e?.code ?? '');
    _nameCtrl = TextEditingController(text: e?.name ?? '');
    _emailCtrl = TextEditingController(text: e?.email ?? '');
    _phoneCtrl = TextEditingController(text: e?.phone ?? '');
    _termsCtrl = TextEditingController(text: e?.paymentTerms ?? 'NET 30');
    _leadCtrl = TextEditingController(text: '${e?.leadTimeDays ?? 7}');
  }

  @override
  void dispose() {
    _codeCtrl.dispose();
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _phoneCtrl.dispose();
    _termsCtrl.dispose();
    _leadCtrl.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_nameCtrl.text.trim().isEmpty || _codeCtrl.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Code and Name are required')),
      );
      return;
    }
    setState(() => _saving = true);
    final body = {
      'code': _codeCtrl.text.trim(),
      'name': _nameCtrl.text.trim(),
      'email': _emailCtrl.text.trim(),
      'phone': _phoneCtrl.text.trim(),
      'paymentTerms': _termsCtrl.text.trim(),
      'leadTimeDays': int.tryParse(_leadCtrl.text) ?? 0,
    };
    try {
      final api = ref.read(apiClientProvider);
      if (widget.existing == null) {
        await api.post<dynamic>('/purchasing/vendors', data: body);
      } else {
        await api.patch<dynamic>(
          '/purchasing/vendors/${widget.existing!.id}',
          data: body,
        );
      }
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
    final isEdit = widget.existing != null;
    return AlertDialog(
      title: Text(isEdit ? 'Edit Vendor' : 'Add Vendor'),
      content: SizedBox(
        width: 440,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: _codeCtrl,
                decoration: const InputDecoration(
                  labelText: 'Vendor Code *',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _nameCtrl,
                decoration: const InputDecoration(
                  labelText: 'Vendor Name *',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _emailCtrl,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(
                  labelText: 'Email',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _phoneCtrl,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(
                  labelText: 'Phone',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _termsCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Payment Terms',
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: TextField(
                      controller: _leadCtrl,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: 'Lead Time (days)',
                        border: OutlineInputBorder(),
                      ),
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
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving ? null : _save,
          child: _saving
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : Text(isEdit ? 'Save Changes' : 'Create Vendor'),
        ),
      ],
    );
  }
}
