import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../widgets/app_data_table.dart';
import '../../widgets/app_shell.dart';
import '../../widgets/app_sidebar.dart';
import 'hr_models.dart';

class HrEmployeesScreen extends ConsumerStatefulWidget {
  const HrEmployeesScreen({super.key});

  @override
  ConsumerState<HrEmployeesScreen> createState() => _HrEmployeesScreenState();
}

class _HrEmployeesScreenState extends ConsumerState<HrEmployeesScreen> {
  final _searchCtrl = TextEditingController();
  String _roleFilter = '';

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final employeesAsync = ref.watch(hrEmployeesProvider);
    final colors = Theme.of(context).colorScheme;
    final query = _searchCtrl.text.trim().toLowerCase();

    return AppShell(
      title: 'Employee Directory',
      actions: [
        IconButton(
          tooltip: 'Back to HR',
          icon: const Icon(Icons.arrow_back),
          onPressed: () => context.go('/hr'),
        ),
        IconButton(
          tooltip: 'Refresh',
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.invalidate(hrEmployeesProvider),
        ),
      ],
      child: RefreshIndicator(
        onRefresh: () async => ref.invalidate(hrEmployeesProvider),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'Employee Directory',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              'View employee profiles, roles, branches, and departments.',
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: colors.onSurfaceVariant,
                  ),
            ),
            const SizedBox(height: 16),

            // Filters matching web Employees page
            Wrap(
              spacing: 12,
              runSpacing: 12,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                ConstrainedBox(
                  constraints: const BoxConstraints(minWidth: 260, maxWidth: 420),
                  child: TextField(
                    controller: _searchCtrl,
                    onChanged: (_) => setState(() {}),
                    decoration: const InputDecoration(
                      hintText: 'Search by name, email, role, or code...',
                      prefixIcon: Icon(Icons.search),
                    ),
                  ),
                ),
                SizedBox(
                  width: 200,
                  child: DropdownButtonFormField<String>(
                    initialValue: _roleFilter,
                    decoration: const InputDecoration(labelText: 'Role'),
                    items: const [
                      DropdownMenuItem(value: '', child: Text('All Roles')),
                      DropdownMenuItem(value: 'cashier', child: Text('Cashier')),
                      DropdownMenuItem(
                        value: 'warehouse_staff',
                        child: Text('Warehouse Staff'),
                      ),
                      DropdownMenuItem(value: 'driver', child: Text('Driver')),
                      DropdownMenuItem(
                        value: 'branch_manager',
                        child: Text('Branch Manager'),
                      ),
                      DropdownMenuItem(value: 'hr', child: Text('HR')),
                      DropdownMenuItem(
                        value: 'accountant',
                        child: Text('Accountant'),
                      ),
                      DropdownMenuItem(value: 'manager', child: Text('Manager')),
                      DropdownMenuItem(value: 'admin', child: Text('Admin')),
                    ],
                    onChanged: (v) => setState(() => _roleFilter = v ?? ''),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),

            employeesAsync.when(
              loading: () => const Center(
                child: Padding(
                  padding: EdgeInsets.all(48),
                  child: CircularProgressIndicator(),
                ),
              ),
              error: (err, _) => Card(
                color: colors.errorContainer,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(
                    'Failed to load employees: $err',
                    style: TextStyle(color: colors.onErrorContainer),
                  ),
                ),
              ),
              data: (employees) {
                final filtered = employees.where((e) {
                  final matchesRole =
                      _roleFilter.isEmpty || e.role == _roleFilter;
                  if (!matchesRole) return false;
                  if (query.isEmpty) return true;
                  return e.name.toLowerCase().contains(query) ||
                      e.email.toLowerCase().contains(query) ||
                      e.role.toLowerCase().contains(query) ||
                      (e.employeeCode?.toLowerCase().contains(query) ?? false) ||
                      (e.departmentName?.toLowerCase().contains(query) ?? false);
                }).toList();

                return AppDataTable<HrEmployee>(
                  rows: filtered,
                  emptyIcon: Icons.groups_outlined,
                  emptyMessage: 'No employees found.',
                  columns: [
                    AppTableColumn<HrEmployee>(
                      label: 'Code',
                      sortKey: (e) => e.employeeCode ?? '',
                      cellBuilder: (e) => Text(
                        (e.employeeCode != null && e.employeeCode!.isNotEmpty)
                            ? e.employeeCode!
                            : '\u2014',
                        style: TextStyle(
                          fontFamily: 'monospace',
                          color: colors.onSurfaceVariant,
                        ),
                      ),
                    ),
                    AppTableColumn<HrEmployee>(
                      label: 'Name',
                      sortKey: (e) => e.name.toLowerCase(),
                      cellBuilder: (e) => Text(
                        e.name,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                    AppTableColumn<HrEmployee>(
                      label: 'Email',
                      sortKey: (e) => e.email.toLowerCase(),
                      cellBuilder: (e) => Text(
                        e.email,
                        style: TextStyle(color: colors.onSurfaceVariant),
                      ),
                    ),
                    AppTableColumn<HrEmployee>(
                      label: 'Department',
                      cellBuilder: (e) => Text(e.departmentName ?? '-'),
                    ),
                    AppTableColumn<HrEmployee>(
                      label: 'Role',
                      sortKey: (e) => e.role.toLowerCase(),
                      cellBuilder: (e) => Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: colors.surfaceContainerLow,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          roleLabel(e.role),
                          style: Theme.of(context).textTheme.labelSmall?.copyWith(
                                fontWeight: FontWeight.w600,
                              ),
                        ),
                      ),
                    ),
                    AppTableColumn<HrEmployee>(
                      label: 'Branch',
                      cellBuilder: (e) => Text(e.branchName ?? '-'),
                    ),
                    AppTableColumn<HrEmployee>(
                      label: 'Status',
                      cellBuilder: (e) => Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: e.isActive
                              ? const Color(0xFF14532D)
                              : const Color(0xFF7F1D1D),
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          e.isActive ? 'Active' : 'Inactive',
                          style: TextStyle(
                            color: e.isActive
                                ? const Color(0xFF86EFAC)
                                : const Color(0xFFFCA5A5),
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ),
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}
