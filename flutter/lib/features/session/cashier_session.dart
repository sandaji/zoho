import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/api_errors.dart';
import '../../core/local_db.dart';
import '../auth/auth_controller.dart';

// ── Model ─────────────────────────────────────────────────────────────────────

/// A cashier's open till session on the ERP. Cashiers must have one open
/// before the ERP accepts their sales; admins sell without one.
class CashierSession {
  final String id;
  final String number;
  final double openingBalance;
  final double expectedCash;
  final double totalSales;
  final int salesCount;

  const CashierSession({
    required this.id,
    required this.number,
    required this.openingBalance,
    required this.expectedCash,
    required this.totalSales,
    required this.salesCount,
  });

  factory CashierSession.fromJson(Map<String, dynamic> json) => CashierSession(
        id: json['id'] as String,
        number: (json['sessionNumber'] ?? '') as String,
        openingBalance: _d(json['openingBalance']),
        expectedCash: _d(json['expectedCash']),
        totalSales: _d(json['totalSales']),
        salesCount: (json['salesCount'] as num?)?.toInt() ?? 0,
      );

  static double _d(dynamic v) {
    if (v is num) return v.toDouble();
    return double.tryParse('$v') ?? 0;
  }
}

// ── Provider ──────────────────────────────────────────────────────────────────

/// The signed-in user's open session, or null if there isn't one.
/// Invalidate after opening/closing a till or completing a sale.
final currentSessionProvider = FutureProvider<CashierSession?>((ref) async {
  final api = ref.watch(apiClientProvider);
  final userId = ref.watch(authControllerProvider.select((s) => s.user?.id));
  if (userId == null) return null;

  final response = await api.get<dynamic>('/cashier/sessions/current');
  final data = response.data;
  if (data is Map<String, dynamic>) return CashierSession.fromJson(data);
  return null;
});

// ── Gate ──────────────────────────────────────────────────────────────────────

/// Shows [child] only when the cashier has an open till. Otherwise it shows a
/// prompt to open one. Admins pass straight through. If the server can't be
/// reached the cashier is let through so sales can queue offline; the ERP
/// checks the session when the sale syncs.
class SessionGate extends ConsumerWidget {
  final Widget child;
  const SessionGate({super.key, required this.child});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    if (user == null || user.isAdmin) return child;

    final session = ref.watch(currentSessionProvider);
    return session.when(
      skipLoadingOnRefresh: true,
      skipLoadingOnReload: true,
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (e, _) {
        if (isNetworkError(e)) return child;
        return Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.error_outline, size: 40),
              const SizedBox(height: 8),
              Text(errorMessage(e), textAlign: TextAlign.center),
              const SizedBox(height: 8),
              FilledButton.tonal(
                onPressed: () => ref.invalidate(currentSessionProvider),
                child: const Text('Retry'),
              ),
            ],
          ),
        );
      },
      data: (s) => s == null ? const _OpenSessionCard() : child,
    );
  }
}

class _OpenSessionCard extends ConsumerStatefulWidget {
  const _OpenSessionCard();

  @override
  ConsumerState<_OpenSessionCard> createState() => _OpenSessionCardState();
}

class _OpenSessionCardState extends ConsumerState<_OpenSessionCard> {
  final _floatCtrl = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _floatCtrl.dispose();
    super.dispose();
  }

  Future<void> _open() async {
    final amount = double.tryParse(_floatCtrl.text.trim());
    // The ERP rejects an opening float of 0, so ask for a real amount.
    if (amount == null || amount <= 0) {
      setState(() => _error = 'Enter your opening cash float (more than 0)');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(apiClientProvider)
          .post<dynamic>('/cashier/sessions/open', data: {'openingBalance': amount});
      ref.invalidate(currentSessionProvider);
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 380),
        child: Card(
          margin: const EdgeInsets.all(24),
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Icon(Icons.point_of_sale, size: 40),
                const SizedBox(height: 12),
                Text(
                  'Open your till',
                  style: Theme.of(context).textTheme.titleLarge,
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 4),
                const Text(
                  'Count the cash in the drawer and enter it to start selling.',
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 16),
                TextField(
                  controller: _floatCtrl,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(
                    labelText: 'Opening cash float (KSh)',
                    prefixIcon: Icon(Icons.payments_outlined),
                  ),
                  onSubmitted: (_) => _open(),
                ),
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 12),
                    child: Text(
                      _error!,
                      style:
                          TextStyle(color: Theme.of(context).colorScheme.error),
                      textAlign: TextAlign.center,
                    ),
                  ),
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: _busy ? null : _open,
                  child: _busy
                      ? const SizedBox(
                          height: 20,
                          width: 20,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Open till'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

// ── Close button ──────────────────────────────────────────────────────────────

/// App bar action that closes the cashier's till. Hidden for admins and when
/// no session is open.
class CloseSessionButton extends ConsumerWidget {
  const CloseSessionButton({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    if (user == null || user.isAdmin) return const SizedBox.shrink();

    final session = ref.watch(currentSessionProvider).value;
    if (session == null) return const SizedBox.shrink();

    return TextButton.icon(
      icon: const Icon(Icons.lock_clock_outlined),
      label: const Text('Close till'),
      onPressed: () => _close(context, ref, session),
    );
  }

  Future<void> _close(
    BuildContext context,
    WidgetRef ref,
    CashierSession session,
  ) async {
    final messenger = ScaffoldMessenger.of(context);
    final errorColor = Theme.of(context).colorScheme.error;

    // Sales still waiting to sync aren't in the session totals yet, so closing
    // now would make the cash count look short.
    final pending = await ref.read(localDbProvider).countPendingSales();
    if (pending > 0) {
      messenger.showSnackBar(SnackBar(
        content: Text(
            '$pending sale(s) are still waiting to sync. Reconnect and let them sync before closing the till.'),
      ));
      return;
    }
    if (!context.mounted) return;

    final counted = await showDialog<double>(
      context: context,
      builder: (_) => _CloseDialog(expected: session.expectedCash),
    );
    if (counted == null) return;

    try {
      await ref.read(apiClientProvider).post<dynamic>(
        '/cashier/sessions/${session.id}/close',
        data: {'actualCash': counted},
      );
      ref.invalidate(currentSessionProvider);
      messenger.showSnackBar(const SnackBar(content: Text('Till closed')));
    } catch (e) {
      messenger.showSnackBar(SnackBar(
        content: Text(errorMessage(e)),
        backgroundColor: errorColor,
      ));
    }
  }
}

class _CloseDialog extends StatefulWidget {
  final double expected;
  const _CloseDialog({required this.expected});

  @override
  State<_CloseDialog> createState() => _CloseDialogState();
}

class _CloseDialogState extends State<_CloseDialog> {
  final _ctrl = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  void _submit() {
    final v = double.tryParse(_ctrl.text.trim());
    if (v == null || v < 0) {
      setState(() => _error = 'Enter the cash you counted');
      return;
    }
    Navigator.pop(context, v);
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Close till'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Expected in drawer: KSh ${widget.expected.toStringAsFixed(2)}'),
          const SizedBox(height: 12),
          TextField(
            controller: _ctrl,
            autofocus: true,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: 'Cash counted (KSh)',
              errorText: _error,
            ),
            onSubmitted: (_) => _submit(),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(onPressed: _submit, child: const Text('Close till')),
      ],
    );
  }
}
