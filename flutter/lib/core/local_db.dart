import 'dart:io';
import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

part 'local_db.g.dart';

// ── Tables ────────────────────────────────────────────────────────────────────
//
// All server-owned entities use the server's UUID (as text) as the primary
// key. Never derive an int key from the UUID: the cached row must be able to
// reproduce the exact ID the backend expects.

/// Cached products for offline lookup.
class CachedProducts extends Table {
  TextColumn get id => text()(); // server UUID
  TextColumn get name => text()();
  TextColumn get sku => text()();
  RealColumn get price => real()();
  IntColumn get stockQty => integer().withDefault(const Constant(0))();
  TextColumn get category => text().nullable()();
  TextColumn get imageUrl => text().nullable()();
  TextColumn get barcode => text().nullable()();
  DateTimeColumn get updatedAt => dateTime()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Offline sale queue: records that have not yet been pushed to the server.
class PendingSales extends Table {
  IntColumn get localId => integer().autoIncrement()();

  /// JSON-encoded sale payload. Includes an `idempotency_key` so a retry of a
  /// sale the server already committed is recognised and not duplicated.
  TextColumn get payload => text()();
  DateTimeColumn get createdAt => dateTime()();
  IntColumn get attempts => integer().withDefault(const Constant(0))();
  TextColumn get lastError => text().nullable()();

  /// True once the server permanently rejected the sale (4xx) or it exhausted
  /// its retries. Failed sales are kept for review, not retried automatically.
  BoolColumn get failed => boolean().withDefault(const Constant(false))();
}

/// Cached quotations.
class CachedQuotations extends Table {
  TextColumn get id => text()(); // server UUID
  TextColumn get status => text()(); // active | pending | expired
  TextColumn get payload => text()(); // Full JSON blob
  DateTimeColumn get updatedAt => dateTime()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Cached invoices.
class CachedInvoices extends Table {
  TextColumn get id => text()(); // server UUID
  TextColumn get payload => text()();
  DateTimeColumn get updatedAt => dateTime()();

  @override
  Set<Column> get primaryKey => {id};
}

// ── Database ──────────────────────────────────────────────────────────────────

@DriftDatabase(tables: [CachedProducts, PendingSales, CachedQuotations, CachedInvoices])
class LocalDb extends _$LocalDb {
  LocalDb() : super(_openConnection());

  @override
  int get schemaVersion => 2;

  @override
  MigrationStrategy get migration => MigrationStrategy(
        onCreate: (m) => m.createAll(),
        onUpgrade: (m, from, to) async {
          if (from < 2) {
            // v1 keyed cache rows by an int hash of the UUID, so the original
            // IDs are unrecoverable. These tables are pure caches and refill
            // from the server, so drop and recreate them with text UUID keys.
            await m.deleteTable('cached_products');
            await m.deleteTable('cached_quotations');
            await m.deleteTable('cached_invoices');
            await m.createTable(cachedProducts);
            await m.createTable(cachedQuotations);
            await m.createTable(cachedInvoices);
            // pending_sales is NOT dropped: it may hold unsynced sales.
            await m.addColumn(pendingSales, pendingSales.failed);
          }
        },
      );

  // ── Products ────────────────────────────────────────────────────────────────

  Future<List<CachedProduct>> getAllProducts() =>
      (select(cachedProducts)..orderBy([(t) => OrderingTerm.asc(t.name)])).get();

  Future<void> upsertProduct(CachedProductsCompanion product) =>
      into(cachedProducts).insertOnConflictUpdate(product);

  Future<void> upsertProducts(List<CachedProductsCompanion> products) =>
      batch((b) => b.insertAllOnConflictUpdate(cachedProducts, products));

  /// Replaces the whole product cache with [products] in one transaction, so
  /// products deleted or deactivated on the server don't linger offline.
  Future<void> replaceProducts(List<CachedProductsCompanion> products) =>
      transaction(() async {
        await delete(cachedProducts).go();
        await batch((b) => b.insertAll(cachedProducts, products));
      });

  // ── Pending sales ───────────────────────────────────────────────────────────

  Future<int> enqueueSale(String jsonPayload) => into(pendingSales).insert(
        PendingSalesCompanion.insert(
          payload: jsonPayload,
          createdAt: DateTime.now(),
        ),
      );

  /// Sales still waiting to sync, oldest first.
  Future<List<PendingSale>> getPendingSales() => (select(pendingSales)
        ..where((t) => t.failed.equals(false))
        ..orderBy([(t) => OrderingTerm.asc(t.createdAt)]))
      .get();

  /// Sales that were permanently rejected or ran out of retries.
  Future<List<PendingSale>> getFailedSales() => (select(pendingSales)
        ..where((t) => t.failed.equals(true))
        ..orderBy([(t) => OrderingTerm.asc(t.createdAt)]))
      .get();

  Future<int> countPendingSales() async {
    final count = pendingSales.localId.count();
    final row = await (selectOnly(pendingSales)
          ..addColumns([count])
          ..where(pendingSales.failed.equals(false)))
        .getSingle();
    return row.read(count) ?? 0;
  }

  Future<void> deletePendingSale(int localId) =>
      (delete(pendingSales)..where((t) => t.localId.equals(localId))).go();

  /// Records a retryable failure (e.g. a 5xx): bumps the attempt counter.
  Future<void> recordAttemptFailure(
          int localId, int newAttempts, String error) =>
      (update(pendingSales)..where((t) => t.localId.equals(localId))).write(
        PendingSalesCompanion(
          attempts: Value(newAttempts),
          lastError: Value(error),
        ),
      );

  /// Marks a sale as permanently failed so the sync loop stops retrying it.
  Future<void> markSaleFailed(int localId, int attempts, String error) =>
      (update(pendingSales)..where((t) => t.localId.equals(localId))).write(
        PendingSalesCompanion(
          attempts: Value(attempts),
          lastError: Value(error),
          failed: const Value(true),
        ),
      );

  /// Puts a failed sale back in the queue (e.g. after a manual fix/retry).
  Future<void> requeueFailedSale(int localId) =>
      (update(pendingSales)..where((t) => t.localId.equals(localId))).write(
        const PendingSalesCompanion(
          attempts: Value(0),
          failed: Value(false),
        ),
      );

  // ── Quotations ──────────────────────────────────────────────────────────────

  Future<List<CachedQuotation>> getQuotationsByStatus(String status) =>
      (select(cachedQuotations)..where((t) => t.status.equals(status))).get();

  Future<void> upsertQuotation(CachedQuotationsCompanion q) =>
      into(cachedQuotations).insertOnConflictUpdate(q);

  // ── Invoices ────────────────────────────────────────────────────────────────

  Future<CachedInvoice?> getInvoice(String id) =>
      (select(cachedInvoices)..where((t) => t.id.equals(id))).getSingleOrNull();

  Future<void> upsertInvoice(CachedInvoicesCompanion inv) =>
      into(cachedInvoices).insertOnConflictUpdate(inv);
}

LazyDatabase _openConnection() {
  return LazyDatabase(() async {
    final dir = await getApplicationDocumentsDirectory();
    final file = File(p.join(dir.path, 'pos_app.db'));
    return NativeDatabase.createInBackground(file);
  });
}

// ── Provider ──────────────────────────────────────────────────────────────────

final localDbProvider = Provider<LocalDb>((ref) {
  final db = LocalDb();
  ref.onDispose(db.close);
  return db;
});
