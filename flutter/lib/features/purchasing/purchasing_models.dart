import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';

// ── Formatters & Status Colors ───────────────────────────────────────────────

final _kesFmt = NumberFormat.currency(symbol: 'KSh ', decimalDigits: 2);
final _kesIntFmt = NumberFormat.currency(symbol: 'KSh ', decimalDigits: 0);

String formatKes(double value, {bool decimals = true}) =>
    decimals ? _kesFmt.format(value) : _kesIntFmt.format(value);

String formatDateShort(String? iso) {
  if (iso == null || iso.isEmpty) return '—';
  final dt = DateTime.tryParse(iso);
  if (dt == null) return iso;
  return DateFormat('dd MMM yyyy').format(dt.toLocal());
}

Color poStatusColor(String status) {
  switch (status.toUpperCase()) {
    case 'DRAFT':
      return const Color(0xFF94A3B8);
    case 'SUBMITTED':
      return const Color(0xFF38BDF8);
    case 'ACKNOWLEDGED':
      return const Color(0xFFA78BFA);
    case 'APPROVED':
      return const Color(0xFF34D399);
    case 'PARTIALLY_RECEIVED':
      return const Color(0xFFFBBF24);
    case 'RECEIVED':
      return const Color(0xFF2DD4BF);
    case 'CLOSED':
      return const Color(0xFF64748B);
    case 'CANCELLED':
      return const Color(0xFFF87171);
    default:
      return const Color(0xFF94A3B8);
  }
}

Color reqStatusColor(String status) {
  switch (status.toUpperCase()) {
    case 'DRAFT':
      return const Color(0xFF94A3B8);
    case 'SUBMITTED':
      return const Color(0xFF38BDF8);
    case 'APPROVED':
      return const Color(0xFF34D399);
    case 'REJECTED':
      return const Color(0xFFF87171);
    case 'CONVERTED':
      return const Color(0xFFA78BFA);
    case 'CANCELLED':
      return const Color(0xFF64748B);
    default:
      return const Color(0xFF94A3B8);
  }
}

Color rfqStatusColor(String status) {
  switch (status.toUpperCase()) {
    case 'DRAFT':
      return const Color(0xFF94A3B8);
    case 'OPEN':
      return const Color(0xFF38BDF8);
    case 'CLOSED':
      return const Color(0xFFFBBF24);
    case 'AWARDED':
      return const Color(0xFF34D399);
    case 'CANCELLED':
      return const Color(0xFF64748B);
    default:
      return const Color(0xFF94A3B8);
  }
}

Color urgencyColor(String urgency) {
  switch (urgency.toUpperCase()) {
    case 'STOCKOUT':
      return const Color(0xFFEF4444);
    case 'CRITICAL':
      return const Color(0xFFF97316);
    case 'REORDER':
      return const Color(0xFFF59E0B);
    case 'OK':
      return const Color(0xFF10B981);
    case 'OVERSTOCK':
      return const Color(0xFF0EA5E9);
    default:
      return const Color(0xFF64748B);
  }
}

String urgencyLabel(String urgency) {
  switch (urgency.toUpperCase()) {
    case 'STOCKOUT':
      return 'Out of stock';
    case 'CRITICAL':
      return 'Critical';
    case 'REORDER':
      return 'Reorder';
    case 'OK':
      return 'OK';
    case 'OVERSTOCK':
      return 'Overstock';
    case 'NO_DEMAND':
      return 'No recent sales';
    default:
      return urgency;
  }
}

Widget statusPill(String status, Color color) {
  return Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
    decoration: BoxDecoration(
      color: color.withValues(alpha: 0.16),
      borderRadius: BorderRadius.circular(999),
      border: Border.all(color: color.withValues(alpha: 0.4)),
    ),
    child: Text(
      status.replaceAll('_', ' '),
      style: TextStyle(
        color: color,
        fontSize: 11,
        fontWeight: FontWeight.w700,
      ),
    ),
  );
}

// ── Shared Helper ────────────────────────────────────────────────────────────

double _toDouble(dynamic v) {
  if (v is num) return v.toDouble();
  if (v is String) return double.tryParse(v) ?? 0.0;
  return 0.0;
}

int _toInt(dynamic v) {
  if (v is num) return v.toInt();
  if (v is String) return int.tryParse(v) ?? 0;
  return 0;
}

double? _toDoubleOrNull(dynamic v) {
  if (v == null) return null;
  if (v is num) return v.toDouble();
  if (v is String) return double.tryParse(v);
  return null;
}

List<Map<String, dynamic>> _extractList(dynamic data, [List<String> keys = const []]) {
  if (data is List) {
    return data.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }
  if (data is Map) {
    for (final k in keys) {
      final v = data[k];
      if (v is List) {
        return v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
      }
    }
  }
  return const [];
}

// ── Models ───────────────────────────────────────────────────────────────────

class BranchOption {
  final String id;
  final String name;
  const BranchOption({required this.id, required this.name});

  factory BranchOption.fromJson(Map<String, dynamic> j) => BranchOption(
        id: j['id']?.toString() ?? '',
        name: j['name']?.toString() ?? '',
      );
}

class WarehouseOption {
  final String id;
  final String name;
  final String? code;
  const WarehouseOption({required this.id, required this.name, this.code});

  factory WarehouseOption.fromJson(Map<String, dynamic> j) => WarehouseOption(
        id: j['id']?.toString() ?? '',
        name: j['name']?.toString() ?? '',
        code: j['code']?.toString(),
      );
}

class Vendor {
  final String id;
  final String code;
  final String name;
  final String? email;
  final String? phone;
  final bool isActive;
  final String? paymentTerms;
  final int leadTimeDays;

  const Vendor({
    required this.id,
    required this.code,
    required this.name,
    this.email,
    this.phone,
    this.isActive = true,
    this.paymentTerms,
    this.leadTimeDays = 0,
  });

  factory Vendor.fromJson(Map<String, dynamic> j) => Vendor(
        id: j['id']?.toString() ?? '',
        code: j['code']?.toString() ?? '',
        name: j['name']?.toString() ?? '',
        email: j['email']?.toString(),
        phone: j['phone']?.toString(),
        isActive: j['isActive'] as bool? ?? true,
        paymentTerms: j['paymentTerms']?.toString(),
        leadTimeDays: _toInt(j['leadTimeDays']),
      );
}

class PurchaseOrderItem {
  final String id;
  final String? productId;
  final String description;
  final String lineType;
  final double quantity;
  final double receivedQuantity;
  final double unitPrice;

  const PurchaseOrderItem({
    required this.id,
    this.productId,
    required this.description,
    this.lineType = 'STOCKED',
    required this.quantity,
    this.receivedQuantity = 0,
    required this.unitPrice,
  });

  double get lineTotal => quantity * unitPrice;
  double get remainingQty => (quantity - receivedQuantity).clamp(0, quantity);

  factory PurchaseOrderItem.fromJson(Map<String, dynamic> j) =>
      PurchaseOrderItem(
        id: j['id']?.toString() ?? '',
        productId: j['productId']?.toString(),
        description: j['description']?.toString() ??
            (j['product'] is Map ? j['product']['name']?.toString() : null) ??
            'Item',
        lineType: j['lineType']?.toString() ?? 'STOCKED',
        quantity: _toDouble(j['quantity']),
        receivedQuantity: _toDouble(j['receivedQuantity']),
        unitPrice: _toDouble(j['unitPrice']),
      );
}

class PurchaseOrder {
  final String id;
  final String poNumber;
  final String branchId;
  final String vendorId;
  final String vendorName;
  final String? destinationWarehouseId;
  final String? destinationWarehouseName;
  final double total;
  final String status;
  final String? notes;
  final String createdAt;
  final List<PurchaseOrderItem> items;

  const PurchaseOrder({
    required this.id,
    required this.poNumber,
    this.branchId = '',
    required this.vendorId,
    required this.vendorName,
    this.destinationWarehouseId,
    this.destinationWarehouseName,
    required this.total,
    required this.status,
    this.notes,
    required this.createdAt,
    this.items = const [],
  });

  factory PurchaseOrder.fromJson(Map<String, dynamic> j) {
    final v = j['vendor'];
    final wh = j['destinationWarehouse'] ?? j['warehouse'];
    return PurchaseOrder(
      id: j['id']?.toString() ?? '',
      poNumber: j['poNumber']?.toString() ?? '',
      branchId: j['branchId']?.toString() ??
          (j['branch'] is Map ? j['branch']['id']?.toString() : null) ?? '',
      vendorId: v is Map ? (v['id']?.toString() ?? '') : (j['vendorId']?.toString() ?? ''),
      vendorName: v is Map ? (v['name']?.toString() ?? 'Vendor') : 'Vendor',
      destinationWarehouseId: wh is Map ? wh['id']?.toString() : j['destinationWarehouseId']?.toString(),
      destinationWarehouseName: wh is Map ? wh['name']?.toString() : null,
      total: _toDouble(j['total']),
      status: j['status']?.toString() ?? 'DRAFT',
      notes: j['notes']?.toString(),
      createdAt: j['createdAt']?.toString() ?? '',
      items: _extractList(j['items']).map(PurchaseOrderItem.fromJson).toList(),
    );
  }
}

class PendingApprovalRequest {
  final String id;
  final String? purchaseOrderId;
  final String poNumber;
  final String vendorName;
  final double amount;
  final String approvalLevel;
  final String status;
  final String? requestedByName;
  final String? notes;
  final String createdAt;

  const PendingApprovalRequest({
    required this.id,
    this.purchaseOrderId,
    required this.poNumber,
    required this.vendorName,
    required this.amount,
    required this.approvalLevel,
    required this.status,
    this.requestedByName,
    this.notes,
    required this.createdAt,
  });

  factory PendingApprovalRequest.fromJson(Map<String, dynamic> j) {
    final po = j['purchaseOrder'];
    final vendor = po is Map ? po['vendor'] : null;
    final reqBy = j['requestedBy'] ?? (po is Map ? po['createdBy'] : null);
    return PendingApprovalRequest(
      id: j['id']?.toString() ?? '',
      purchaseOrderId: j['purchaseOrderId']?.toString() ?? (po is Map ? po['id']?.toString() : null),
      poNumber: (po is Map ? po['poNumber']?.toString() : null) ?? j['poNumber']?.toString() ?? 'PO',
      vendorName: (vendor is Map ? vendor['name']?.toString() : null) ?? j['vendorName']?.toString() ?? '—',
      amount: _toDouble(j['amount'] ?? (po is Map ? po['total'] : 0)),
      approvalLevel: j['approvalLevel']?.toString() ?? j['tier']?.toString() ?? 'STANDARD',
      status: j['status']?.toString() ?? 'PENDING',
      requestedByName: reqBy is Map ? (reqBy['name']?.toString() ?? reqBy['email']?.toString()) : null,
      notes: j['notes']?.toString(),
      createdAt: j['createdAt']?.toString() ?? '',
    );
  }
}

class RequisitionItem {
  final String? id;
  final String? productId;
  final String description;
  final double quantity;
  final double estimatedUnitCost;

  const RequisitionItem({
    this.id,
    this.productId,
    required this.description,
    required this.quantity,
    required this.estimatedUnitCost,
  });

  double get estimatedSubtotal => quantity * estimatedUnitCost;

  factory RequisitionItem.fromJson(Map<String, dynamic> j) => RequisitionItem(
        id: j['id']?.toString(),
        productId: j['productId']?.toString(),
        description: j['description']?.toString() ?? '',
        quantity: _toDouble(j['quantity']),
        estimatedUnitCost: _toDouble(j['estimatedUnitCost']),
      );
}

class PurchaseRequisition {
  final String id;
  final String requisitionNumber;
  final String status;
  final String branchId;
  final String? departmentName;
  final String? projectCode;
  final double estimatedTotal;
  final String? notes;
  final String? rejectedReason;
  final String? requestedByName;
  final String createdAt;
  final List<RequisitionItem> items;

  const PurchaseRequisition({
    required this.id,
    required this.requisitionNumber,
    required this.status,
    required this.branchId,
    this.departmentName,
    this.projectCode,
    required this.estimatedTotal,
    this.notes,
    this.rejectedReason,
    this.requestedByName,
    required this.createdAt,
    this.items = const [],
  });

  factory PurchaseRequisition.fromJson(Map<String, dynamic> j) {
    final dept = j['department'];
    final reqBy = j['requestedBy'];
    return PurchaseRequisition(
      id: j['id']?.toString() ?? '',
      requisitionNumber: j['requisitionNumber']?.toString() ?? '',
      status: j['status']?.toString() ?? 'DRAFT',
      branchId: j['branchId']?.toString() ?? '',
      departmentName: dept is Map ? dept['name']?.toString() : null,
      projectCode: j['projectCode']?.toString(),
      estimatedTotal: _toDouble(j['estimatedTotal']),
      notes: j['notes']?.toString(),
      rejectedReason: j['rejectedReason']?.toString(),
      requestedByName: reqBy is Map ? (reqBy['name']?.toString() ?? reqBy['email']?.toString()) : null,
      createdAt: j['createdAt']?.toString() ?? '',
      items: _extractList(j['items']).map(RequisitionItem.fromJson).toList(),
    );
  }
}

class RfqRow {
  final String id;
  final String rfqNumber;
  final String title;
  final String status;
  final String closingDate;
  final int itemCount;
  final int invited;
  final int submitted;
  final String createdAt;

  const RfqRow({
    required this.id,
    required this.rfqNumber,
    required this.title,
    required this.status,
    required this.closingDate,
    this.itemCount = 0,
    this.invited = 0,
    this.submitted = 0,
    required this.createdAt,
  });

  factory RfqRow.fromJson(Map<String, dynamic> j) => RfqRow(
        id: j['id']?.toString() ?? '',
        rfqNumber: j['rfqNumber']?.toString() ?? '',
        title: j['title']?.toString() ?? '',
        status: j['status']?.toString() ?? 'DRAFT',
        closingDate: j['closingDate']?.toString() ?? '',
        itemCount: _toInt(j['itemCount']),
        invited: _toInt(j['invited']),
        submitted: _toInt(j['submitted']),
        createdAt: j['createdAt']?.toString() ?? '',
      );
}

class RfqItem {
  final String id;
  final String? productId;
  final String description;
  final double quantity;

  const RfqItem({
    required this.id,
    this.productId,
    required this.description,
    required this.quantity,
  });

  factory RfqItem.fromJson(Map<String, dynamic> j) => RfqItem(
        id: j['id']?.toString() ?? '',
        productId: j['productId']?.toString(),
        description: j['description']?.toString() ?? '',
        quantity: _toDouble(j['quantity']),
      );
}

class RfqQuote {
  final String id;
  final String vendorId;
  final String vendorName;
  final String vendorCode;
  final String status;
  final int? leadTimeDays;
  final String? paymentTerms;
  final String? validUntil;
  final bool expired;
  final String? notes;
  final double? total;
  final Map<String, double> prices;

  const RfqQuote({
    required this.id,
    required this.vendorId,
    required this.vendorName,
    required this.vendorCode,
    required this.status,
    this.leadTimeDays,
    this.paymentTerms,
    this.validUntil,
    this.expired = false,
    this.notes,
    this.total,
    this.prices = const {},
  });

  factory RfqQuote.fromJson(Map<String, dynamic> j) {
    final v = j['vendor'];
    final rawPrices = j['prices'];
    final parsedPrices = <String, double>{};
    if (rawPrices is Map) {
      rawPrices.forEach((k, val) {
        parsedPrices[k.toString()] = _toDouble(val);
      });
    }
    return RfqQuote(
      id: j['id']?.toString() ?? '',
      vendorId: j['vendorId']?.toString() ?? '',
      vendorName: v is Map ? (v['name']?.toString() ?? 'Vendor') : 'Vendor',
      vendorCode: v is Map ? (v['code']?.toString() ?? '') : '',
      status: j['status']?.toString() ?? 'INVITED',
      leadTimeDays: j['leadTimeDays'] == null ? null : _toInt(j['leadTimeDays']),
      paymentTerms: j['paymentTerms']?.toString(),
      validUntil: j['validUntil']?.toString(),
      expired: j['expired'] as bool? ?? false,
      notes: j['notes']?.toString(),
      total: _toDoubleOrNull(j['total']),
      prices: parsedPrices,
    );
  }
}

class RfqRankingEntry {
  final String quoteId;
  final double score;
  const RfqRankingEntry({required this.quoteId, required this.score});

  factory RfqRankingEntry.fromJson(Map<String, dynamic> j) => RfqRankingEntry(
        quoteId: j['quoteId']?.toString() ?? '',
        score: _toDouble(j['score']),
      );
}

class RfqDetail {
  final String id;
  final String rfqNumber;
  final String title;
  final String status;
  final String closingDate;
  final String? notes;
  final String? awardReason;
  final String? poNumber;
  final List<RfqItem> items;
  final List<RfqQuote> quotes;
  final String? recommendedQuoteId;
  final String? lowestPriceQuoteId;
  final List<RfqRankingEntry> ranking;

  const RfqDetail({
    required this.id,
    required this.rfqNumber,
    required this.title,
    required this.status,
    required this.closingDate,
    this.notes,
    this.awardReason,
    this.poNumber,
    this.items = const [],
    this.quotes = const [],
    this.recommendedQuoteId,
    this.lowestPriceQuoteId,
    this.ranking = const [],
  });

  factory RfqDetail.fromJson(Map<String, dynamic> j) {
    final comp = j['comparison'];
    final po = j['po'];
    return RfqDetail(
      id: j['id']?.toString() ?? '',
      rfqNumber: j['rfqNumber']?.toString() ?? '',
      title: j['title']?.toString() ?? '',
      status: j['status']?.toString() ?? 'DRAFT',
      closingDate: j['closingDate']?.toString() ?? '',
      notes: j['notes']?.toString(),
      awardReason: j['awardReason']?.toString(),
      poNumber: po is Map ? po['poNumber']?.toString() : null,
      items: _extractList(j['items']).map(RfqItem.fromJson).toList(),
      quotes: _extractList(j['quotes']).map(RfqQuote.fromJson).toList(),
      recommendedQuoteId: comp is Map ? comp['recommendedQuoteId']?.toString() : null,
      lowestPriceQuoteId: comp is Map ? comp['lowestPriceQuoteId']?.toString() : null,
      ranking: comp is Map
          ? _extractList(comp['ranking']).map(RfqRankingEntry.fromJson).toList()
          : const [],
    );
  }
}

class RfqOptions {
  final List<Vendor> vendors;
  final List<WarehouseOption> warehouses;
  const RfqOptions({this.vendors = const [], this.warehouses = const []});

  factory RfqOptions.fromJson(Map<String, dynamic> j) => RfqOptions(
        vendors: _extractList(j['vendors']).map(Vendor.fromJson).toList(),
        warehouses: _extractList(j['warehouses']).map(WarehouseOption.fromJson).toList(),
      );
}

class VendorScore {
  final String vendorId;
  final double? onTimePct;
  final double? fillRatePct;
  final int poCount;
  final double? systemScore;
  final double? manualOverall;
  final double? combined;

  const VendorScore({
    required this.vendorId,
    this.onTimePct,
    this.fillRatePct,
    this.poCount = 0,
    this.systemScore,
    this.manualOverall,
    this.combined,
  });

  factory VendorScore.fromJson(Map<String, dynamic> j) {
    final manual = j['manual'];
    return VendorScore(
      vendorId: j['vendorId']?.toString() ?? '',
      onTimePct: _toDoubleOrNull(j['onTimePct']),
      fillRatePct: _toDoubleOrNull(j['fillRatePct']),
      poCount: _toInt(j['poCount']),
      systemScore: _toDoubleOrNull(j['systemScore']),
      manualOverall: manual is Map ? _toDoubleOrNull(manual['overall']) : null,
      combined: _toDoubleOrNull(j['combined']),
    );
  }
}

class SupplierScorecardRow {
  final String id;
  final String code;
  final String name;
  final VendorScore score;

  const SupplierScorecardRow({
    required this.id,
    required this.code,
    required this.name,
    required this.score,
  });

  factory SupplierScorecardRow.fromJson(Map<String, dynamic> j) =>
      SupplierScorecardRow(
        id: j['id']?.toString() ?? '',
        code: j['code']?.toString() ?? '',
        name: j['name']?.toString() ?? '',
        score: j['score'] is Map
            ? VendorScore.fromJson(Map<String, dynamic>.from(j['score'] as Map))
            : VendorScore(vendorId: j['id']?.toString() ?? ''),
      );
}

class SupplierEvaluation {
  final String id;
  final String period;
  final double delivery;
  final double quality;
  final double price;
  final double service;
  final double overall;
  final String? comments;
  final String evaluator;

  const SupplierEvaluation({
    required this.id,
    required this.period,
    required this.delivery,
    required this.quality,
    required this.price,
    required this.service,
    required this.overall,
    this.comments,
    required this.evaluator,
  });

  factory SupplierEvaluation.fromJson(Map<String, dynamic> j) =>
      SupplierEvaluation(
        id: j['id']?.toString() ?? '',
        period: j['period']?.toString() ?? '',
        delivery: _toDouble(j['delivery']),
        quality: _toDouble(j['quality']),
        price: _toDouble(j['price']),
        service: _toDouble(j['service']),
        overall: _toDouble(j['overall']),
        comments: j['comments']?.toString(),
        evaluator: j['evaluator']?.toString() ?? 'Staff',
      );
}

class SupplierScorecardDetail {
  final String vendorId;
  final String code;
  final String name;
  final String? paymentTerms;
  final int leadTimeDays;
  final VendorScore score;
  final int quotesSubmitted;
  final List<SupplierEvaluation> evaluations;

  const SupplierScorecardDetail({
    required this.vendorId,
    required this.code,
    required this.name,
    this.paymentTerms,
    this.leadTimeDays = 0,
    required this.score,
    this.quotesSubmitted = 0,
    this.evaluations = const [],
  });

  factory SupplierScorecardDetail.fromJson(Map<String, dynamic> j) {
    final v = j['vendor'] is Map
        ? Map<String, dynamic>.from(j['vendor'] as Map)
        : <String, dynamic>{};
    return SupplierScorecardDetail(
      vendorId: v['id']?.toString() ?? '',
      code: v['code']?.toString() ?? '',
      name: v['name']?.toString() ?? '',
      paymentTerms: v['paymentTerms']?.toString(),
      leadTimeDays: _toInt(v['leadTimeDays']),
      score: j['score'] is Map
          ? VendorScore.fromJson(Map<String, dynamic>.from(j['score'] as Map))
          : VendorScore(vendorId: v['id']?.toString() ?? ''),
      quotesSubmitted: _toInt(j['quotesSubmitted']),
      evaluations: _extractList(j['evaluations']).map(SupplierEvaluation.fromJson).toList(),
    );
  }
}

class ForecastRow {
  final String productId;
  final String sku;
  final String name;
  final String? category;
  final double costPrice;
  final double onHand;
  final double onOrder;
  final double sold28;
  final double dailyDemand;
  final double forecastNext30;
  final double reorderPoint;
  final double? daysOfCover;
  final int suggestedQty;
  final double suggestedCost;
  final String trend;
  final String urgency;

  const ForecastRow({
    required this.productId,
    required this.sku,
    required this.name,
    this.category,
    required this.costPrice,
    required this.onHand,
    required this.onOrder,
    required this.sold28,
    required this.dailyDemand,
    required this.forecastNext30,
    required this.reorderPoint,
    this.daysOfCover,
    required this.suggestedQty,
    required this.suggestedCost,
    required this.trend,
    required this.urgency,
  });

  factory ForecastRow.fromJson(Map<String, dynamic> j) => ForecastRow(
        productId: j['productId']?.toString() ?? '',
        sku: j['sku']?.toString() ?? '',
        name: j['name']?.toString() ?? '',
        category: j['category']?.toString(),
        costPrice: _toDouble(j['costPrice']),
        onHand: _toDouble(j['onHand']),
        onOrder: _toDouble(j['onOrder']),
        sold28: _toDouble(j['sold28']),
        dailyDemand: _toDouble(j['dailyDemand']),
        forecastNext30: _toDouble(j['forecastNext30']),
        reorderPoint: _toDouble(j['reorderPoint']),
        daysOfCover: _toDoubleOrNull(j['daysOfCover']),
        suggestedQty: _toInt(j['suggestedQty']),
        suggestedCost: _toDouble(j['suggestedCost']),
        trend: j['trend']?.toString() ?? 'FLAT',
        urgency: j['urgency']?.toString() ?? 'NO_DEMAND',
      );
}

class ForecastResult {
  final int coverDays;
  final List<ForecastRow> rows;
  final Map<String, int> summary;

  const ForecastResult({
    this.coverDays = 30,
    this.rows = const [],
    this.summary = const {},
  });

  factory ForecastResult.fromJson(Map<String, dynamic> j) {
    final s = <String, int>{};
    if (j['summary'] is Map) {
      (j['summary'] as Map).forEach((k, v) => s[k.toString()] = _toInt(v));
    }
    return ForecastResult(
      coverDays: _toInt(j['coverDays'] ?? 30),
      rows: _extractList(j['rows']).map(ForecastRow.fromJson).toList(),
      summary: s,
    );
  }
}

// ── Providers ────────────────────────────────────────────────────────────────

final purchaseOrdersProvider =
    FutureProvider.autoDispose<List<PurchaseOrder>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/purchasing/orders');
  return _extractList(res.data, ['orders']).map(PurchaseOrder.fromJson).toList();
});

final purchaseWarehousesProvider = FutureProvider.autoDispose
    .family<List<WarehouseOption>, String>((ref, branchId) async {
  if (branchId.isEmpty) return const [];
  final res = await ref.watch(apiClientProvider).get<dynamic>(
    '/warehouses',
    params: {'branchId': branchId, 'limit': 1000},
  );
  return _extractList(res.data, ['warehouses'])
      .where((row) => row['branchId']?.toString() == branchId && row['isActive'] != false)
      .map(WarehouseOption.fromJson)
      .where((warehouse) => warehouse.id.isNotEmpty)
      .toList();
});

final vendorsProvider = FutureProvider.autoDispose<List<Vendor>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/purchasing/vendors');
  return _extractList(res.data, ['vendors']).map(Vendor.fromJson).toList();
});

final pendingApprovalsProvider =
    FutureProvider.autoDispose<List<PendingApprovalRequest>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/purchasing/approvals/pending');
  return _extractList(res.data, ['approvals', 'requests', 'items'])
      .map(PendingApprovalRequest.fromJson)
      .toList();
});

final requisitionsProvider =
    FutureProvider.autoDispose<List<PurchaseRequisition>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/purchasing/requisitions');
  return _extractList(res.data, ['requisitions'])
      .map(PurchaseRequisition.fromJson)
      .toList();
});

final rfqsProvider = FutureProvider.autoDispose<List<RfqRow>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/rfqs');
  return _extractList(res.data, ['rfqs']).map(RfqRow.fromJson).toList();
});

final rfqOptionsProvider = FutureProvider.autoDispose<RfqOptions>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/rfqs/options');
  if (res.data is Map) {
    return RfqOptions.fromJson(Map<String, dynamic>.from(res.data as Map));
  }
  return const RfqOptions();
});

final supplierScorecardsProvider = FutureProvider.autoDispose
    .family<List<SupplierScorecardRow>, String>((ref, search) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>(
    '/supplier-performance',
    params: search.trim().isEmpty ? null : {'search': search.trim()},
  );
  return _extractList(res.data, ['scorecards', 'suppliers'])
      .map(SupplierScorecardRow.fromJson)
      .toList();
});

final forecastProvider =
    FutureProvider.autoDispose.family<ForecastResult, int>((ref, coverDays) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>(
    '/forecast',
    params: {'coverDays': coverDays},
  );
  if (res.data is Map) {
    return ForecastResult.fromJson(Map<String, dynamic>.from(res.data as Map));
  }
  return ForecastResult(coverDays: coverDays);
});

final purchasingBranchesProvider =
    FutureProvider.autoDispose<List<BranchOption>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/branches');
  return _extractList(res.data, ['branches']).map(BranchOption.fromJson).toList();
});
