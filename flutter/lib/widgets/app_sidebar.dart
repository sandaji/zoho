import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/local_db.dart';
import '../features/auth/auth_controller.dart';

/// The app's name, as shown on the web ERP.
const appName = 'SwiftPos ERP';

/// One destination in the sidebar.
class NavDestination {
  final IconData icon;
  final String label;
  final String route;
  const NavDestination(this.icon, this.label, this.route);
}

/// Everything the sidebar links to. (Add new screens here and both the desktop
/// sidebar and the phone drawer pick them up.)
const salesDestinations = <NavDestination>[
  NavDestination(Icons.dashboard_outlined, 'Dashboard', '/dashboard'),
  NavDestination(Icons.point_of_sale, 'Point of Sale', '/products'),
  NavDestination(
    Icons.receipt_long_outlined,
    'Transactions',
    '/pos/transactions',
  ),
];

const inventoryDestinations = <NavDestination>[
  NavDestination(Icons.warehouse_outlined, 'Inventory', '/inventory'),
  NavDestination(Icons.inventory_2_outlined, 'Product Catalogue', '/catalogue'),
];

const hrDestinations = <NavDestination>[
  NavDestination(Icons.badge_outlined, 'HR Overview', '/hr'),
  NavDestination(Icons.work_outline, 'Recruitment', '/hr/recruitment'),
  NavDestination(Icons.trending_up, 'Performance', '/hr/performance'),
  NavDestination(Icons.favorite_outline, 'Benefits', '/hr/benefits'),
  NavDestination(Icons.calendar_today_outlined, 'Leave', '/hr/leave'),
  NavDestination(Icons.access_time_outlined, 'Attendance', '/hr/attendance'),
  NavDestination(Icons.groups_outlined, 'Employees', '/hr/employees'),
  NavDestination(Icons.bar_chart_outlined, 'HR Reports', '/hr/reports'),
];

const procurementDestinations = <NavDestination>[
  NavDestination(Icons.receipt_long_outlined, 'Purchase Orders', '/purchasing/orders'),
  NavDestination(Icons.verified_user_outlined, 'PO Approvals', '/purchasing/approvals'),
  NavDestination(Icons.assignment_outlined, 'Requisitions', '/purchasing/requisitions'),
  NavDestination(Icons.request_quote_outlined, 'RFQs', '/purchasing/rfqs'),
  NavDestination(Icons.storefront_outlined, 'Vendors', '/purchasing/vendors'),
  NavDestination(Icons.star_outline, 'Supplier Scorecards', '/purchasing/suppliers'),
  NavDestination(Icons.trending_up_outlined, 'Demand Forecast', '/purchasing/forecast'),
];

const financeDestinations = <NavDestination>[
  NavDestination(Icons.account_balance_outlined, 'Finance Overview', '/finance'),
  NavDestination(Icons.call_received_outlined, 'Receivables', '/finance/ar'),
  NavDestination(Icons.call_made_outlined, 'Payables', '/finance/ap'),
  NavDestination(Icons.receipt_outlined, 'Expenses', '/finance/expenses'),
  NavDestination(Icons.menu_book_outlined, 'General Ledger', '/finance/gl'),
  NavDestination(Icons.request_quote_outlined, 'Vouchers', '/finance/vouchers'),
  NavDestination(Icons.account_balance_wallet_outlined, 'Petty Cash', '/finance/petty-cash'),
  NavDestination(Icons.schedule_outlined, 'Aging Report', '/finance/aging'),
  NavDestination(Icons.compare_arrows_outlined, 'Reconciliation', '/finance/reconciliation'),
  NavDestination(Icons.analytics_outlined, 'Reports', '/finance/reports'),
  NavDestination(Icons.settings_outlined, 'Settings', '/finance/settings'),
  NavDestination(Icons.receipt_long_outlined, 'Transactions', '/finance/transactions'),
];

/// Whether the desktop sidebar is shrunk to icons. Lives in a provider so it
/// stays put while moving between screens.
class SidebarCollapsedNotifier extends Notifier<bool> {
  @override
  bool build() => true;

  void toggle() => state = !state;
}

final sidebarCollapsedProvider =
    NotifierProvider<SidebarCollapsedNotifier, bool>(
      SidebarCollapsedNotifier.new,
    );

const _sidebarBg = Color(0xFF0B1220);
const _sidebarBorder = Color(0xFF243247);
const _selectedBg = Color(0xFF162238);

const _roleLabels = <String, String>{
  'admin': 'Admin',
  'super_admin': 'Super Admin',
  'erp_admin': 'ERP Admin',
  'branch_manager': 'Branch Manager',
  'manager': 'Manager',
  'accountant': 'Accountant',
  'hr': 'HR',
  'cashier': 'Cashier',
  'warehouse_staff': 'Warehouse Staff',
  'driver': 'Driver',
  'procurement': 'Procurement',
  'user': 'User',
};

String roleLabel(String role) {
  final known = _roleLabels[role];
  if (known != null) return known;
  return role
      .split('_')
      .where((w) => w.isNotEmpty)
      .map((w) => '${w[0].toUpperCase()}${w.substring(1)}')
      .join(' ');
}

// ── Desktop sidebar ───────────────────────────────────────────────────────────

/// Left sidebar for wide windows: app name and branch, the navigation links,
/// and the signed-in user with a logout button. The arrow in the header
/// collapses it to icons.
class AppSidebar extends ConsumerWidget {
  const AppSidebar({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final collapsed = ref.watch(sidebarCollapsedProvider);
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    final currentUri = GoRouterState.of(context).uri.toString();
    final colors = Theme.of(context).colorScheme;

    final branch =
        user?.branchName ?? (user?.isAdmin == true ? 'All branches' : null);

    return Container(
      width: collapsed ? 68 : 248,
      decoration: const BoxDecoration(
        color: _sidebarBg,
        border: Border(right: BorderSide(color: _sidebarBorder)),
      ),
      child: SafeArea(
        bottom: false,
        child: Column(
          children: [
            // Match the web rail: a panel control at the top, followed by
            // search and the module links.
            Padding(
              padding: EdgeInsets.fromLTRB(
                collapsed ? 8 : 14,
                10,
                collapsed ? 8 : 14,
                10,
              ),
              child: collapsed
                  ? SizedBox(
                      height: 40,
                      child: _RailButton(
                        tooltip: 'Expand sidebar',
                        icon: Icons.menu_open,
                        onPressed: () => ref
                            .read(sidebarCollapsedProvider.notifier)
                            .toggle(),
                      ),
                    )
                  : Row(
                      children: [
                        const _Logo(),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                appName,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: Theme.of(context).textTheme.titleSmall
                                    ?.copyWith(fontWeight: FontWeight.w700),
                              ),
                              if (branch != null)
                                Text(
                                  branch,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: Theme.of(context).textTheme.bodySmall
                                      ?.copyWith(
                                        color: colors.onSurfaceVariant,
                                      ),
                                ),
                            ],
                          ),
                        ),
                        IconButton(
                          tooltip: 'Collapse sidebar',
                          visualDensity: VisualDensity.compact,
                          icon: const Icon(Icons.menu_open),
                          onPressed: () => ref
                              .read(sidebarCollapsedProvider.notifier)
                              .toggle(),
                        ),
                      ],
                    ),
            ),
            const Divider(height: 1, color: _sidebarBorder),

            Padding(
              padding: EdgeInsets.all(collapsed ? 8 : 10),
              child: collapsed
                  ? _RailButton(
                      tooltip: 'Search navigation',
                      icon: Icons.search,
                      onPressed: () => _showNavigationSearch(context),
                    )
                  : OutlinedButton.icon(
                      onPressed: () => _showNavigationSearch(context),
                      icon: const Icon(Icons.search, size: 18),
                      label: const Align(
                        alignment: Alignment.centerLeft,
                        child: Text('Search navigation'),
                      ),
                      style: OutlinedButton.styleFrom(
                        alignment: Alignment.centerLeft,
                        foregroundColor: colors.onSurfaceVariant,
                        side: const BorderSide(color: _sidebarBorder),
                        backgroundColor: const Color(0xFF111B2E),
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        minimumSize: const Size.fromHeight(40),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(8),
                        ),
                      ),
                    ),
            ),

            // Navigation.
            Expanded(
              child: ListView(
                padding: EdgeInsets.symmetric(horizontal: collapsed ? 7 : 10),
                children: [
                  if (!collapsed)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(10, 6, 10, 8),
                      child: Text(
                        'SALES',
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: colors.onSurfaceVariant,
                          letterSpacing: 0.8,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  for (final d in salesDestinations)
                    _NavTile(
                      destination: d,
                      selected: currentUri.startsWith(d.route),
                      collapsed: collapsed,
                    ),
                  if (!collapsed)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(10, 14, 10, 8),
                      child: Text(
                        'INVENTORY',
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: colors.onSurfaceVariant,
                          letterSpacing: 0.8,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  for (final d in inventoryDestinations)
                    _NavTile(
                      destination: d,
                      selected: currentUri.startsWith(d.route),
                      collapsed: collapsed,
                    ),
                  if (!collapsed)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(10, 14, 10, 8),
                      child: Text(
                        'HR',
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: colors.onSurfaceVariant,
                          letterSpacing: 0.8,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  for (final d in hrDestinations)
                    _NavTile(
                      destination: d,
                      selected: currentUri == d.route ||
                          (d.route != '/hr' && currentUri.startsWith(d.route)),
                      collapsed: collapsed,
                    ),
                  if (!collapsed)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(10, 14, 10, 8),
                      child: Text(
                        'PROCUREMENT',
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: colors.onSurfaceVariant,
                          letterSpacing: 0.8,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  for (final d in procurementDestinations)
                    _NavTile(
                      destination: d,
                      selected: currentUri == d.route ||
                          currentUri.startsWith(d.route),
                      collapsed: collapsed,
                    ),
                  if (!collapsed)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(10, 14, 10, 8),
                      child: Text(
                        'FINANCE',
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: colors.onSurfaceVariant,
                          letterSpacing: 0.8,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  for (final d in financeDestinations)
                    _NavTile(
                      destination: d,
                      selected: currentUri == d.route ||
                          (d.route != '/finance' && currentUri.startsWith(d.route)),
                      collapsed: collapsed,
                    ),
                ],
              ),
            ),

            const Divider(height: 1, color: _sidebarBorder),
            SidebarFooter(collapsed: collapsed),
          ],
        ),
      ),
    );
  }
}

class _Logo extends StatelessWidget {
  const _Logo();

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Container(
      width: 40,
      height: 40,
      decoration: BoxDecoration(
        color: colors.primaryContainer,
        borderRadius: BorderRadius.circular(10),
      ),
      child: Icon(Icons.point_of_sale, color: colors.primary, size: 22),
    );
  }
}

class _RailButton extends StatelessWidget {
  final String tooltip;
  final IconData icon;
  final VoidCallback onPressed;

  const _RailButton({
    required this.tooltip,
    required this.icon,
    required this.onPressed,
  });

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: double.infinity,
      height: 42,
      child: IconButton(
        tooltip: tooltip,
        onPressed: onPressed,
        icon: Icon(icon, size: 21),
        style: IconButton.styleFrom(
          foregroundColor: Theme.of(context).colorScheme.onSurfaceVariant,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(9)),
        ),
      ),
    );
  }
}

void _showNavigationSearch(BuildContext context) {
  showDialog<void>(
    context: context,
    builder: (dialogContext) => _SidebarSearchDialog(
      onSelected: (destination) {
        Navigator.of(dialogContext).pop();
        context.go(destination.route);
      },
    ),
  );
}

class _SidebarSearchDialog extends StatefulWidget {
  final ValueChanged<NavDestination> onSelected;

  const _SidebarSearchDialog({required this.onSelected});

  @override
  State<_SidebarSearchDialog> createState() => _SidebarSearchDialogState();
}

class _SidebarSearchDialogState extends State<_SidebarSearchDialog> {
  final _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final query = _controller.text.trim().toLowerCase();
    final results = [
      ...salesDestinations,
      ...inventoryDestinations,
      ...hrDestinations,
      ...procurementDestinations,
      ...financeDestinations,
    ].where((item) => item.label.toLowerCase().contains(query)).toList();

    return AlertDialog(
      title: const Text('Search navigation'),
      content: SizedBox(
        width: 380,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _controller,
              autofocus: true,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(
                hintText: 'Find a page…',
                prefixIcon: Icon(Icons.search),
              ),
            ),
            const SizedBox(height: 10),
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 280),
              child: results.isEmpty
                  ? const Padding(
                      padding: EdgeInsets.all(18),
                      child: Text('No matching pages'),
                    )
                  : ListView.builder(
                      shrinkWrap: true,
                      itemCount: results.length,
                      itemBuilder: (context, index) {
                        final destination = results[index];
                        return ListTile(
                          leading: Icon(destination.icon),
                          title: Text(destination.label),
                          onTap: () => widget.onSelected(destination),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

class _NavTile extends StatelessWidget {
  final NavDestination destination;
  final bool selected;
  final bool collapsed;
  const _NavTile({
    required this.destination,
    required this.selected,
    required this.collapsed,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final color = selected ? colors.primary : colors.onSurfaceVariant;

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Tooltip(
        message: collapsed ? destination.label : '',
        child: Material(
          color: selected ? _selectedBg : Colors.transparent,
          borderRadius: BorderRadius.circular(10),
          child: InkWell(
            onTap: () => context.go(destination.route),
            borderRadius: BorderRadius.circular(10),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
              child: Row(
                mainAxisAlignment: collapsed
                    ? MainAxisAlignment.center
                    : MainAxisAlignment.start,
                children: [
                  Icon(destination.icon, size: 21, color: color),
                  if (!collapsed) ...[
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        destination.label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                          color: color,
                          fontWeight: selected
                              ? FontWeight.w600
                              : FontWeight.w500,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// ── Footer: signed-in user + logout ───────────────────────────────────────────

/// Shows who is signed in and a Logout button. Used by the desktop sidebar and
/// the phone drawer.
class SidebarFooter extends ConsumerWidget {
  final bool collapsed;
  const SidebarFooter({super.key, required this.collapsed});

  Future<void> _logout(BuildContext context, WidgetRef ref) async {
    // Capture before any await: the widget may be gone afterwards.
    final router = GoRouter.of(context);
    final auth = ref.read(authControllerProvider.notifier);

    // Sales still waiting to sync stay on this device and are sent after the
    // next sign-in, so warn before leaving them behind.
    final pending = await ref.read(localDbProvider).countPendingSales();
    if (pending > 0 && context.mounted) {
      final proceed = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Sales not synced yet'),
          content: Text(
            '$pending sale(s) have not reached the ERP. They stay on this '
            'device and sync after you sign in again. Log out anyway?',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Log out'),
            ),
          ],
        ),
      );
      if (proceed != true) return;
    }

    await auth.logout();
    router.go('/login');
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    final colors = Theme.of(context).colorScheme;
    final name = (user?.fullName?.trim().isNotEmpty ?? false)
        ? user!.fullName!.trim()
        : (user?.username ?? '');
    final initial = name.isEmpty ? '?' : name[0].toUpperCase();

    final avatar = CircleAvatar(
      radius: 17,
      backgroundColor: colors.primaryContainer,
      child: Text(
        initial,
        style: TextStyle(
          color: colors.onPrimaryContainer,
          fontWeight: FontWeight.w700,
        ),
      ),
    );

    if (collapsed) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 10),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Tooltip(message: name, child: avatar),
            const SizedBox(height: 4),
            IconButton(
              tooltip: 'Logout',
              icon: Icon(Icons.logout, color: colors.error, size: 20),
              onPressed: () => _logout(context, ref),
            ),
          ],
        ),
      );
    }

    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
      child: Row(
        children: [
          avatar,
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.bodyMedium
                      ?.copyWith(fontWeight: FontWeight.w600),
                ),
                if (user != null)
                  Text(
                    roleLabel(user.role),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall
                        ?.copyWith(color: colors.onSurfaceVariant),
                  ),
              ],
            ),
          ),
          IconButton(
            tooltip: 'Logout',
            icon: Icon(Icons.logout, color: colors.error, size: 20),
            onPressed: () => _logout(context, ref),
          ),
        ],
      ),
    );
  }
}
