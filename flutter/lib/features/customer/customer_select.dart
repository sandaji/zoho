import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';

// ── Model + state ─────────────────────────────────────────────────────────────

/// An ERP customer.
class Customer {
  final String id;
  final String name;
  final String? phone;
  final String? email;

  const Customer({
    required this.id,
    required this.name,
    this.phone,
    this.email,
  });

  factory Customer.fromJson(Map<String, dynamic> json) => Customer(
    id: json['id'].toString(),
    name: '${json['name'] ?? ''}',
    phone: json['phone'] as String?,
    email: json['email'] as String?,
  );
}

/// The customer the current sale is for, or null for a counter (walk-in) sale.
class SelectedCustomerNotifier extends Notifier<Customer?> {
  @override
  Customer? build() => null;

  void set(Customer? customer) => state = customer;
}

final selectedCustomerProvider =
    NotifierProvider<SelectedCustomerNotifier, Customer?>(
      SelectedCustomerNotifier.new,
    );

// ── Row shown on the POS screen ───────────────────────────────────────────────

/// "Customer: Counter Sale [Select]" row, like the web POS. Shows the chosen
/// customer with Change and clear buttons.
class CustomerSelectRow extends ConsumerWidget {
  const CustomerSelectRow({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = Theme.of(context).colorScheme;
    final selected = ref.watch(selectedCustomerProvider);

    return Row(
      children: [
        Icon(Icons.person_outline, size: 19, color: colors.onSurfaceVariant),
        const SizedBox(width: 8),
        Text('Customer', style: Theme.of(context).textTheme.titleSmall),
        const SizedBox(width: 14),
        Expanded(
          child: selected == null
              ? const Align(
                  alignment: Alignment.centerLeft,
                  child: _CounterSaleBadge(),
                )
              : Row(
                  children: [
                    Flexible(
                      child: Text(
                        selected.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    if (selected.phone != null && selected.phone!.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(left: 10),
                        child: Text(
                          selected.phone!,
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(color: colors.onSurfaceVariant),
                        ),
                      ),
                  ],
                ),
        ),
        TextButton(
          onPressed: () => showCustomerPicker(context),
          child: Text(selected == null ? 'Select' : 'Change'),
        ),
        if (selected != null)
          IconButton(
            tooltip: 'Clear customer',
            icon: const Icon(Icons.close, size: 18),
            onPressed: () =>
                ref.read(selectedCustomerProvider.notifier).set(null),
          ),
      ],
    );
  }
}

class _CounterSaleBadge extends StatelessWidget {
  const _CounterSaleBadge();

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: const Color(0xFFFEF3C7),
        borderRadius: BorderRadius.circular(18),
      ),
      child: const Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.storefront_outlined, size: 15, color: Color(0xFF92400E)),
          SizedBox(width: 5),
          Text(
            'Counter Sale',
            style: TextStyle(
              color: Color(0xFF92400E),
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }
}

// ── Picker ────────────────────────────────────────────────────────────────────

Future<void> showCustomerPicker(BuildContext context) => showDialog<void>(
  context: context,
  builder: (_) => const _CustomerPickerDialog(),
);

Future<Customer?> showAddCustomerDialog(
  BuildContext context, {
  String initialName = '',
}) =>
    showDialog<Customer>(
      context: context,
      builder: (_) => _AddCustomerDialog(initialName: initialName),
    );

class _CustomerPickerDialog extends ConsumerStatefulWidget {
  const _CustomerPickerDialog();

  @override
  ConsumerState<_CustomerPickerDialog> createState() =>
      _CustomerPickerDialogState();
}

class _CustomerPickerDialogState extends ConsumerState<_CustomerPickerDialog> {
  final _ctrl = TextEditingController();
  Timer? _debounce;
  List<Customer> _results = const [];
  bool _searching = false;
  String? _error;

  @override
  void dispose() {
    _debounce?.cancel();
    _ctrl.dispose();
    super.dispose();
  }

  void _onChanged(String value) {
    _debounce?.cancel();
    final term = value.trim();
    if (term.length < 2) {
      setState(() {
        _results = const [];
        _searching = false;
        _error = null;
      });
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 300), () => _search(term));
  }

  Future<void> _search(String term) async {
    setState(() {
      _searching = true;
      _error = null;
    });
    try {
      final response = await ref
          .read(apiClientProvider)
          .get<dynamic>('/customers/search', params: {'q': term});
      // Ignore the answer if the cashier has typed something else since.
      if (!mounted || _ctrl.text.trim() != term) return;
      final data = response.data;
      setState(() {
        _results = data is List
            ? data
                  .whereType<Map<String, dynamic>>()
                  .map(Customer.fromJson)
                  .toList()
            : const [];
        _searching = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _searching = false;
        _error = errorMessage(e);
      });
    }
  }

  void _pick(Customer? customer) {
    ref.read(selectedCustomerProvider.notifier).set(customer);
    Navigator.pop(context);
  }

  Future<void> _addNew() async {
    final created = await showDialog<Customer>(
      context: context,
      builder: (_) => _AddCustomerDialog(initialName: _ctrl.text.trim()),
    );
    if (created != null && mounted) _pick(created);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final selected = ref.watch(selectedCustomerProvider);
    final term = _ctrl.text.trim();

    return Dialog(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 440, maxHeight: 600),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Select Customer',
                style: theme.textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: _ctrl,
                autofocus: true,
                decoration: const InputDecoration(
                  hintText: 'Search by name or phone...',
                  prefixIcon: Icon(Icons.search),
                  isDense: true,
                ),
                onChanged: _onChanged,
              ),
              const SizedBox(height: 12),
              // Counter sale = no customer.
              InkWell(
                borderRadius: BorderRadius.circular(12),
                onTap: () => _pick(null),
                child: Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFEF3C7).withValues(alpha: 0.12),
                    border: Border.all(
                      color: const Color(0xFFFBBF24).withValues(alpha: 0.5),
                      width: 1.5,
                    ),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Row(
                    children: [
                      const CircleAvatar(
                        backgroundColor: Color(0xFFFDE68A),
                        child: Icon(
                          Icons.storefront_outlined,
                          color: Color(0xFF92400E),
                        ),
                      ),
                      const SizedBox(width: 12),
                      const Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Counter Sale',
                              style: TextStyle(fontWeight: FontWeight.w600),
                            ),
                            Text('Counter customer'),
                          ],
                        ),
                      ),
                      if (selected == null)
                        const Icon(Icons.check, color: Color(0xFFFBBF24)),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 8),
              Flexible(
                child: _searching
                    ? const Padding(
                        padding: EdgeInsets.symmetric(vertical: 24),
                        child: Center(child: CircularProgressIndicator()),
                      )
                    : _error != null
                    ? Padding(
                        padding: const EdgeInsets.symmetric(vertical: 16),
                        child: Text(
                          _error!,
                          textAlign: TextAlign.center,
                          style: TextStyle(color: theme.colorScheme.error),
                        ),
                      )
                    : _results.isNotEmpty
                    ? ListView.separated(
                        shrinkWrap: true,
                        itemCount: _results.length,
                        separatorBuilder: (_, _) => const Divider(height: 1),
                        itemBuilder: (ctx, i) {
                          final c = _results[i];
                          return ListTile(
                            leading: const CircleAvatar(
                              child: Icon(Icons.person_outline),
                            ),
                            title: Text(c.name),
                            subtitle: Text(
                              (c.phone?.isNotEmpty ?? false)
                                  ? c.phone!
                                  : (c.email?.isNotEmpty ?? false)
                                  ? c.email!
                                  : 'No contact info',
                            ),
                            trailing: selected?.id == c.id
                                ? Icon(
                                    Icons.check,
                                    color: theme.colorScheme.primary,
                                  )
                                : null,
                            onTap: () => _pick(c),
                          );
                        },
                      )
                    : Padding(
                        padding: const EdgeInsets.symmetric(vertical: 16),
                        child: Text(
                          term.length >= 2
                              ? 'No customers found'
                              : 'Type to search customers...',
                          textAlign: TextAlign.center,
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ),
              ),
              const SizedBox(height: 8),
              OutlinedButton.icon(
                onPressed: _addNew,
                icon: const Icon(Icons.person_add_alt_1_outlined, size: 18),
                label: const Text('Add New Customer'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ── Add customer ──────────────────────────────────────────────────────────────

class _AddCustomerDialog extends ConsumerStatefulWidget {
  final String initialName;
  const _AddCustomerDialog({required this.initialName});

  @override
  ConsumerState<_AddCustomerDialog> createState() => _AddCustomerDialogState();
}

class _AddCustomerDialogState extends ConsumerState<_AddCustomerDialog> {
  late final TextEditingController _name;
  final _phone = TextEditingController();
  final _email = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _name = TextEditingController(text: widget.initialName);
  }

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _email.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      setState(() => _error = 'Enter the customer name');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final response = await ref
          .read(apiClientProvider)
          .post<dynamic>(
            '/customers',
            data: {
              'name': name,
              'phone': _phone.text.trim().isEmpty ? null : _phone.text.trim(),
              'email': _email.text.trim().isEmpty ? null : _email.text.trim(),
            },
          );
      if (!mounted) return;
      Navigator.pop(
        context,
        Customer.fromJson(response.data as Map<String, dynamic>),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = errorMessage(e);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Add New Customer'),
      content: SizedBox(
        width: 360,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextField(
              controller: _name,
              autofocus: true,
              decoration: const InputDecoration(labelText: 'Name *'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _phone,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(
                labelText: 'Phone',
                hintText: '0712 345 678',
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _email,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(
                labelText: 'Email',
                hintText: 'email@example.com',
              ),
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(
                  _error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _busy ? null : () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _busy ? null : _save,
          child: Text(_busy ? 'Adding...' : 'Add Customer'),
        ),
      ],
    );
  }
}
