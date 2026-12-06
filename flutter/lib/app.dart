import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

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
import 'theme/pos_theme.dart';

final _router = GoRouter(
  initialLocation: '/login',
  routes: [
    GoRoute(path: '/login', builder: (ctx, state) => const LoginScreen()),
    GoRoute(
      path: '/dashboard',
      builder: (ctx, state) => const SalesDashboard(),
    ),
    GoRoute(path: '/products', builder: (ctx, state) => const ProductGrid()),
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
  ],
);

class PosApp extends ConsumerWidget {
  const PosApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return MaterialApp.router(
      title: 'POS',
      theme: posTheme,
      themeMode: ThemeMode.dark,
      routerConfig: _router,
    );
  }
}
