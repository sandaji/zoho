import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../models/invoice.dart';
import '../../widgets/app_shell.dart';
import '../../features/invoice/invoice_controller.dart';
import 'credit_note_controller.dart';

class CreditNoteScreen extends ConsumerStatefulWidget {
  final String invoiceId;
  const CreditNoteScreen({super.key, required this.invoiceId});

  @override
  ConsumerState<CreditNoteScreen> createState() => _CreditNoteScreenState();
}

class _CreditNoteScreenState extends ConsumerState<CreditNoteScreen> {
  final _formKey = GlobalKey<FormState>();
  final _reasonCtrl = TextEditingController();
  final _customAmountCtrl = TextEditingController();

  /// Which line-item IDs are included in the credit (empty = full invoice).
  final Set<String> _selectedItemIds = {};

  bool _useCustomAmount = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref
          .read(invoiceControllerProvider.notifier)
          .loadInvoice(widget.invoiceId);
    });
  }

  @override
  void dispose() {
    _reasonCtrl.dispose();
    _customAmountCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit(Invoice invoice) async {
    if (!_formKey.currentState!.validate()) return;

    final items = _selectedItemIds
        .map((id) {
          final item =
              invoice.items.firstWhere((i) => i.id == id, orElse: () => throw StateError(''));
          return {'item_id': item.id, 'qty': item.qty};
        })
        .toList();

    final ok = await ref.read(creditNoteControllerProvider.notifier).issueCreditNote(
          invoiceId: invoice.id,
          reason: _reasonCtrl.text.trim(),
          items: items,
          customAmount: _useCustomAmount
              ? double.tryParse(_customAmountCtrl.text)
              : null,
        );

    if (ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Credit note issued successfully')),
      );
      context.pop();
    }
  }

  @override
  Widget build(BuildContext context) {
    final invoiceState = ref.watch(invoiceControllerProvider);
    final cnState = ref.watch(creditNoteControllerProvider);

    final invoice = invoiceState.invoice;
    final isLoading = cnState.status == CreditNoteStatus.loading;

    return AppShell(
      title: 'Credit Note — INV-${widget.invoiceId}',
      child: invoice == null
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Invoice summary
                    Card(
                      child: ListTile(
                        title: Text('INV-${invoice.id}'),
                        subtitle: Text(
                            '${invoice.customerName ?? 'Walk-in'}  ·  KSh ${invoice.total.toStringAsFixed(2)}'),
                        trailing: Text(invoice.status,
                            style: const TextStyle(fontSize: 12)),
                      ),
                    ),
                    const SizedBox(height: 16),

                    // Reason
                    TextFormField(
                      controller: _reasonCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Reason for credit *',
                        prefixIcon: Icon(Icons.edit_note),
                      ),
                      maxLines: 2,
                      validator: (v) => (v == null || v.trim().isEmpty)
                          ? 'Reason is required'
                          : null,
                    ),
                    const SizedBox(height: 20),

                    // Line items selection
                    Text('Select items to credit (leave all unchecked for full credit)',
                        style: Theme.of(context).textTheme.bodySmall),
                    const SizedBox(height: 6),
                    ...invoice.items.map((item) {
                      final checked = _selectedItemIds.contains(item.id);
                      return CheckboxListTile(
                        dense: true,
                        value: checked,
                        onChanged: (_) => setState(() => checked
                            ? _selectedItemIds.remove(item.id)
                            : _selectedItemIds.add(item.id)),
                        title: Text(item.name),
                        subtitle: Text(
                            '${item.qty} × KSh ${item.unitPrice.toStringAsFixed(2)}'),
                      );
                    }),
                    const SizedBox(height: 12),

                    // Custom amount toggle
                    SwitchListTile(
                      title: const Text('Override with custom amount'),
                      value: _useCustomAmount,
                      onChanged: (v) => setState(() => _useCustomAmount = v),
                    ),
                    if (_useCustomAmount) ...[
                      const SizedBox(height: 8),
                      TextFormField(
                        controller: _customAmountCtrl,
                        decoration: const InputDecoration(
                          labelText: 'Credit Amount (KSh)',
                          prefixIcon: Icon(Icons.attach_money),
                        ),
                        keyboardType: const TextInputType.numberWithOptions(
                            decimal: true),
                        validator: (v) {
                          if (!_useCustomAmount) return null;
                          final n = double.tryParse(v ?? '');
                          if (n == null || n <= 0) return 'Enter a valid amount';
                          if (n > invoice.total) {
                            return 'Cannot exceed invoice total (KSh ${invoice.total.toStringAsFixed(2)})';
                          }
                          return null;
                        },
                      ),
                    ],
                    const SizedBox(height: 24),

                    // Error
                    if (cnState.errorMessage != null)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: Text(
                          cnState.errorMessage!,
                          style: TextStyle(
                              color: Theme.of(context).colorScheme.error),
                        ),
                      ),

                    // Submit
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        icon: isLoading
                            ? const SizedBox(
                                height: 18,
                                width: 18,
                                child: CircularProgressIndicator(
                                    strokeWidth: 2),
                              )
                            : const Icon(Icons.assignment_return_outlined),
                        label: const Text('Issue Credit Note'),
                        onPressed: isLoading ? null : () => _submit(invoice),
                      ),
                    ),
                  ],
                ),
              ),
            ),
    );
  }
}
