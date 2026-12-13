# Versioned schema and isolated restore gate

## Status and supported engine

These migrations target MySQL 8.0+ with the installed `mysql2` driver. SQL is schema-local: the runner selects the explicit target connection, never runs `CREATE DATABASE` or `USE`, and never reads `.env`. Do not import the historical [schema.sql](file:///C:/Users/VirusBetaTester/Downloads/InboxSystemManagement/database/schema.sql) into a named staging database; its hardcoded database statements are not the migration entry point.

Local MySQL execution and restore are **not verified** until the operator supplies and confirms isolated infrastructure and the MySQL CLI tools. Passing unit tests is not evidence that a database upgrade or restore succeeded. The isolated CI job is a gate to obtain that evidence; this document does not claim CI has run.

## Identity and target boundary

- A migration identity needs schema DDL and DML only on the explicitly approved target. Provision the schema separately with `utf8mb4`/`utf8mb4_unicode_ci`; the runner does not provision or delete databases/users.
- Runtime identity should have only required SELECT/INSERT/UPDATE/DELETE grants on application tables and SELECT on both migration ledger tables. No CREATE, ALTER, DROP, GRANT, FILE or administrative permissions. Integration grants DML broadly on its synthetic schema to prove the DDL boundary, not as a production grant template.
- The CLI requires `MIGRATION_DB_HOST`, `MIGRATION_DB_PORT`, `MIGRATION_DB_USER` and `MIGRATION_DB_PASSWORD` to be explicitly present. Passwords must be supplied by the approved secret mechanism or an interactive secure prompt, never command arguments, committed values or shell history. Empty passwords are accepted only when explicitly supplied; they are not a production recommendation.
- No default host, account, password or database is inferred. The target is an explicit `--database` argument and must match `SELECT DATABASE()`.

From the repository root, after an operator has provisioned and approved a new disposable target and set the environment:

```powershell
npm --prefix backend run db:plan -- --database inbox_it_APPROVED_ID_fresh
npm --prefix backend run db:migrate -- --database inbox_it_APPROVED_ID_fresh
```

`--dry-run` is an alias for plan. It validates files/history/schema and takes a bounded advisory lock but creates no ledger or application objects. Default lock wait is 10 seconds; `--lock-timeout` accepts integer 0-60. Apply uses the same dedicated connection for GET_LOCK, every SQL step and RELEASE_LOCK. Losing that connection must stop the runner; never start a second runner to force through a held lock.

## Baseline, legacy adoption and conflicts

- `001_baseline.sql` is the schema-local snapshot of the historical schema at commit `59ffa4a`, without database selection, seed rows or `IF NOT EXISTS` table masking.
- `002_runtime_foundations.sql` adds previously runtime-only Notes, Support, profile saves and missing runtime indexes/uniqueness. Additive peer security columns are included before this unpublished migration is frozen.
- The committed [contract.json](file:///C:/Users/VirusBetaTester/Downloads/InboxSystemManagement/database/migrations/contract.json) pins ordered version, filename and SHA-256 for every SQL file. Never change a shared/applied migration or recompute checksums to hide drift; add the next migration and review its compatibility.
- Existing unversioned tables cause refusal. Table existence is **not** proof of a baseline.

An exact legacy adoption requires a separate disposable **canonical reference** on the same MySQL server/version/settings: provision it, run all migrations fresh, and keep its ledger. The runner validates the reference's complete version/checksum contract and current fingerprint. The legacy target must exactly match the reference ledger's **version 1** fingerprint; only then can version 1 be recorded and later migrations applied.

```powershell
npm --prefix backend run db:plan -- --database inbox_it_APPROVED_ID_legacy --adopt-reference inbox_it_APPROVED_ID_reference
npm --prefix backend run db:migrate -- --database inbox_it_APPROVED_ID_legacy --adopt-reference inbox_it_APPROVED_ID_reference
```

Adoption cannot use the target as its own reference or accept an arbitrary operator hash. It does not claim to upgrade every historical runtime-created database. Known historical conflicts requiring a separately reviewed compatibility migration include:

| Historical initializer | Canonical baseline | Action on mismatch |
|---|---|---|
| `users.gender` VARCHAR(20) | ENUM of the application values | Refuse; never narrow arbitrary existing values |
| `users.two_factor_secret` VARCHAR(128) | VARCHAR(255) | Refuse; review explicit compatible widening |
| `users.two_factor_backup_codes` TEXT | JSON | Refuse; validate JSON/data and plan conversion separately |
| Hidden/pin timestamps created as TIMESTAMP | DATETIME in schema snapshot | Refuse; review timezone/data effects |
| Runtime tables with omitted foreign keys, alternate key names, indexes or default charset | Named canonical foreign keys/indexes and utf8mb4 collation | Refuse; inspect orphans/duplicates before additive repair |
| `conversations.quick_emoji` runtime default emoji | Nullable baseline with NULL default | Refuse; review default policy explicitly |

No automatic MODIFY, type narrowing, data rewrite, down migration, reset or table deletion is supplied. Support keeps its historical INT identifier/user-id shape in this release; moving support user references to BIGINT plus a foreign key is a separately reviewed compatibility change, not an implicit conversion.

## Ledger, drift and recovery

The runner owns `_schema_migrations` and `_schema_migration_steps`. SQL-file checksums detect changed history. A normalized SHOW CREATE fingerprint detects changed tables/views, columns, types, defaults, indexes and constraints; trigger/routine/event definitions are included. Only the data-dependent table AUTO_INCREMENT counter is omitted. Data is never part of the schema hash.

**MySQL DDL has implicit commits. The migration is not a single transaction.** Each statement is preceded by an `applying` checkpoint and followed by a `complete` checkpoint with the observed schema hash. Completed checkpoints are validated and skipped on resume. SQL failures or interrupted runs stop with a nonzero exit; application startup must remain blocked.

- If a run stopped **after** the complete checkpoint, rerun plan/apply with the same immutable files and target; completed DDL is not replayed.
- If DDL committed but writing its checkpoint did not, the live hash differs from the prior recorded hash. Resume fails closed as an **ambiguous DDL/checkpoint state**. Preserve database/evidence and stop. An operator must inspect the exact pending SQL and actual schema against a separately recreated canonical checkpoint, then approve a recovery procedure. Do not modify checksums/ledger by guess, skip an error, or reset the database.
- If schema or ledger checksum drift is detected, stop and investigate; do not rerun old startup DDL as repair.
- Roll back an application only to a version compatible with the expanded schema. No destructive down path is offered.

The [readiness helper](file:///C:/Users/VirusBetaTester/Downloads/InboxSystemManagement/backend/src/services/schemaReadiness.service.js) exposes `REQUIRED_SCHEMA_VERSION`, `REQUIRED_MIGRATIONS` and lazy `assertSchemaReady(executor?)`. It opens no connection on import, checks the entire completed ledger and final schema fingerprint, caches **only success** per pool/connection and never performs DDL. A process restart is needed to invalidate its successful startup check after an operator changes schema; migration and runtime DDL must not run concurrently.

## Backup and restore rehearsal (synthetic staging only)

This procedure requires an approved isolated source, a separately provisioned **empty new target**, a **new media directory**, verified MySQL clients and a quiesced source. Do not use production data or an existing volume. Record the source/target host and schema, media paths, tool/server versions, identities, approval, freeze/start/end times and backup artifact checksums privately. Do not place SQL dumps or media in CI logs or source control.

1. Stop writers and background jobs for the source. A database transaction cannot synchronize filesystem uploads; keep both source DB and media unchanged through capture/dump. Externally managed Cloudinary/object media require a separately approved export/restore procedure; this local-directory validator does **not** claim those assets are backed up.
2. Capture a new non-overwriting source evidence manifest. It streams rows ordered by primary key and hashes all local media files; it rejects tables without primary keys, symlinks and foreign-key orphans. Row contents/credentials are not printed.

   ```powershell
   npm --prefix backend run db:backup-manifest -- capture --database inbox_it_APPROVED_ID_fresh --media-root C:/approved/source-media --manifest C:/approved/evidence/source-manifest.json
   ```

3. Create an SQL dump using the operator-verified `mysqldump` client with a single consistent InnoDB snapshot, no database-selection statements and no table-drop statements. The CI harness invokes `--single-transaction --skip-lock-tables --no-tablespaces --set-gtid-purged=OFF --skip-add-drop-table --hex-blob` and an explicit source database (not `--databases` or `--all-databases`). Supply credentials via the approved client secret mechanism; never put passwords in arguments. Write to a **new** dump path and hash it. These flags/client availability have not been executed locally.
4. Provision a fresh target named `inbox_restore_<disposable_id>` separately. Record that it differs from the source and that its media directory is new. Check emptiness **before** importing anything:

   ```powershell
   npm --prefix backend run db:backup-manifest -- check-target --source-database inbox_it_APPROVED_ID_fresh --database inbox_restore_approved_id --media-root C:/approved/new-restored-media
   ```

5. Restore the dump with the operator-verified `mysql` client into the explicit empty target; do **not** run fresh migrations first, because this is an entire schema/data/ledger backup. Copy local media into the new target with exclusive/no-overwrite file operations. Never point restore tools at the source. No drop/reset/delete commands are part of this runbook.
6. Verify the target. The validator refuses equal source/target names, non-allowlisted restore names and the original physical media root. Compare exact schema, per-table counts and row digests, foreign-key integrity and media relative paths/size/SHA-256.

   ```powershell
   npm --prefix backend run db:backup-manifest -- verify --database inbox_restore_approved_id --media-root C:/approved/new-restored-media --manifest C:/approved/evidence/source-manifest.json
   ```

7. Test runtime startup with its DML-only identity, then approved smoke flows on the restored target. Record restore duration separately from verification duration. RTO is the measured outage-to-usable duration; RPO is the measured latest committed synthetic write preserved relative to backup time. A zero-loss quiesced fixture does not establish production RPO/RTO. Keep evidence and the isolated environment for review; do not delete or reuse targets through these scripts.

## Tests and remaining gates

```powershell
npm --prefix backend run test:migrations
```

Unit tests use a fake connection; they prove runner control flow, not MySQL DDL syntax/semantics. The explicit integration command refuses to silently skip when configuration is missing:

```powershell
npm --prefix backend run test:integration
```

It requires `RUN_MYSQL_INTEGRATION=true`, all explicit migration connection variables and `INTEGRATION_ARTIFACT_DIR`. It creates only random allowlisted disposable schemas/users and synthetic fixtures; it never drops them. The CI MySQL service is discarded by CI, not by application cleanup SQL. Integration covers fresh/legacy migration, replay, checkpoint resume, schema/checksum drift, locking, runtime DML/no DDL and a real CLI dump/restore plus local media. CI uploads only synthetic restore summary JSON, not dumps or row contents.

These foundations do not by themselves verify transactional OTP consumption, push provider delivery, content-authorization workflows or production rollback. Those need their own integration/HTTP/device tests. A local missing-client or unavailable-MySQL gate remains blocked, not PASS.
