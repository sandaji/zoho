import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'features/auth/auth_controller.dart';
import 'features/auth/login_screen.dart';
import 'features/dashboard/sales_dashboard.dart';
import 'features/products/product_grid.dart';
import 'features/products/product_catalogue_screen.dart';
import 'features/quotation/quotation_list_screen.dart';
import 'features/quotation/quotation_editor_screen.dart';
import 'features/invoice/invoice_list_screen.dart';
import 'features/invoice/invoice_verify_screen.dart';
import 'features/invoice/invoice_view_screen.dart';
import 'features/credit_note/credit_note_screen.dart';
import 'features/hr/hr_attendance_screen.dart';
import 'features/hr/hr_benefits_screen.dart';
import 'features/hr/hr_dashboard_screen.dart';
import 'features/hr/hr_employees_screen.dart';
import 'features/hr/hr_leave_screen.dart';
import 'features/hr/hr_performance_screen.dart';
import 'features/hr/hr_recruitment_screen.dart';
import 'features/hr/hr_reports_screen.dart';
import 'features/inventory/inventory_screen.dart';
import 'models/user.dart';
import 'theme/pos_theme.dart';

/// Landing route after sign-in, matching `frontend/app/auth/pos-login/page.tsx`:
/// `sales_manager` (without `sales_rep`) lands on `/dashboard`; everyone else
/// lands on `/products`.
String homeRouteFor(User? user) {
  if (user == null) return '/login';
  if (user.isSalesManagerOnly) return '/dashboard';
  return '/products';
}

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

      final onLogin = state.matchedLocation == '/login';
      if (!auth.isAuthenticated && !onLogin) return '/login';
      if (auth.isAuthenticated && onLogin) return homeRouteFor(auth.user);
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (ctx, state) => const LoginScreen()),
      GoRoute(
        path: '/dashboard',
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
        path: '/quotations',
        builder: (ctx, state) => const QuotationListScreen(),
      ),
      GoRoute(
        path: '/quotations/new',
        builder: (ctx, state) => const QuotationEditorScreen(),
      ),
      GoRoute(
        path: '/quotations/:id/edit',
        builder: (ctx, state) =>
            QuotationEditorScreen(quotationId: state.pathParameters['id']),
      ),
      GoRoute(
        path: '/invoices',
        builder: (ctx, state) => const InvoiceListScreen(),
      ),
      GoRoute(
        path: '/invoices/:id/verify',
        builder: (ctx, state) =>
            InvoiceVerifyScreen(invoiceId: state.pathParameters['id']!),
      ),
      GoRoute(
        path: '/invoices/:id',
        builder: (ctx, state) =>
            InvoiceViewScreen(invoiceId: state.pathParameters['id']!),
      ),
      GoRoute(
        path: '/credit-notes/:invoiceId/new',
        builder: (ctx, state) =>
            CreditNoteScreen(invoiceId: state.pathParameters['invoiceId']!),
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
