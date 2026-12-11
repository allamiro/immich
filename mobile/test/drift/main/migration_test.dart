// dart format width=80
// ignore_for_file: unused_import
import 'package:drift/drift.dart';
import 'package:drift_dev/api/migrations_native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/data/db/main/database.dart';
import 'package:immich_mobile/domain/models/timeline.model.dart';
import 'package:immich_mobile/infrastructure/repositories/timeline.repository.dart';
import 'package:immich_mobile/utils/migration.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:sqlite3/sqlite3.dart';

import 'generated/schema.dart';
import 'generated/schema_v1.dart' as v1;
import 'generated/schema_v2.dart' as v2;

void main() {
  driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
  late SchemaVerifier verifier;

  setUpAll(() async {
    verifier = SchemaVerifier(GeneratedHelper());
    await initializeDateFormatting();
  });

  group('simple database migrations', () {
    // These simple tests verify all possible schema updates with a simple (no
    // data) migration. This is a quick way to ensure that written database
    // migrations properly alter the schema.
    const versions = GeneratedHelper.versions;
    for (final (i, fromVersion) in versions.indexed) {
      group('from $fromVersion', () {
        for (final toVersion in versions.skip(i + 1)) {
          test('to $toVersion', () async {
            final schema = await verifier.schemaAt(fromVersion);
            final db = Drift(schema.newConnection());
            await verifier.migrateAndValidate(db, toVersion);
            await db.close();
          });
        }
      });
    }
  });

  group('v35 group_date column on rows that break the strict types', () {
    void insertIgnoringColumnTypes(Database raw, String table, String insert) {
      final strictSql =
          raw.select('SELECT sql FROM sqlite_master WHERE name = ?', [
                table,
              ]).single['sql']
              as String;
      final untypedSql = strictSql
          .replaceAllMapped(
            RegExp(r'"(\w+)" (TEXT|INTEGER|REAL)'),
            (match) => '"${match[1]}" BLOB',
          )
          .replaceAll(', STRICT', '');
      void setSql(String sql) {
        raw.execute('PRAGMA writable_schema = ON');
        raw.execute('UPDATE sqlite_master SET sql = ? WHERE name = ?', [
          sql,
          table,
        ]);
        raw.execute('PRAGMA writable_schema = RESET');
      }

      setSql(untypedSql);
      raw.execute(insert);
      setSql(strictSql);
    }

    Future<List<Object?>> quickCheck(Drift db, String table) => db
        .customSelect('PRAGMA quick_check($table)')
        .map((row) => row.data.values.single)
        .get();

    test(
      'remote asset values are cast to their column types before the column is added',
      () async {
        final schema = await verifier.schemaAt(34);
        final raw = schema.rawDatabase;
        raw.execute(
          "INSERT INTO user_entity (id, name, email) VALUES ('user-1', 'User', 'user@example.com')",
        );
        raw.execute('''
          INSERT INTO remote_asset_entity (id, name, type, checksum, owner_id, visibility, created_at, updated_at, width)
          VALUES ('good', 'good.jpg', 1, 'c1', 'user-1', 0, '2026-07-24T10:00:00.000Z', '2026-07-24T10:00:00.000Z', 4000)
        ''');
        insertIgnoringColumnTypes(raw, 'remote_asset_entity', '''
          INSERT INTO remote_asset_entity (id, name, type, checksum, owner_id, visibility, created_at, updated_at, width, height, thumb_hash)
          VALUES ('damaged', 'damaged.jpg', 1, 'c2', 'user-1', 0, 1752000000, '2026-07-24T10:00:00.000Z', 2.5, '3000', x'414243')
        ''');
        expect(
          raw.select('PRAGMA quick_check(remote_asset_entity)').first.values,
          isNot(['ok']),
        );

        final db = Drift(schema.newConnection());
        await verifier.migrateAndValidate(db, 35);

        expect(await quickCheck(db, 'remote_asset_entity'), ['ok']);
        final rows = await db
            .customSelect(
              'SELECT id, created_at, width, height, thumb_hash, group_date FROM remote_asset_entity ORDER BY id',
            )
            .map((row) => row.data)
            .get();
        expect(rows, [
          {
            'id': 'damaged',
            'created_at': '1752000000',
            'width': 2,
            'height': 3000,
            'thumb_hash': 'ABC',
            'group_date': null,
          },
          {
            'id': 'good',
            'created_at': '2026-07-24T10:00:00.000Z',
            'width': 4000,
            'height': null,
            'thumb_hash': null,
            'group_date': null,
          },
        ]);
        await db.close();
      },
    );

    test(
      'local asset values are cast to their column types before the column is added',
      () async {
        final schema = await verifier.schemaAt(34);
        insertIgnoringColumnTypes(schema.rawDatabase, 'local_asset_entity', '''
          INSERT INTO local_asset_entity (id, name, type, created_at, updated_at, duration_ms)
          VALUES ('damaged', 'damaged.jpg', 1, '2026-07-24T10:00:00.000Z', 1752000000, '1500')
        ''');

        final db = Drift(schema.newConnection());
        await verifier.migrateAndValidate(db, 35);

        expect(await quickCheck(db, 'local_asset_entity'), ['ok']);
        final row = await db
            .customSelect(
              'SELECT updated_at, duration_ms FROM local_asset_entity',
            )
            .map((row) => row.data)
            .getSingle();
        expect(row, {'updated_at': '1752000000', 'duration_ms': 1500});
        await db.close();
      },
    );

    test(
      'local asset coordinates stored as text or blob are cast to REAL before the column is added',
      () async {
        final schema = await verifier.schemaAt(34);
        final raw = schema.rawDatabase;
        insertIgnoringColumnTypes(raw, 'local_asset_entity', '''
          INSERT INTO local_asset_entity (id, name, type, created_at, updated_at, latitude, longitude)
          VALUES ('damaged', 'damaged.jpg', 1, '2026-07-24T10:00:00.000Z', '2026-07-24T10:00:00.000Z', '51.5', x'2D302E3132')
        ''');
        expect(
          raw.select('PRAGMA quick_check(local_asset_entity)').first.values,
          isNot(['ok']),
        );

        final db = Drift(schema.newConnection());
        await verifier.migrateAndValidate(db, 35);

        expect(await quickCheck(db, 'local_asset_entity'), ['ok']);
        final row = await db
            .customSelect('SELECT latitude, longitude FROM local_asset_entity')
            .map((row) => row.data)
            .getSingle();
        expect(row, {'latitude': 51.5, 'longitude': -0.12});
        await db.close();
      },
    );
  });

  group('v35 group_date backfill', () {
    Future<List<Bucket>> loadBuckets(Drift db) => TimelineRepository(
      db,
    ).main(const ['user-1'], GroupAssetsBy.day).bucketSource().first;

    test(
      'a created_at clamped by the datetime heal is grouped by the healed date',
      () async {
        final schema = await verifier.schemaAt(33);
        schema.rawDatabase.execute('''
          INSERT INTO local_album_entity (id, name, backup_selection) VALUES ('album-1', 'Camera', 0);
          INSERT INTO local_asset_entity (id, name, type, created_at, updated_at) VALUES ('garbage', 'g.jpg', 1, '+057780-01-01T00:00:00.000Z', '+057780-01-01T00:00:00.000Z'), ('good', 'ok.jpg', 1, '2026-07-24T10:00:00.000Z', '2026-07-24T10:00:00.000Z');
          INSERT INTO local_album_asset_entity (asset_id, album_id) VALUES ('garbage', 'album-1'), ('good', 'album-1');
        ''');

        final db = Drift(schema.newConnection());
        await verifier.migrateAndValidate(db, 35);
        await backfillAssetGroupDates(db);

        final result = await loadBuckets(db);
        expect(result.map((b) => (b as TimeBucket).date.year), [9999, 2026]);
        await db.close();
      },
    );

    test(
      'a created_at heal before the backfill lands in the header day',
      () async {
        final schema = await verifier.schemaAt(33);
        schema.rawDatabase.execute('''
          INSERT INTO local_album_entity (id, name, backup_selection) VALUES ('album-1', 'Camera', 0);
          INSERT INTO local_asset_entity (id, name, type, created_at, updated_at) VALUES ('healed', 'h.jpg', 1, '2027-01-01T00:00:00.000Z', '2026-07-20T10:00:00.000Z');
          INSERT INTO local_album_asset_entity (asset_id, album_id) VALUES ('healed', 'album-1');
        ''');

        final db = Drift(schema.newConnection());
        await verifier.migrateAndValidate(db, 35);

        await db.customStatement(
          "UPDATE local_asset_entity SET created_at = updated_at WHERE julianday(created_at) > julianday(updated_at)",
        );
        await backfillAssetGroupDates(db);

        expect(
          (await loadBuckets(db)).single,
          TimeBucket(date: DateTime(2026, 7, 20), assetCount: 1),
        );
        await db.close();
      },
    );
  });
}
