import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:pos_app/app.dart';
import 'package:pos_app/models/product.dart';

void main() {
  testWidgets('App starts on the login screen', (WidgetTester tester) async {
    await tester.pumpWidget(const ProviderScope(child: PosApp()));
    await tester.pumpAndSettle();

    expect(find.text('Welcome Back'), findsOneWidget);
    expect(find.text('Department ID'), findsOneWidget);
    expect(find.text('Access ID'), findsOneWidget);
    expect(find.text('Password'), findsOneWidget);
    expect(find.text('Sign In'), findsOneWidget);
  });

  test('Parses product catalogue pricing and branch stock metadata', () {
    final product = Product.fromJson({
      'id': 'product-1',
      'name': 'Coffee',
      'sku': 'COF-001',
      'unit_price': '250.50',
      'cost_price': 180,
      'unit_of_measurement': 'bag',
      'branchInventory': [
        {
          'quantity': 8,
          'available': 7,
          'reorder_level': 4,
          'reorder_quantity': 16,
        },
      ],
    });

    expect(product.price, 250.5);
    expect(product.costPrice, 180);
    expect(product.unit, 'bag');
    expect(product.stockQty, 7);
    expect(product.reorderLevel, 4);
    expect(product.reorderQuantity, 16);
  });
}
