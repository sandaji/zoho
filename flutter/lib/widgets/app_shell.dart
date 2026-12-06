import 'package:material_ui/material_ui.dart';
import 'package:go_router/go_router.dart';

import 'app_sidebar.dart';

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
    final isDesktop = MediaQuery.sizeOf(context).width >= 1100;
    final currentUri = GoRouterState.of(context).uri.toString();

    if (isDesktop) {
      return Scaffold(
        body: Row(
          children: [
            const AppSidebar(),
            Expanded(
              child: Column(
                children: [
                  _ModuleNavigation(currentUri: currentUri),
                  _DesktopPageBar(
                    title: title,
                    actions: actions,
                    bottom: bottom,
                    canPop: canPop,
                  ),
                  Expanded(child: child),
                ],
              ),
            ),
          ],
        ),
        floatingActionButton: floatingActionButton,
        bottomNavigationBar: bottomNavigationBar,
      );
    }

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

class _ModuleNavigation extends StatelessWidget {
  final String currentUri;
  const _ModuleNavigation({required this.currentUri});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    const tabs = [
      ('Point of Sale', '/products'),
      ('Quotations', '/quotations'),
      ('Invoices', '/invoices'),
    ];

    return Container(
      height: 64,
      padding: const EdgeInsets.symmetric(horizontal: 22),
      decoration: BoxDecoration(
        color: const Color(0xFF111B2E),
        border: Border(bottom: BorderSide(color: colors.outlineVariant)),
      ),
      child: Row(
        children: [
          Text(
            'SALES',
            style: Theme.of(context).textTheme.labelLarge?.copyWith(
              color: colors.onSurfaceVariant,
              letterSpacing: 0.6,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(width: 18),
          for (final tab in tabs)
            _ModuleTab(label: tab.$1, route: tab.$2, currentUri: currentUri),
        ],
      ),
    );
  }
}

class _ModuleTab extends StatelessWidget {
  final String label;
  final String route;
  final String currentUri;
  const _ModuleTab({
    required this.label,
    required this.route,
    required this.currentUri,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final selected = currentUri.startsWith(route);
    return Padding(
      padding: const EdgeInsets.only(right: 6),
      child: Material(
        color: selected ? const Color(0xFF1E293B) : Colors.transparent,
        borderRadius: BorderRadius.circular(8),
        child: InkWell(
          onTap: () => context.go(route),
          borderRadius: BorderRadius.circular(8),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            child: Text(
              label,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                color: selected ? colors.primary : colors.onSurfaceVariant,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _DesktopPageBar extends StatelessWidget {
  final String title;
  final List<Widget>? actions;
  final PreferredSizeWidget? bottom;
  final bool canPop;
  const _DesktopPageBar({
    required this.title,
    required this.actions,
    required this.bottom,
    required this.canPop,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Container(
      margin: const EdgeInsets.fromLTRB(6, 6, 6, 0),
      decoration: BoxDecoration(
        color: colors.surface,
        border: Border.all(
          color: colors.outlineVariant.withValues(alpha: 0.75),
        ),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          SizedBox(
            height: 62,
            child: Row(
              children: [
                if (canPop)
                  IconButton(
                    tooltip: 'Back',
                    onPressed: () => context.pop(),
                    icon: const Icon(Icons.arrow_back),
                  ),
                if (canPop) const SizedBox(width: 4),
                Padding(
                  padding: EdgeInsets.only(left: canPop ? 0 : 18),
                  child: Text(
                    title,
                    style: Theme.of(context).textTheme.titleMedium
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                ),
                const Spacer(),
                ...?actions,
                const SizedBox(width: 12),
              ],
            ),
          ),
          if (bottom != null) ...[
            Divider(height: 1, color: colors.outlineVariant),
            SizedBox(height: bottom!.preferredSize.height, child: bottom),
          ],
        ],
      ),
    );
  }
}

// ── Sidebar ───────────────────────────────────────────────────────────────────

class AppDrawer extends StatelessWidget {
  const AppDrawer({super.key});

  @override
  Widget build(BuildContext context) {
    final currentUri = GoRouterState.of(context).uri.toString();
    final colors = Theme.of(context).colorScheme;

    return Drawer(
      child: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Header
            DrawerHeader(
              decoration: BoxDecoration(
                color: const Color(0xFF0B1220),
                border: Border(
                  bottom: const BorderSide(color: Color(0xFF243247)),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFF162238),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Icon(
                      Icons.point_of_sale,
                      size: 26,
                      color: colors.primary,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Text(
                    appName,
                    style: Theme.of(context).textTheme.titleLarge?.copyWith(
                      color: colors.onSurface,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    'Sales workspace',
                    style: Theme.of(context).textTheme.bodySmall
                        ?.copyWith(color: colors.onSurfaceVariant),
                  ),
                ],
              ),
            ),

            // Nav items
            Expanded(
              child: ListView(
                padding: EdgeInsets.zero,
                children: [
                  for (final destination in salesDestinations)
                    _DrawerItem(
                      icon: destination.icon,
                      label: destination.label,
                      route: destination.route,
                      currentUri: currentUri,
                    ),
                  const Divider(),
                  for (final destination in inventoryDestinations)
                    _DrawerItem(
                      icon: destination.icon,
                      label: destination.label,
                      route: destination.route,
                      currentUri: currentUri,
                    ),
                  const Divider(),
                ],
              ),
            ),

            // Signed-in user + logout
            const Divider(height: 1),
            const SidebarFooter(collapsed: false),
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
        style: TextStyle(
          color: selected
              ? Theme.of(context).colorScheme.primary
              : Theme.of(context).colorScheme.onSurfaceVariant,
          fontWeight: selected ? FontWeight.w600 : null,
        ),
      ),
      selected: selected,
      selectedTileColor: Theme.of(context).colorScheme.primaryContainer
          .withValues(alpha: 0.7),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16),
      onTap: () {
        Navigator.of(context).pop(); // close drawer
        context.go(route);
      },
    );
  }
}
