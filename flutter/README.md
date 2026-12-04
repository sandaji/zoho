# pos_app

A new Flutter project.

## Getting Started


      lib/
├── main.dart
├── app.dart                            # MaterialApp + router + theme
├── core/
│   ├── config.dart                     # API base URL, currency = KES
│   ├── api_client.dart                 # Dio wrapper with auth interceptor
│   ├── local_db.dart                   # Drift/SQLite offline cache
│   └── sync_service.dart               # Background push/pull of queued sales
├── features/
│   ├── auth/
│   │   ├── login_screen.dart           # Username + password
│   │   └── auth_controller.dart
│   ├── quotation/
│   │   ├── quotation_list_screen.dart  # Drafts (active, pending, expired)
│   │   ├── quotation_editor_screen.dart # Create/revise draft
│   │   └── quotation_controller.dart
│   ├── invoice/
│   │   ├── invoice_verify_screen.dart  # Physical stock verification
│   │   ├── invoice_view_screen.dart    # Immutable view
│   │   └── invoice_controller.dart
│   ├── credit_note/
│   │   ├── credit_note_screen.dart
│   │   └── credit_note_controller.dart
│   ├── products/
│   │   ├── product_grid.dart           # Main cashier view
│   │   └── product_search.dart
│   ├── cart/
│   │   └── cart_panel.dart
│   └── dashboard/
│       └── sales_dashboard.dart
├── models/
│   ├── product.dart
│   ├── quotation.dart
│   ├── invoice.dart
│   ├── credit_note.dart
│   └── user.dart
├── theme/
│   └── pos_theme.dart
└── widgets/
    ├── numpad.dart                     # On-screen keypad for touchscreen
    ├── document_status_badge.dart
    └── receipt_preview.dart