import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';

// ── Models ────────────────────────────────────────────────────────────────────

class FinancialSummary {
  final double revenue;
  final double expenses;
  final double profit;
  final double netMargin;
  final double cashBalance;
  final double accountsReceivable;
  final double accountsPayable;
  final int salesCount;

  const FinancialSummary({
    this.revenue = 0,
    this.expenses = 0,
    this.profit = 0,
    this.netMargin = 0,
    this.cashBalance = 0,
    this.accountsReceivable = 0,
    this.accountsPayable = 0,
    this.salesCount = 0,
  });

  factory FinancialSummary.fromJson(Map<String, dynamic> json) =>
      FinancialSummary(
        revenue: (json['revenue'] as num?)?.toDouble() ?? 0,
        expenses: (json['expenses'] as num?)?.toDouble() ?? 0,
        profit: (json['profit'] as num?)?.toDouble() ?? 0,
        netMargin: (json['netMargin'] as num?)?.toDouble() ?? 0,
        cashBalance: (json['cashBalance'] as num?)?.toDouble() ?? 0,
        accountsReceivable:
            (json['accountsReceivable'] as num?)?.toDouble() ?? 0,
        accountsPayable: (json['accountsPayable'] as num?)?.toDouble() ?? 0,
        salesCount: (json['salesCount'] as num?)?.toInt() ?? 0,
      );
}

class FinanceTransaction {
  final String id;
  final String date;
  final String description;
  final String category;
  final String type;
  final double amount;
  final String status;
  final String reference;

  const FinanceTransaction({
    required this.id,
    required this.date,
    required this.description,
    this.category = '',
    this.type = '',
    this.amount = 0,
    this.status = '',
    this.reference = '',
  });

  factory FinanceTransaction.fromJson(Map<String, dynamic> json) =>
      FinanceTransaction(
        id: json['id']?.toString() ?? '',
        date: (json['date'] ?? json['transactionDate'] ?? json['createdAt'])
                ?.toString() ??
            '',
        description:
            (json['description'] ?? json['memo'] ?? json['narration'])
                    ?.toString() ??
                '-',
        category: json['category']?.toString() ?? '-',
        type: (json['type'] ?? json['entryType'])?.toString() ?? '-',
        amount: (json['amount'] as num?)?.toDouble() ??
            (json['total'] as num?)?.toDouble() ??
            0,
        status: json['status']?.toString() ?? 'posted',
        reference:
            (json['reference'] ?? json['referenceNumber'])?.toString() ?? '-',
      );
}

class BankAccountSummary {
  final String id;
  final String name;
  final String bankName;
  final String accountNumber;
  final double balance;
  final String currency;

  const BankAccountSummary({
    required this.id,
    required this.name,
    this.bankName = '',
    this.accountNumber = '',
    this.balance = 0,
    this.currency = 'KES',
  });

  factory BankAccountSummary.fromJson(Map<String, dynamic> json) =>
      BankAccountSummary(
        id: json['id']?.toString() ?? '',
        name: (json['name'] ?? json['accountName'])?.toString() ?? 'Account',
        bankName: json['bankName']?.toString() ?? '',
        accountNumber: json['accountNumber']?.toString() ?? '',
        balance: (json['balance'] as num?)?.toDouble() ??
            (json['currentBalance'] as num?)?.toDouble() ??
            0,
        currency: json['currency']?.toString() ?? 'KES',
      );
}

class FinanceAlertItem {
  final String id;
  final String title;
  final String message;
  final String severity;

  const FinanceAlertItem({
    required this.id,
    required this.title,
    required this.message,
    this.severity = 'info',
  });

  factory FinanceAlertItem.fromJson(Map<String, dynamic> json) =>
      FinanceAlertItem(
        id: json['id']?.toString() ?? '',
        title: json['title']?.toString() ?? 'Alert',
        message: json['message']?.toString() ?? '',
        severity: json['severity']?.toString() ?? 'info',
      );
}

class PlQuickPreview {
  final double revenue;
  final double expenses;
  final double netIncome;
  final double grossProfit;

  const PlQuickPreview({
    this.revenue = 0,
    this.expenses = 0,
    this.netIncome = 0,
    this.grossProfit = 0,
  });

  factory PlQuickPreview.fromJson(Map<String, dynamic> json) => PlQuickPreview(
        revenue: (json['revenue'] as num?)?.toDouble() ??
            (json['totalRevenue'] as num?)?.toDouble() ??
            0,
        expenses: (json['expenses'] as num?)?.toDouble() ??
            (json['totalExpenses'] as num?)?.toDouble() ??
            0,
        netIncome: (json['netIncome'] as num?)?.toDouble() ??
            (json['profit'] as num?)?.toDouble() ??
            0,
        grossProfit: (json['grossProfit'] as num?)?.toDouble() ?? 0,
      );
}

class TaxSummary {
  final double taxCollected;
  final double taxPaid;
  final double netTaxLiability;

  const TaxSummary({
    this.taxCollected = 0,
    this.taxPaid = 0,
    this.netTaxLiability = 0,
  });

  factory TaxSummary.fromJson(Map<String, dynamic> json) => TaxSummary(
        taxCollected: (json['taxCollected'] as num?)?.toDouble() ??
            (json['outputTax'] as num?)?.toDouble() ??
            0,
        taxPaid: (json['taxPaid'] as num?)?.toDouble() ??
            (json['inputTax'] as num?)?.toDouble() ??
            0,
        netTaxLiability: (json['netTaxLiability'] as num?)?.toDouble() ??
            (json['netTax'] as num?)?.toDouble() ??
            0,
      );
}

// ── Providers ─────────────────────────────────────────────────────────────────

List<Map<String, dynamic>> _extractList(dynamic data, String key) {
  if (data is List) return data.whereType<Map<String, dynamic>>().toList();
  if (data is Map && data[key] is List) {
    return (data[key] as List).whereType<Map<String, dynamic>>().toList();
  }
  return const [];
}

final financialSummaryProvider =
    FutureProvider.autoDispose<FinancialSummary>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/finance/summary');
  final data = res.data;
  if (data is Map<String, dynamic>) return FinancialSummary.fromJson(data);
  return const FinancialSummary();
});

final financeTransactionsProvider =
    FutureProvider.autoDispose<List<FinanceTransaction>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/finance/transactions');
  return _extractList(res.data, 'transactions')
      .map(FinanceTransaction.fromJson)
      .toList();
});

final bankAccountsProvider =
    FutureProvider.autoDispose<List<BankAccountSummary>>((ref) async {
  final api = ref.watch(apiClientProvider);
  try {
    final res = await api.get<dynamic>('/finance/bank/accounts');
    return _extractList(res.data, 'accounts')
        .map(BankAccountSummary.fromJson)
        .toList();
  } catch (_) {
    return const [];
  }
});

final financeAlertsProvider =
    FutureProvider.autoDispose<List<FinanceAlertItem>>((ref) async {
  final api = ref.watch(apiClientProvider);
  try {
    final res = await api.get<dynamic>('/finance/alerts');
    return _extractList(res.data, 'alerts')
        .map(FinanceAlertItem.fromJson)
        .toList();
  } catch (_) {
    return const [];
  }
});

final plPreviewProvider =
    FutureProvider.autoDispose<PlQuickPreview?>((ref) async {
  final api = ref.watch(apiClientProvider);
  try {
    final res = await api.get<dynamic>('/finance/pl-preview');
    final data = res.data;
    if (data is Map<String, dynamic>) return PlQuickPreview.fromJson(data);
  } catch (_) {}
  return null;
});

final taxSummaryProvider =
    FutureProvider.autoDispose<TaxSummary?>((ref) async {
  final api = ref.watch(apiClientProvider);
  try {
    final res = await api.get<dynamic>('/finance/tax-summary');
    final data = res.data;
    if (data is Map<String, dynamic>) return TaxSummary.fromJson(data);
  } catch (_) {}
  return null;
});

// ── Accounts Receivable (AR) ──────────────────────────────────────────────────

class ReceivableItem {
  final String id;
  final String customerName;
  final String customerEmail;
  final String invoiceNo;
  final String invoiceDate;
  final String dueDate;
  final double totalAmount;
  final double balance;
  final String status;

  const ReceivableItem({
    required this.id,
    required this.customerName,
    this.customerEmail = '',
    required this.invoiceNo,
    this.invoiceDate = '',
    this.dueDate = '',
    this.totalAmount = 0,
    this.balance = 0,
    this.status = 'outstanding',
  });

  bool get isOverdue {
    if (status == 'paid') return false;
    final dt = DateTime.tryParse(dueDate);
    if (dt == null) return false;
    return DateTime.now().isAfter(dt);
  }

  factory ReceivableItem.fromJson(Map<String, dynamic> json) => ReceivableItem(
        id: json['id']?.toString() ?? '',
        customerName: (json['customer_name'] ?? json['customerName'])
                ?.toString() ??
            'Unknown Customer',
        customerEmail: (json['customer_email'] ?? json['customerEmail'])
                ?.toString() ??
            '',
        invoiceNo:
            (json['invoice_no'] ?? json['invoiceNo'])?.toString() ?? '-',
        invoiceDate:
            (json['invoice_date'] ?? json['invoiceDate'])?.toString() ?? '',
        dueDate: (json['due_date'] ?? json['dueDate'])?.toString() ?? '',
        totalAmount: ((json['total_amount'] ?? json['totalAmount']) as num?)
                ?.toDouble() ??
            0,
        balance: (json['balance'] as num?)?.toDouble() ?? 0,
        status: json['status']?.toString() ?? 'outstanding',
      );
}

final receivablesProvider =
    FutureProvider.autoDispose<List<ReceivableItem>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/finance/ar/list');
  return _extractList(res.data, 'receivables')
      .map(ReceivableItem.fromJson)
      .toList();
});

// ── Accounts Payable (AP) ─────────────────────────────────────────────────────

class PayableItem {
  final String id;
  final String vendorName;
  final String vendorEmail;
  final String billNo;
  final String billDate;
  final String dueDate;
  final double totalAmount;
  final double balance;
  final String status;

  const PayableItem({
    required this.id,
    required this.vendorName,
    this.vendorEmail = '',
    required this.billNo,
    this.billDate = '',
    this.dueDate = '',
    this.totalAmount = 0,
    this.balance = 0,
    this.status = 'outstanding',
  });

  bool get isOverdue {
    if (status == 'paid') return false;
    final dt = DateTime.tryParse(dueDate);
    if (dt == null) return false;
    return DateTime.now().isAfter(dt);
  }

  factory PayableItem.fromJson(Map<String, dynamic> json) => PayableItem(
        id: json['id']?.toString() ?? '',
        vendorName: (json['vendor_name'] ?? json['vendorName'])?.toString() ??
            'Unknown Vendor',
        vendorEmail:
            (json['vendor_email'] ?? json['vendorEmail'])?.toString() ?? '',
        billNo: (json['bill_no'] ?? json['billNo'])?.toString() ?? '-',
        billDate: (json['bill_date'] ?? json['billDate'])?.toString() ?? '',
        dueDate: (json['due_date'] ?? json['dueDate'])?.toString() ?? '',
        totalAmount: ((json['total_amount'] ?? json['totalAmount']) as num?)
                ?.toDouble() ??
            0,
        balance: (json['balance'] as num?)?.toDouble() ?? 0,
        status: json['status']?.toString() ?? 'outstanding',
      );
}

final payablesProvider =
    FutureProvider.autoDispose<List<PayableItem>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/finance/ap/list');
  return _extractList(res.data, 'payables')
      .map(PayableItem.fromJson)
      .toList();
});

// ── Expense Reports ───────────────────────────────────────────────────────────

class ExpenseItemModel {
  final String expenseDate;
  final String vendor;
  final String category;
  final double amount;
  final String description;

  const ExpenseItemModel({
    required this.expenseDate,
    required this.vendor,
    required this.category,
    required this.amount,
    this.description = '',
  });

  Map<String, dynamic> toJson() => {
        'expenseDate': expenseDate,
        'vendor': vendor,
        'category': category,
        'amount': amount,
        if (description.isNotEmpty) 'description': description,
      };
}

class ExpenseReportModel {
  final String id;
  final String expenseNumber;
  final String status;
  final String employeeName;
  final String employeeEmail;
  final String departmentName;
  final double totalAmount;
  final String notes;
  final String createdAt;

  const ExpenseReportModel({
    required this.id,
    required this.expenseNumber,
    required this.status,
    this.employeeName = '',
    this.employeeEmail = '',
    this.departmentName = '-',
    this.totalAmount = 0,
    this.notes = '',
    this.createdAt = '',
  });

  factory ExpenseReportModel.fromJson(Map<String, dynamic> json) {
    final emp = json['employee'] as Map<String, dynamic>?;
    final dept = json['department'] as Map<String, dynamic>?;
    return ExpenseReportModel(
      id: json['id']?.toString() ?? '',
      expenseNumber: json['expenseNumber']?.toString() ?? '-',
      status: json['status']?.toString() ?? 'DRAFT',
      employeeName: emp?['name']?.toString() ?? '',
      employeeEmail: emp?['email']?.toString() ?? '',
      departmentName: dept?['name']?.toString() ?? '-',
      totalAmount: (json['totalAmount'] as num?)?.toDouble() ?? 0,
      notes: json['notes']?.toString() ?? '',
      createdAt: json['createdAt']?.toString() ?? '',
    );
  }
}

final expenseReportsProvider =
    FutureProvider.autoDispose<List<ExpenseReportModel>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/finance/expenses');
  return _extractList(res.data, 'reports')
      .map(ExpenseReportModel.fromJson)
      .toList();
});

// ── General Ledger (GL) ───────────────────────────────────────────────────────

class GlAccount {
  final String id;
  final String accountName;
  final String accountCode;
  final String accountType;

  const GlAccount({
    required this.id,
    required this.accountName,
    required this.accountCode,
    this.accountType = '',
  });

  factory GlAccount.fromJson(Map<String, dynamic> json) => GlAccount(
        id: json['id']?.toString() ?? '',
        accountName: json['account_name']?.toString() ?? '',
        accountCode: json['account_code']?.toString() ?? '',
        accountType: json['account_type']?.toString() ?? '',
      );
}

class GlJournal {
  final String id;
  final String name;
  final String code;

  const GlJournal({
    required this.id,
    required this.name,
    this.code = '',
  });

  factory GlJournal.fromJson(Map<String, dynamic> json) => GlJournal(
        id: json['id']?.toString() ?? '',
        name: json['name']?.toString() ?? '',
        code: json['code']?.toString() ?? '',
      );
}

class GlJournalEntry {
  final String id;
  final String entryNo;
  final String entryDate;
  final String description;
  final double debit;
  final double credit;
  final String accountName;
  final String accountCode;

  const GlJournalEntry({
    required this.id,
    required this.entryNo,
    required this.entryDate,
    this.description = '',
    this.debit = 0,
    this.credit = 0,
    this.accountName = '',
    this.accountCode = '',
  });

  factory GlJournalEntry.fromJson(Map<String, dynamic> json) {
    final acc = json['account'] as Map<String, dynamic>?;
    return GlJournalEntry(
      id: json['id']?.toString() ?? '',
      entryNo: (json['entry_no'] ?? json['entryNo'])?.toString() ?? '-',
      entryDate: (json['entry_date'] ?? json['entryDate'])?.toString() ?? '',
      description: json['description']?.toString() ?? '',
      debit: (json['debit'] as num?)?.toDouble() ?? 0,
      credit: (json['credit'] as num?)?.toDouble() ?? 0,
      accountName: acc?['account_name']?.toString() ?? '-',
      accountCode: acc?['account_code']?.toString() ?? '',
    );
  }
}

final glEntriesProvider =
    FutureProvider.autoDispose<List<GlJournalEntry>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/finance/gl/entries');
  return _extractList(res.data, 'entries')
      .map(GlJournalEntry.fromJson)
      .toList();
});

final glJournalsProvider =
    FutureProvider.autoDispose<List<GlJournal>>((ref) async {
  final api = ref.watch(apiClientProvider);
  try {
    final res = await api.get<dynamic>('/finance/gl/journals');
    return _extractList(res.data, 'journals')
        .map(GlJournal.fromJson)
        .toList();
  } catch (_) {
    return const [];
  }
});

final glAccountsProvider =
    FutureProvider.autoDispose<List<GlAccount>>((ref) async {
  final api = ref.watch(apiClientProvider);
  try {
    final res = await api.get<dynamic>('/finance/accounts');
    return _extractList(res.data, 'accounts')
        .map(GlAccount.fromJson)
        .toList();
  } catch (_) {
    return const [];
  }
});

// ── Payment Vouchers ──────────────────────────────────────────────────────────

class PaymentVoucherModel {
  final String id;
  final String voucherNumber;
  final String status;
  final String payeeName;
  final String category;
  final String description;
  final double amount;
  final String paymentMethod;
  final String requestedByName;
  final String requestedByEmail;
  final String paymentDate;

  const PaymentVoucherModel({
    required this.id,
    required this.voucherNumber,
    required this.status,
    required this.payeeName,
    required this.category,
    this.description = '',
    this.amount = 0,
    this.paymentMethod = '',
    this.requestedByName = '',
    this.requestedByEmail = '',
    this.paymentDate = '',
  });

  factory PaymentVoucherModel.fromJson(Map<String, dynamic> json) {
    final req = json['requestedBy'] as Map<String, dynamic>?;
    return PaymentVoucherModel(
      id: json['id']?.toString() ?? '',
      voucherNumber: json['voucherNumber']?.toString() ?? '-',
      status: json['status']?.toString() ?? 'DRAFT',
      payeeName: json['payeeName']?.toString() ?? '-',
      category: json['category']?.toString() ?? '-',
      description: json['description']?.toString() ?? '',
      amount: (json['amount'] as num?)?.toDouble() ?? 0,
      paymentMethod: json['paymentMethod']?.toString() ?? '',
      requestedByName: req?['name']?.toString() ?? '',
      requestedByEmail: req?['email']?.toString() ?? '',
      paymentDate: json['paymentDate']?.toString() ?? '',
    );
  }
}

final paymentVouchersProvider =
    FutureProvider.autoDispose<List<PaymentVoucherModel>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/finance/vouchers');
  return _extractList(res.data, 'vouchers')
      .map(PaymentVoucherModel.fromJson)
      .toList();
});

// ── Petty Cash ────────────────────────────────────────────────────────────────

class PettyCashEntryModel {
  final String id;
  final String entryNumber;
  final String type; // TOPUP | DISBURSEMENT
  final double amount;
  final double balanceAfter;
  final String payee;
  final String category;
  final String description;
  final String receiptRef;
  final String entryDate;
  final String recordedById;
  final String recordedByName;
  final String? voidedAt;
  final String voidReason;

  const PettyCashEntryModel({
    required this.id,
    required this.entryNumber,
    required this.type,
    required this.amount,
    required this.balanceAfter,
    this.payee = '',
    this.category = '',
    this.description = '',
    this.receiptRef = '',
    this.entryDate = '',
    this.recordedById = '',
    this.recordedByName = '-',
    this.voidedAt,
    this.voidReason = '',
  });

  factory PettyCashEntryModel.fromJson(Map<String, dynamic> json) {
    final rec = json['recordedBy'] as Map<String, dynamic>?;
    return PettyCashEntryModel(
      id: json['id']?.toString() ?? '',
      entryNumber: json['entryNumber']?.toString() ?? '-',
      type: json['type']?.toString() ?? 'DISBURSEMENT',
      amount: (json['amount'] as num?)?.toDouble() ?? 0,
      balanceAfter: (json['balanceAfter'] as num?)?.toDouble() ?? 0,
      payee: json['payee']?.toString() ?? '',
      category: json['category']?.toString() ?? '',
      description: json['description']?.toString() ?? '',
      receiptRef: json['receiptRef']?.toString() ?? '',
      entryDate: json['entryDate']?.toString() ?? '',
      recordedById: json['recordedById']?.toString() ?? '',
      recordedByName:
          rec?['name']?.toString() ?? rec?['email']?.toString() ?? '-',
      voidedAt: json['voidedAt']?.toString(),
      voidReason: json['voidReason']?.toString() ?? '',
    );
  }
}

class PettyCashFundModel {
  final String id;
  final String name;
  final String custodianId;
  final String custodianName;
  final double imprestAmount;
  final double maxPerTransaction;
  final double balance;
  final List<PettyCashEntryModel> entries;

  const PettyCashFundModel({
    required this.id,
    required this.name,
    required this.custodianId,
    this.custodianName = '-',
    this.imprestAmount = 0,
    this.maxPerTransaction = 0,
    this.balance = 0,
    this.entries = const [],
  });

  factory PettyCashFundModel.fromJson(Map<String, dynamic> json) {
    final cust = json['custodian'] as Map<String, dynamic>?;
    final rawEntries = json['entries'] as List<dynamic>? ?? const [];
    return PettyCashFundModel(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? 'Petty Cash',
      custodianId: json['custodianId']?.toString() ?? '',
      custodianName:
          cust?['name']?.toString() ?? cust?['email']?.toString() ?? '-',
      imprestAmount: (json['imprestAmount'] as num?)?.toDouble() ?? 0,
      maxPerTransaction: (json['maxPerTransaction'] as num?)?.toDouble() ?? 0,
      balance: (json['balance'] as num?)?.toDouble() ?? 0,
      entries: rawEntries
          .whereType<Map<String, dynamic>>()
          .map(PettyCashEntryModel.fromJson)
          .toList(),
    );
  }
}

final pettyCashFundsProvider =
    FutureProvider.autoDispose<List<PettyCashFundModel>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/finance/petty-cash/funds');
  return _extractList(res.data, 'funds')
      .map(PettyCashFundModel.fromJson)
      .toList();
});

final pettyCashFundDetailProvider = FutureProvider.autoDispose
    .family<PettyCashFundModel?, String>((ref, id) async {
  if (id.isEmpty) return null;
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/finance/petty-cash/funds/$id');
  final data = res.data;
  if (data is Map<String, dynamic>) return PettyCashFundModel.fromJson(data);
  return null;
});

// ── Aging Report ──────────────────────────────────────────────────────────────

class ArAgingReport {
  final double current;
  final double days1To30;
  final double days31To60;
  final double days61To90;
  final double over90Days;
  final double total;

  const ArAgingReport({
    this.current = 0,
    this.days1To30 = 0,
    this.days31To60 = 0,
    this.days61To90 = 0,
    this.over90Days = 0,
    this.total = 0,
  });

  factory ArAgingReport.fromJson(Map<String, dynamic> json) => ArAgingReport(
        current: (json['current'] as num?)?.toDouble() ?? 0,
        days1To30: (json['1-30_days'] as num?)?.toDouble() ?? 0,
        days31To60: (json['31-60_days'] as num?)?.toDouble() ?? 0,
        days61To90: (json['61-90_days'] as num?)?.toDouble() ?? 0,
        over90Days: (json['over_90_days'] as num?)?.toDouble() ?? 0,
        total: (json['total'] as num?)?.toDouble() ?? 0,
      );
}

final arAgingReportProvider =
    FutureProvider.autoDispose<ArAgingReport>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/finance/ar/aging');
  final data = res.data;
  if (data is Map<String, dynamic>) return ArAgingReport.fromJson(data);
  return const ArAgingReport();
});

// ── Financial Reports (P&L, Balance Sheet, Cash Flow) ─────────────────────────

class ReportAccountItem {
  final String id;
  final String accountCode;
  final String accountName;
  final String category;
  final double amount;

  const ReportAccountItem({
    required this.id,
    this.accountCode = '',
    this.accountName = '',
    this.category = '',
    this.amount = 0,
  });

  factory ReportAccountItem.fromJson(Map<String, dynamic> json) =>
      ReportAccountItem(
        id: json['id']?.toString() ?? '',
        accountCode: json['account_code']?.toString() ?? '',
        accountName: json['account_name']?.toString() ?? '',
        category: json['category']?.toString() ?? '',
        amount: ((json['amount'] ?? json['balance']) as num?)?.toDouble() ?? 0,
      );
}

class ProfitLossReport {
  final List<ReportAccountItem> revenueItems;
  final List<ReportAccountItem> expenseItems;
  final double totalRevenue;
  final double totalExpenses;
  final double netIncome;

  const ProfitLossReport({
    this.revenueItems = const [],
    this.expenseItems = const [],
    this.totalRevenue = 0,
    this.totalExpenses = 0,
    this.netIncome = 0,
  });

  factory ProfitLossReport.fromJson(Map<String, dynamic> json) =>
      ProfitLossReport(
        revenueItems: _extractList(json['revenueItems'], 'revenueItems')
            .map(ReportAccountItem.fromJson)
            .toList(),
        expenseItems: _extractList(json['expenseItems'], 'expenseItems')
            .map(ReportAccountItem.fromJson)
            .toList(),
        totalRevenue: (json['totalRevenue'] as num?)?.toDouble() ?? 0,
        totalExpenses: (json['totalExpenses'] as num?)?.toDouble() ?? 0,
        netIncome: (json['netIncome'] as num?)?.toDouble() ?? 0,
      );
}

class BalanceSheetReport {
  final List<ReportAccountItem> assets;
  final List<ReportAccountItem> liabilities;
  final List<ReportAccountItem> equity;
  final double totalAssets;
  final double totalLiabilities;
  final double totalEquity;

  const BalanceSheetReport({
    this.assets = const [],
    this.liabilities = const [],
    this.equity = const [],
    this.totalAssets = 0,
    this.totalLiabilities = 0,
    this.totalEquity = 0,
  });

  factory BalanceSheetReport.fromJson(Map<String, dynamic> json) =>
      BalanceSheetReport(
        assets: _extractList(json['assets'], 'assets')
            .map(ReportAccountItem.fromJson)
            .toList(),
        liabilities: _extractList(json['liabilities'], 'liabilities')
            .map(ReportAccountItem.fromJson)
            .toList(),
        equity: _extractList(json['equity'], 'equity')
            .map(ReportAccountItem.fromJson)
            .toList(),
        totalAssets: (json['totalAssets'] as num?)?.toDouble() ?? 0,
        totalLiabilities: (json['totalLiabilities'] as num?)?.toDouble() ?? 0,
        totalEquity: (json['totalEquity'] as num?)?.toDouble() ?? 0,
      );
}

class CashFlowEntryItem {
  final String id;
  final String date;
  final String description;
  final String account;
  final double amount;

  const CashFlowEntryItem({
    required this.id,
    this.date = '',
    this.description = '',
    this.account = '',
    this.amount = 0,
  });

  factory CashFlowEntryItem.fromJson(Map<String, dynamic> json) =>
      CashFlowEntryItem(
        id: json['id']?.toString() ?? '',
        date: json['date']?.toString() ?? '',
        description: json['description']?.toString() ?? '',
        account: json['account']?.toString() ?? '',
        amount: (json['amount'] as num?)?.toDouble() ?? 0,
      );
}

class CashFlowReport {
  final double cashIn;
  final double cashOut;
  final double netChange;
  final List<CashFlowEntryItem> details;

  const CashFlowReport({
    this.cashIn = 0,
    this.cashOut = 0,
    this.netChange = 0,
    this.details = const [],
  });

  factory CashFlowReport.fromJson(Map<String, dynamic> json) {
    final summary = json['summary'] as Map<String, dynamic>? ?? const {};
    return CashFlowReport(
      cashIn: (summary['cashIn'] as num?)?.toDouble() ?? 0,
      cashOut: (summary['cashOut'] as num?)?.toDouble() ?? 0,
      netChange: (summary['netChange'] as num?)?.toDouble() ?? 0,
      details: _extractList(json['details'], 'details')
          .map(CashFlowEntryItem.fromJson)
          .toList(),
    );
  }
}

final profitLossReportProvider =
    FutureProvider.autoDispose<ProfitLossReport>((ref) async {
  final api = ref.watch(apiClientProvider);
  final now = DateTime.now();
  final start = DateTime(now.year, 1, 1).toIso8601String();
  final end = now.toIso8601String();
  final res = await api.get<dynamic>(
    '/finance/reports/profit-loss',
    params: {'startDate': start, 'endDate': end},
  );
  final data = res.data;
  if (data is Map<String, dynamic>) return ProfitLossReport.fromJson(data);
  return const ProfitLossReport();
});

final balanceSheetReportProvider =
    FutureProvider.autoDispose<BalanceSheetReport>((ref) async {
  final api = ref.watch(apiClientProvider);
  final date = DateTime.now().toIso8601String();
  final res = await api.get<dynamic>(
    '/finance/reports/balance-sheet',
    params: {'date': date},
  );
  final data = res.data;
  if (data is Map<String, dynamic>) return BalanceSheetReport.fromJson(data);
  return const BalanceSheetReport();
});

final cashFlowReportProvider =
    FutureProvider.autoDispose<CashFlowReport>((ref) async {
  final api = ref.watch(apiClientProvider);
  final now = DateTime.now();
  final start = DateTime(now.year, 1, 1).toIso8601String();
  final end = now.toIso8601String();
  final res = await api.get<dynamic>(
    '/finance/reports/cash-flow',
    params: {'startDate': start, 'endDate': end},
  );
  final data = res.data;
  if (data is Map<String, dynamic>) return CashFlowReport.fromJson(data);
  return const CashFlowReport();
});

// ── Finance Settings (Fiscal Periods & Budgets) ───────────────────────────────

class FiscalPeriodModel {
  final String id;
  final String name;
  final String startDate;
  final String endDate;
  final String status;
  final bool isLocked;

  const FiscalPeriodModel({
    required this.id,
    required this.name,
    this.startDate = '',
    this.endDate = '',
    this.status = 'open',
    this.isLocked = false,
  });

  factory FiscalPeriodModel.fromJson(Map<String, dynamic> json) =>
      FiscalPeriodModel(
        id: json['id']?.toString() ?? '',
        name: json['name']?.toString() ?? '',
        startDate: json['startDate']?.toString() ?? '',
        endDate: json['endDate']?.toString() ?? '',
        status: json['status']?.toString() ?? 'open',
        isLocked: json['isLocked'] == true,
      );
}

class BudgetItemModel {
  final String id;
  final String budgetName;
  final String accountCode;
  final String accountName;
  final double budgetedAmount;
  final double actualAmount;
  final double variance;
  final num variancePercent;
  final String status;

  const BudgetItemModel({
    required this.id,
    required this.budgetName,
    this.accountCode = '',
    this.accountName = '',
    this.budgetedAmount = 0,
    this.actualAmount = 0,
    this.variance = 0,
    this.variancePercent = 0,
    this.status = 'draft',
  });

  factory BudgetItemModel.fromJson(Map<String, dynamic> json) =>
      BudgetItemModel(
        id: json['id']?.toString() ?? '',
        budgetName: json['budgetName']?.toString() ?? '',
        accountCode: json['accountCode']?.toString() ?? '',
        accountName: json['accountName']?.toString() ?? '',
        budgetedAmount: (json['budgetedAmount'] as num?)?.toDouble() ?? 0,
        actualAmount: (json['actualAmount'] as num?)?.toDouble() ?? 0,
        variance: (json['variance'] as num?)?.toDouble() ?? 0,
        variancePercent: (json['variancePercent'] as num?) ?? 0,
        status: json['status']?.toString() ?? 'draft',
      );
}

final fiscalPeriodsProvider = FutureProvider.autoDispose
    .family<List<FiscalPeriodModel>, int>((ref, year) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>(
    '/finance/periods',
    params: {'year': year},
  );
  return _extractList(res.data, 'periods')
      .map(FiscalPeriodModel.fromJson)
      .toList();
});

final budgetsProvider = FutureProvider.autoDispose
    .family<List<BudgetItemModel>, int>((ref, year) async {
  final api = ref.watch(apiClientProvider);
  try {
    final res = await api.get<dynamic>(
      '/finance/budgets',
      params: {'fiscalYear': year},
    );
    return _extractList(res.data, 'budgets')
        .map(BudgetItemModel.fromJson)
        .toList();
  } catch (_) {
    return const [];
  }
});
