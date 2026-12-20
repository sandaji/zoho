import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/local_db.dart';
import '../../models/user.dart';
import '../auth/auth_controller.dart';

/// The overview account (sales manager) and admins see every salesman's
/// transactions and the overview screen; they cannot change anything there.
/// Mirrors the `isOverview` check on the web POS pages.
bool isOverviewUser(User? user) =>
    user != null && (user.hasRole('sales_manager') || user.isAdmin);

/// Dark "SWIFTPOS" header used by the full-screen POS home screens.
class PosHeaderBar extends StatelessWidget {
  final String subtitle;
  final List<Widget> actions;

  const PosHeaderBar({
    super.key,
    required this.subtitle,
    this.actions = const [],
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      color: const Color(0xFF0F172A),
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
      child: Wrap(
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        runSpacing: 8,
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                'SWIFTPOS',
                style: TextStyle(
                  color: Colors.white,
                  fontSize: 24,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 1,
                ),
              ),
              Text(
                subtitle,
                style: const TextStyle(color: Color(0xFF67E8F9), fontSize: 12),
              ),
            ],
          ),
          Wrap(spacing: 4, children: actions),
        ],
      ),
    );
  }
}

/// A text button styled for [PosHeaderBar].
class PosHeaderButton extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback? onPressed;

  const PosHeaderButton({
    super.key,
    required this.icon,
    required this.label,
    required this.onPressed,
  });

  @override
  Widget build(BuildContext context) {
    return TextButton.icon(
      onPressed: onPressed,
      icon: Icon(icon, size: 16),
      label: Text(label),
      style: TextButton.styleFrom(foregroundColor: Colors.white),
    );
  }
}

/// Live clock that rebuilds only itself, so the transactions table doesn't
/// repaint every second.
class PosClock extends StatefulWidget {
  const PosClock({super.key});

  @override
  State<PosClock> createState() => _PosClockState();
}

class _PosClockState extends State<PosClock> {
  Timer? _timer;
  DateTime _now = DateTime.now();

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() => _now = DateTime.now());
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final style = Theme.of(context).textTheme.bodySmall?.copyWith(
      color: Theme.of(context).colorScheme.onSurfaceVariant,
      height: 1.25,
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.end,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(DateFormat('EEEE').format(_now), style: style),
        Text(DateFormat('MMMM d, y').format(_now), style: style),
        Text(DateFormat('HH:mm:ss').format(_now), style: style),
      ],
    );
  }
}

/// Signs out of the POS and returns to the POS sign-in. Warns first if sales
/// are still waiting to sync, like the main app's logout.
Future<void> exitPos(BuildContext context, WidgetRef ref) async {
  final router = GoRouter.of(context);
  final auth = ref.read(authControllerProvider.notifier);

  final pending = await ref.read(localDbProvider).countPendingSales();
  if (pending > 0 && context.mounted) {
    final proceed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Sales not synced yet'),
        content: Text(
          '$pending sale(s) have not reached the ERP. They stay on this '
          'device and sync after you sign in again. Exit anyway?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Exit'),
          ),
        ],
      ),
    );
    if (proceed != true) return;
  }

  await auth.logout();
  router.go('/pos-login');
}
