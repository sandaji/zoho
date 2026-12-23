import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'features/auth/auth_controller.dart';
import 'features/auth/login_screen.dart';
import 'features/auth/pos_login_screen.dart';
import 'features/pos_home/pos_overview_screen.dart';
import 'features/pos_home/pos_transactions_screen.dart';
import 'features/dashboard/module_launcher_screen.dart';
import 'features/dashboard/sales_dashboard.dart';
import 'features/products/product_grid.dart';
import 'features/products/product_catalogue_screen.dart';
import 'features/invoice/invoice_view_screen.dart';
import 'features/hr/hr_attendance_screen.dart';
import 'features/hr/hr_benefits_screen.dart';
import 'features/hr/hr_dashboard_screen.dart';
import 'features/hr/hr_employees_screen.dart';
import 'features/hr/hr_leave_screen.dart';
import 'features/hr/hr_performance_screen.dart';
import 'features/hr/hr_recruitment_screen.dart';
import 'features/hr/hr_reports_screen.dart';
import 'features/finance/finance_aging_screen.dart';
import 'features/finance/finance_ap_screen.dart';
import 'features/finance/finance_ar_screen.dart';
import 'features/finance/finance_dashboard_screen.dart';
import 'features/finance/finance_expenses_screen.dart';
import 'features/finance/finance_gl_screen.dart';
import 'features/finance/finance_petty_cash_screen.dart';
import 'features/finance/finance_reconciliation_screen.dart';
import 'features/finance/finance_reports_screen.dart';
import 'features/finance/finance_settings_screen.dart';
import 'features/finance/finance_transactions_screen.dart';
import 'features/finance/finance_vouchers_screen.dart';
import 'features/inventory/inventory_screen.dart';
import 'features/purchasing/purchasing_approvals_screen.dart';
import 'features/purchasing/purchasing_forecast_screen.dart';
import 'features/purchasing/purchasing_orders_screen.dart';
import 'features/purchasing/purchasing_requisitions_screen.dart';
import 'features/purchasing/purchasing_rfqs_screen.dart';
import 'features/purchasing/purchasing_suppliers_screen.dart';
import 'features/purchasing/purchasing_vendors_screen.dart';
import 'models/user.dart';
import 'theme/pos_theme.dart';

/// Everyone lands on the main app menu grid (`/dashboard`) after sign-in,
/// matching `frontend/app/auth/login/page.tsx`.
String homeRouteFor(User? user) {
  if (user == null) return '/login';
  return '/dashboard';
}

/// Where the POS sign-in lands: the overview account (sales manager who is
/// not also a sales rep) goes to the salesmen overview, everyone else to their
/// own transactions list. Matches `frontend/app/auth/pos-login/page.tsx`.
String posHomeRouteFor(User user) =>
    user.isSalesManagerOnly ? '/pos/overview' : '/pos/transactions';

/// POS pages send signed-out users to the POS sign-in (username + password),
/// like the web proxy does for `/dashboard/pos`.
bool _isPosLocation(String location) =>
    location == '/products' || location.startsWith('/pos/');

final routerProvider = Provider<GoRouter>((ref) {
  final authNotifier = ValueNotifier<AuthState>(
    ref.read(authControllerProvider),
  );
  ref.listen<AuthState>(authControllerProvider, (_, next) {
    authNotifier.value = next;
  });

  final router = GoRouter(
    initialLocation: '/login',
    refreshListenable: authNotifier,
    redirect: (context, state) {
      final auth = authNotifier.value;
      if (auth.isRestoring) return null;

      final location = state.matchedLocation;
      final onLogin = location == '/login';
      final onPosLogin = location == '/pos-login';
      if (!auth.isAuthenticated && !onLogin && !onPosLogin) {
        return _isPosLocation(location) ? '/pos-login' : '/login';
      }
      if (auth.isAuthenticated && onLogin) return homeRouteFor(auth.user);
      if (auth.isAuthenticated && onPosLogin) return posHomeRouteFor(auth.user!);
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (ctx, state) => const LoginScreen()),
      GoRoute(
        path: '/pos-login',
        builder: (ctx, state) => const PosLoginScreen(),
      ),
      GoRoute(
        path: '/pos/transactions',
        builder: (ctx, state) => const PosTransactionsScreen(),
      ),
      GoRoute(
        path: '/pos/overview',
        builder: (ctx, state) => const PosOverviewScreen(),
      ),
      GoRoute(
        path: '/dashboard',
        builder: (ctx, state) => const ModuleLauncherScreen(),
      ),
      GoRoute(
        path: '/sales-dashboard',
        builder: (ctx, state) => const SalesDashboard(),
      ),
      GoRoute(
        path: '/products',
        builder: (ctx, state) => const ProductGrid(),
      ),
      GoRoute(
        path: '/inventory',
        builder: (ctx, state) => const InventoryScreen(),
      ),
      GoRoute(
        path: '/catalogue',
        builder: (ctx, state) => const ProductCatalogueScreen(),
      ),
      GoRoute(
        path: '/invoices/:id',
        builder: (ctx, state) =>
            InvoiceViewScreen(invoiceId: state.pathParameters['id']!),
      ),
      GoRoute(
        path: '/hr',
        builder: (ctx, state) => const HrDashboardScreen(),
      ),
      GoRoute(
        path: '/hr/recruitment',
        builder: (ctx, state) => const HrRecruitmentScreen(),
      ),
      GoRoute(
        path: '/hr/performance',
        builder: (ctx, state) => const HrPerformanceScreen(),
      ),
      GoRoute(
        path: '/hr/benefits',
        builder: (ctx, state) => const HrBenefitsScreen(),
      ),
      GoRoute(
        path: '/hr/leave',
        builder: (ctx, state) => const HrLeaveScreen(),
      ),
      GoRoute(
        path: '/hr/attendance',
        builder: (ctx, state) => const HrAttendanceScreen(),
      ),
      GoRoute(
        path: '/hr/employees',
        builder: (ctx, state) => const HrEmployeesScreen(),
      ),
      GoRoute(
        path: '/hr/reports',
        builder: (ctx, state) => const HrReportsScreen(),
      ),
      GoRoute(
        path: '/purchasing',
        redirect: (_, _) => '/purchasing/orders',
      ),
      GoRoute(
        path: '/purchasing/orders',
        builder: (ctx, state) => const PurchasingOrdersScreen(),
      ),
      GoRoute(
        path: '/purchasing/approvals',
        builder: (ctx, state) => const PurchasingApprovalsScreen(),
      ),
      GoRoute(
        path: '/purchasing/requisitions',
        builder: (ctx, state) => const PurchasingRequisitionsScreen(),
      ),
      GoRoute(
        path: '/purchasing/rfqs',
        builder: (ctx, state) => const PurchasingRfqsScreen(),
      ),
      GoRoute(
        path: '/purchasing/vendors',
        builder: (ctx, state) => const PurchasingVendorsScreen(),
      ),
      GoRoute(
        path: '/purchasing/suppliers',
        builder: (ctx, state) => const PurchasingSuppliersScreen(),
      ),
      GoRoute(
        path: '/purchasing/forecast',
        builder: (ctx, state) => const PurchasingForecastScreen(),
      ),
      GoRoute(
        path: '/finance',
        builder: (ctx, state) => const FinanceDashboardScreen(),
      ),
      GoRoute(
        path: '/finance/ar',
        builder: (ctx, state) => const FinanceArScreen(),
      ),
      GoRoute(
        path: '/finance/ap',
        builder: (ctx, state) => const FinanceApScreen(),
      ),
      GoRoute(
        path: '/finance/expenses',
        builder: (ctx, state) => const FinanceExpensesScreen(),
      ),
      GoRoute(
        path: '/finance/gl',
        builder: (ctx, state) => const FinanceGlScreen(),
      ),
      GoRoute(
        path: '/finance/vouchers',
        builder: (ctx, state) => const FinanceVouchersScreen(),
      ),
      GoRoute(
        path: '/finance/petty-cash',
        builder: (ctx, state) => const FinancePettyCashScreen(),
      ),
      GoRoute(
        path: '/finance/aging',
        builder: (ctx, state) => const FinanceAgingScreen(),
      ),
      GoRoute(
        path: '/finance/reconciliation',
        builder: (ctx, state) => const FinanceReconciliationScreen(),
      ),
      GoRoute(
        path: '/finance/reports',
        builder: (ctx, state) => const FinanceReportsScreen(),
      ),
      GoRoute(
        path: '/finance/settings',
        builder: (ctx, state) => const FinanceSettingsScreen(),
      ),
      GoRoute(
        path: '/finance/transactions',
        builder: (ctx, state) => const FinanceTransactionsScreen(),
      ),
    ],
  );

  ref.onDispose(() {
    router.dispose();
    authNotifier.dispose();
  });

  return router;
});

class PosApp extends ConsumerWidget {
  const PosApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(routerProvider);
    return MaterialApp.router(
      title: 'POS',
      theme: posTheme,
      themeMode: ThemeMode.dark,
      routerConfig: router,
    );
  }
}
