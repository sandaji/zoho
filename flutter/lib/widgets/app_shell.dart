import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/local_db.dart';
import '../features/auth/auth_controller.dart';
import 'app_sidebar.dart';

/// Wraps any screen with the same navigation chrome as the web portal
/// (`frontend/components/sidebar/Sidebar.tsx` — `TopNavShell` + `ModuleNavbar`):
///
/// - No left sidebar.
/// - Sticky global top bar: Launcher (`SwiftPos ERP`), branch indicator,
///   quick navigation search dialog, and Logout.
/// - Horizontal [ModuleNavbar] right below showing the active module's tabs
///   (`SALES`, `INVENTORY`, `HR`, or `FINANCE`), hidden on `/dashboard`.
/// - Page header bar with back button (when the router can pop), [title],
///   optional [actions], and optional [bottom].
class AppShell extends ConsumerWidget {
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
  Widget build(BuildContext context, WidgetRef ref) {
    final canPop = context.canPop();
    final currentUri = GoRouterState.of(context).uri.toString();
    final isLauncherHome =
        currentUri == '/dashboard' || currentUri.startsWith('/dashboard?');

    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            _TopNavBar(currentUri: currentUri),
            if (!isLauncherHome) _ModuleNavbar(currentUri: currentUri),
            _PageHeaderBar(
              title: title,
              actions: actions,
              bottom: bottom,
              canPop: canPop,
            ),
            Expanded(child: child),
          ],
        ),
      ),
      floatingActionButton: floatingActionButton,
      bottomNavigationBar: bottomNavigationBar,
    );
  }
}

// ── Global Top Bar (matches web TopNavShell) ─────────────────────────────────

class _TopNavBar extends ConsumerWidget {
  final String currentUri;

  const _TopNavBar({required this.currentUri});

  Future<void> _logout(BuildContext context, WidgetRef ref) async {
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
    final isCompact = MediaQuery.sizeOf(context).width < 640;

    final branchName =
        user?.branchName ?? (user?.isAdmin == true ? 'All branches' : null);

    return Container(
      height: 56,
      padding: EdgeInsets.symmetric(horizontal: isCompact ? 12 : 20),
      decoration: BoxDecoration(
        color: const Color(0xFF111B2E),
        border: Border(
          bottom: BorderSide(color: colors.outlineVariant.withValues(alpha: 0.7)),
        ),
      ),
      child: Row(
        children: [
          // App launcher / home button
          InkWell(
            onTap: () => context.go('/dashboard'),
            borderRadius: BorderRadius.circular(8),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 28,
                    height: 28,
                    decoration: BoxDecoration(
                      color: colors.primary.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Icon(
                      Icons.grid_view_rounded,
                      size: 16,
                      color: colors.primary,
                    ),
                  ),
                  if (!isCompact) ...[
                    const SizedBox(width: 8),
                    Text(
                      appName,
                      style: Theme.of(context).textTheme.titleSmall?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                    ),
                  ],
                ],
              ),
            ),
          ),

          // Branch indicator
          if (branchName != null && !isCompact) ...[
            const SizedBox(width: 12),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
              decoration: BoxDecoration(
                color: colors.surfaceContainerLowest,
                borderRadius: BorderRadius.circular(6),
                border: Border.all(color: colors.outlineVariant),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    Icons.business_outlined,
                    size: 14,
                    color: colors.onSurfaceVariant,
                  ),
                  const SizedBox(width: 6),
                  Text(
                    branchName,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: colors.onSurface,
                          fontWeight: FontWeight.w600,
                        ),
                  ),
                ],
              ),
            ),
          ],

          const Spacer(),

          // Quick navigation search (matches web CommandPalette trigger)
          InkWell(
            onTap: () => _showNavSearch(context),
            borderRadius: BorderRadius.circular(8),
            child: Container(
              height: 34,
              width: isCompact ? 34 : 210,
              padding: EdgeInsets.symmetric(horizontal: isCompact ? 0 : 10),
              decoration: BoxDecoration(
                color: colors.surfaceContainerLowest,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: colors.outlineVariant),
              ),
              child: Row(
                mainAxisAlignment: isCompact
                    ? MainAxisAlignment.center
                    : MainAxisAlignment.start,
                children: [
                  Icon(
                    Icons.search,
                    size: 16,
                    color: colors.onSurfaceVariant,
                  ),
                  if (!isCompact) ...[
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Search…',
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                              color: colors.onSurfaceVariant,
                            ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),

          const SizedBox(width: 10),

          // Module switcher popup menu (quick access to all modules)
          PopupMenuButton<String>(
            tooltip: 'Modules',
            icon: const Icon(Icons.apps_outlined, size: 20),
            onSelected: (route) => context.go(route),
            itemBuilder: (_) => const [
              PopupMenuItem(value: '/dashboard', child: Text('Dashboard')),
              PopupMenuItem(value: '/products', child: Text('Sales / POS')),
              PopupMenuItem(value: '/inventory', child: Text('Inventory')),
              PopupMenuItem(value: '/hr', child: Text('HR Management')),
              PopupMenuItem(value: '/finance', child: Text('Finance')),
            ],
          ),

          const SizedBox(width: 4),

          // Logout
          if (isCompact)
            IconButton(
              tooltip: 'Logout',
              onPressed: () => _logout(context, ref),
              icon: Icon(Icons.logout, size: 18, color: colors.error),
            )
          else
            TextButton.icon(
              onPressed: () => _logout(context, ref),
              icon: Icon(Icons.logout, size: 16, color: colors.error),
              label: Text(
                'Logout',
                style: TextStyle(color: colors.error, fontSize: 13),
              ),
            ),
        ],
      ),
    );
  }
}

// ── Horizontal Module Navbar (matches web ModuleNavbar.tsx) ──────────────────

class _ModuleNavbar extends StatelessWidget {
  final String currentUri;

  const _ModuleNavbar({required this.currentUri});

  (String, List<NavDestination>) _resolveModule() {
    if (currentUri.startsWith('/finance')) {
      return ('FINANCE', financeDestinations);
    }
    if (currentUri.startsWith('/hr')) {
      return ('HR', hrDestinations);
    }
    if (currentUri.startsWith('/inventory') ||
        currentUri.startsWith('/catalogue')) {
      return ('INVENTORY', inventoryDestinations);
    }
    return ('SALES', salesDestinations);
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final (label, destinations) = _resolveModule();

    return Container(
      height: 46,
      padding: const EdgeInsets.symmetric(horizontal: 20),
      decoration: BoxDecoration(
        color: const Color(0xFF111B2E),
        border: Border(
          bottom: BorderSide(color: colors.outlineVariant.withValues(alpha: 0.7)),
        ),
      ),
      child: Row(
        children: [
          if (MediaQuery.sizeOf(context).width >= 720) ...[
            Text(
              label,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: colors.onSurfaceVariant,
                    letterSpacing: 0.8,
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(width: 16),
          ],
          Expanded(
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final d in destinations)
                    _ModuleTab(
                      label: d.label,
                      route: d.route,
                      selected: currentUri == d.route ||
                          (d.route != '/hr' &&
                              d.route != '/finance' &&
                              currentUri.startsWith(d.route)),
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _ModuleTab extends StatelessWidget {
  final String label;
  final String route;
  final bool selected;

  const _ModuleTab({
    required this.label,
    required this.route,
    required this.selected,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(right: 6),
      child: Material(
        color: selected ? const Color(0xFF1E293B) : Colors.transparent,
        borderRadius: BorderRadius.circular(8),
        child: InkWell(
          onTap: () => context.go(route),
          borderRadius: BorderRadius.circular(8),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
            child: Text(
              label,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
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

// ── Page Header Bar ──────────────────────────────────────────────────────────

class _PageHeaderBar extends StatelessWidget {
  final String title;
  final List<Widget>? actions;
  final PreferredSizeWidget? bottom;
  final bool canPop;

  const _PageHeaderBar({
    required this.title,
    required this.actions,
    required this.bottom,
    required this.canPop,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Container(
      margin: const EdgeInsets.fromLTRB(12, 8, 12, 0),
      decoration: BoxDecoration(
        color: colors.surface,
        border: Border.all(
          color: colors.outlineVariant.withValues(alpha: 0.7),
        ),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          SizedBox(
            height: 54,
            child: Row(
              children: [
                if (canPop)
                  IconButton(
                    tooltip: 'Back',
                    onPressed: () => context.pop(),
                    icon: const Icon(Icons.arrow_back, size: 20),
                  ),
                Padding(
                  padding: EdgeInsets.only(left: canPop ? 4 : 18),
                  child: Text(
                    title,
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                  ),
                ),
                const Spacer(),
                ...?actions,
                const SizedBox(width: 8),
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

// ── Quick Navigation Search Dialog ───────────────────────────────────────────

void _showNavSearch(BuildContext context) {
  showDialog<void>(
    context: context,
    builder: (dialogContext) => _TopNavSearchDialog(
      onSelected: (destination) {
        Navigator.of(dialogContext).pop();
        context.go(destination.route);
      },
    ),
  );
}

class _TopNavSearchDialog extends StatefulWidget {
  final ValueChanged<NavDestination> onSelected;

  const _TopNavSearchDialog({required this.onSelected});

  @override
  State<_TopNavSearchDialog> createState() => _TopNavSearchDialogState();
}

class _TopNavSearchDialogState extends State<_TopNavSearchDialog> {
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
                        final d = results[index];
                        return ListTile(
                          leading: Icon(d.icon, size: 20),
                          title: Text(d.label),
                          subtitle: Text(d.route),
                          onTap: () => widget.onSelected(d),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Close'),
        ),
      ],
    );
  }
}
