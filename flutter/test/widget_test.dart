import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:pos_app/app.dart';
import 'package:pos_app/models/invoice.dart';
import 'package:pos_app/widgets/receipt_preview.dart';

void main() {
  testWidgets('App starts on the login screen', (WidgetTester tester) async {
    await tester.pumpWidget(const ProviderScope(child: PosApp()));
    await tester.pumpAndSettle();

    expect(find.text('POS Login'), findsOneWidget);
    expect(find.text('Username'), findsOneWidget);
    expect(find.text('Password'), findsOneWidget);
    expect(find.text('Sign In'), findsOneWidget);
  });

  test('Builds ESC/POS receipt bytes', () async {
    final invoice = Invoice(
      id: 'invoice-1',
      number: 'INV-0001',
      status: 'paid',
      items: const [
        InvoiceItem(
          id: 'item-1',
          productId: 'product-1',
          name: 'Coffee',
          unitPrice: 250,
          qty: 2,
        ),
      ],
      subtotal: 500,
      taxRate: 16,
      taxAmount: 80,
      discountAmount: 0,
      total: 580,
      amountPaid: 600,
      createdAt: DateTime(2026),
    );

    final bytes = await buildThermalReceiptBytes(invoice);

    expect(bytes, isNotEmpty);
    expect(bytes, contains(0x1b));
  });
}
