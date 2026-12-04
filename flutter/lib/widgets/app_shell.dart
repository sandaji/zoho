import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

/// Wraps any screen with:
/// - A consistent [AppBar] that shows a back button when the router can pop,
///   or a hamburger menu that opens the [AppDrawer] otherwise.
/// - A [Drawer] (sidebar) accessible from every screen.
///
/// Usage:
/// ```dart
/// AppShell(
///   title: 'Screen Title',
///   actions: [ ... ],   // optional extra AppBar actions
///   child: MyContent(),
/// )
/// ```
class AppShell extends StatelessWidget {
  final String title;
  final Widget child;
  final List<Widget>? actions;
  final PreferredSizeWidget? bottom;
  final Widget? floatingActionButton;
  final Widget? bottomNavigationBar;

  const AppShell({
    super.key,
    required this.title,
    required this.child,
    this.actions,
    this.bottom,
    this.floatingActionButton,
    this.bottomNavigationBar,
  });

  @override
  Widget build(BuildContext context) {
    final canPop = context.canPop();

    return Scaffold(
      appBar: AppBar(
        title: Text(title),
        leading: canPop
            ? BackButton(onPressed: () => context.pop())
            : Builder(
                builder: (ctx) => IconButton(
                  icon: const Icon(Icons.menu),
                  tooltip: 'Menu',
                  onPressed: () => Scaffold.of(ctx).openDrawer(),
                ),
              ),
        actions: actions,
        bottom: bottom,
      ),
      drawer: const AppDrawer(),
      floatingActionButton: floatingActionButton,
      bottomNavigationBar: bottomNavigationBar,
      body: child,
    );
  }
}

// ── Sidebar ───────────────────────────────────────────────────────────────────

class AppDrawer extends StatelessWidget {
  const AppDrawer({super.key});

  @override
  Widget build(BuildContext context) {
    final currentUri = GoRouterState.of(context).uri.toString();

    return Drawer(
      child: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Header
            DrawerHeader(
              decoration: BoxDecoration(
                color: Theme.of(context).colorScheme.primary,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  const Icon(Icons.point_of_sale,
                      size: 40, color: Colors.white),
                  const SizedBox(height: 8),
                  Text(
                    'POS',
                    style: Theme.of(context)
                        .textTheme
                        .headlineSmall!
                        .copyWith(color: Colors.white),
                  ),
                ],
              ),
            ),

            // Nav items
            Expanded(
              child: ListView(
                padding: EdgeInsets.zero,
                children: [
                  _DrawerItem(
                    icon: Icons.dashboard_outlined,
                    label: 'Dashboard',
                    route: '/dashboard',
                    currentUri: currentUri,
                  ),
                  _DrawerItem(
                    icon: Icons.point_of_sale,
                    label: 'New Sale',
                    route: '/products',
                    currentUri: currentUri,
                  ),
                  _DrawerItem(
                    icon: Icons.request_quote_outlined,
                    label: 'Quotations',
                    route: '/quotations',
                    currentUri: currentUri,
                  ),
                  _DrawerItem(
                    icon: Icons.receipt_long_outlined,
                    label: 'Invoices',
                    route: '/invoices',
                    currentUri: currentUri,
                  ),
                  const Divider(),
                ],
              ),
            ),

            // Version footer
            Padding(
              padding: const EdgeInsets.all(16),
              child: Text(
                'POS v1.0',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _DrawerItem extends StatelessWidget {
  final IconData icon;
  final String label;
  final String route;
  final String currentUri;

  const _DrawerItem({
    required this.icon,
    required this.label,
    required this.route,
    required this.currentUri,
  });

  @override
  Widget build(BuildContext context) {
    final selected = currentUri.startsWith(route);

    return ListTile(
      leading: Icon(
        icon,
        color: selected ? Theme.of(context).colorScheme.primary : null,
      ),
      title: Text(
        label,
        style: selected
            ? TextStyle(
                color: Theme.of(context).colorScheme.primary,
                fontWeight: FontWeight.w600,
              )
            : null,
      ),
      selected: selected,
      selectedTileColor:
          Theme.of(context).colorScheme.primary.withValues(alpha: 0.08),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16),
      onTap: () {
        Navigator.of(context).pop(); // close drawer
        context.go(route);
      },
    );
  }
}
