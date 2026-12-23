import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../widgets/app_shell.dart';
import '../auth/auth_controller.dart';

class _ModuleLauncherItem {
  final String id;
  final String label;
  final String description;
  final IconData icon;
  final Color color;
  final String? route;
  final List<String> permissions;

  const _ModuleLauncherItem({
    required this.id,
    required this.label,
    required this.description,
    required this.icon,
    required this.color,
    this.route,
    this.permissions = const [],
  });
}

/// Main app menu grid shown after sign-in, matching `NAVIGATION_MODULES` in
/// `frontend/lib/navigation.ts`.
class ModuleLauncherScreen extends ConsumerWidget {
  const ModuleLauncherScreen({super.key});

  static const _modules = <_ModuleLauncherItem>[
    _ModuleLauncherItem(
      id: 'sales',
      label: 'Sales & POS',
      description: 'Point of Sale, Quotations, Invoices, Customers',
      icon: Icons.shopping_cart_outlined,
      color: Color(0xFF10B981),
      route: '/products',
      permissions: [
        'sales.order.create',
        'sales.order.view_all',
        'crm.pipeline.view',
        'crm.pipeline.manage',
        'sales.promotion.view',
        'sales.mpesa.initiate',
        'sales.mpesa.view',
      ],
    ),
    _ModuleLauncherItem(
      id: 'inventory',
      label: 'Inventory',
      description: 'Stock levels, Product Catalogue, Adjustments',
      icon: Icons.inventory_2_outlined,
      color: Color(0xFF0EA5E9),
      route: '/inventory',
      permissions: [
        'inventory.product.view',
        'inventory.stock.adjust',
        'inventory.product.manage',
        'inventory.count.view',
      ],
    ),
    _ModuleLauncherItem(
      id: 'human-resources',
      label: 'Human Resources',
      description: 'Employees, Leave, Attendance, Recruitment, Performance',
      icon: Icons.groups_outlined,
      color: Color(0xFFF43F5E),
      route: '/hr',
      permissions: [
        'hr.employee.view',
        'hr.employee.manage',
        'hr.payroll.view',
        'hr.payroll.manage',
      ],
    ),
    _ModuleLauncherItem(
      id: 'procurement',
      label: 'Procurement',
      description: 'Vendors, Purchase Orders, Requisitions, RFQs',
      icon: Icons.menu_book_outlined,
      color: Color(0xFF8B5CF6),
      route: '/purchasing',
      permissions: [
        'procurement.vendor.view',
        'procurement.order.view',
        'purchasing.order.view_all',
        'purchasing.vendor.view',
        'purchasing.requisition.view',
        'purchasing.requisition.create',
      ],
    ),
    _ModuleLauncherItem(
      id: 'finance',
      label: 'Finance',
      description: 'General Ledger, AR/AP, Reconciliation, Expenses',
      icon: Icons.attach_money,
      color: Color(0xFFF59E0B),
      route: '/finance',
      permissions: [
        'finance.gl.view',
        'finance.voucher.create',
        'finance.voucher.view_all',
        'finance.pettycash.view',
        'finance.report.aging',
      ],
    ),
    _ModuleLauncherItem(
      id: 'fleet',
      label: 'Fleet & Logistics',
      description: 'Deliveries, Dispatch, Trucks & Routes',
      icon: Icons.local_shipping_outlined,
      color: Color(0xFFF97316),
      permissions: ['sales.order.view_all', 'sales.order.manage'],
    ),
    _ModuleLauncherItem(
      id: 'reports',
      label: 'Reports',
      description: 'Sales analytics, Financials, HR & Inventory reports',
      icon: Icons.bar_chart_outlined,
      color: Color(0xFF06B6D4),
      route: '/sales-dashboard',
      permissions: [
        'finance.reports.view',
        'finance.report.aging',
        'admin.user.manage',
      ],
    ),
    _ModuleLauncherItem(
      id: 'administration',
      label: 'Administration',
      description: 'Branches, Warehouses, Users, Roles & Audit Trail',
      icon: Icons.admin_panel_settings_outlined,
      color: Color(0xFFEAB308),
      permissions: [
        'admin.branch.manage',
        'admin.system.view',
        'admin.user.manage',
        'admin.role.manage',
      ],
    ),
    _ModuleLauncherItem(
      id: 'settings',
      label: 'Settings',
      description: 'Account preferences and system configuration',
      icon: Icons.settings_outlined,
      color: Color(0xFF64748B),
    ),
  ];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    final colors = Theme.of(context).colorScheme;

    // Show modules the user can access (admins and users without granular
    // permission arrays yet see all modules so nothing is silently hidden).
    final visible = _modules.where((m) {
      if (m.permissions.isEmpty || user == null || user.isAdmin) return true;
      if (user.permissions.isEmpty) return true;
      return m.permissions.any(user.permissions.contains);
    }).toList();

    final displayName = (user?.fullName?.trim().isNotEmpty ?? false)
        ? user!.fullName!.trim()
        : (user?.username ?? '');

    return AppShell(
      title: 'All Modules',
      child: ListView(
        padding: const EdgeInsets.all(24),
        children: [
          Text(
            displayName.isNotEmpty
                ? 'Welcome back, $displayName'
                : 'SwiftPos ERP Modules',
            style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
          ),
          const SizedBox(height: 4),
          Text(
            'Choose a module to get started.',
            style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: colors.onSurfaceVariant,
                ),
          ),
          const SizedBox(height: 24),
          LayoutBuilder(
            builder: (context, constraints) {
              final cols = constraints.maxWidth >= 1000
                  ? 3
                  : constraints.maxWidth >= 600
                      ? 2
                      : 1;
              const spacing = 16.0;
              final width =
                  (constraints.maxWidth - spacing * (cols - 1)) / cols;
              return Wrap(
                spacing: spacing,
                runSpacing: spacing,
                children: [
                  for (final m in visible)
                    SizedBox(
                      width: width,
                      child: _ModuleLauncherCard(item: m),
                    ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }
}

class _ModuleLauncherCard extends StatelessWidget {
  final _ModuleLauncherItem item;

  const _ModuleLauncherCard({required this.item});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final isLive = item.route != null;

    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () {
          if (item.route != null) {
            context.go(item.route!);
          } else {
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(
                content: Text('${item.label} module is coming soon.'),
              ),
            );
          }
        },
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Container(
                    width: 46,
                    height: 46,
                    decoration: BoxDecoration(
                      color: item.color.withValues(alpha: 0.16),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Icon(item.icon, color: item.color, size: 24),
                  ),
                  if (!isLive)
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: colors.surfaceContainerLow,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        'Soon',
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                              color: colors.onSurfaceVariant,
                            ),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 14),
              Text(
                item.label,
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
              const SizedBox(height: 4),
              Text(
                item.description,
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
