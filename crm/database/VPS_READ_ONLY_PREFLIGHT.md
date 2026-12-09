# Read-only CRM VPS preflight

This is an inspection step only. It must run before any CRM schema migration, JSON import, production cutover, or preview replacement.

## Run

From the VPS, as root (or through `sudo`), execute the exact immutable script revision supplied in the corresponding PR review:

```bash
curl -fsSL "https://raw.githubusercontent.com/javanwebi/script/<reviewed-commit-sha>/ops/crm-readonly-vps-preflight.sh" | bash
```

The script expects the website repository at `/opt/sanatpish`. Set `SANATPISH_APP_DIR` only if the existing checkout is in another location.

## What it inspects

- The running website container bound to `127.0.0.1:3013`, without printing database URLs or secret values.
- CRM/preview container state and only the relevant non-secret runtime flags.
- Candidate `crm-db.json` files in `/opt`, `/tmp`, `/root`, `/srv`, `/var/backups`, mounted release directories, and running containers; it also inspects matching CRM/Sanat Pish ZIP and TAR archives without extracting them.
- JSON schema version, storage engine, array row counts, duplicate-ID counts, preview/demo markers, file size, SHA-256, and secret-presence booleans. It never prints customer names, phone numbers, emails, addresses, record IDs, or credential values.
- CRM backup directory counts, aggregate sizes, and latest modification time; it never opens or prints backup contents.
- The website's configured PostgreSQL endpoint using a transaction forced to read-only mode. If the private `crm` schema exists, it checks table inventory, required singleton runtime roots (`seller_profile`, `sanatpish_config`, `sync_state`, `settings_lists`, `sms_gateway_config`, `system_settings`, `accounting_config`, and `website_integration`), selected operational row counts, schema metadata, and the current database role's effective CRM privileges.
- Canonical `public` table counts, `portal_kv_store` key names and item counts, user-profile role/status groups, aggregate linkage counts between `crm_customers` and `user_profiles`, Auth user count, and grouped `app_private.scoped_documents` namespace counts.
- `app_private.source_archives` grouped metadata and sanitized operational source candidates. Known `history/global` and `volume-images` archives expose only a group label, allowlisted top-level CRM collection/config key names, and key counts. Every remaining `history/scoped` and `other` archive is inspected using a group label (never its raw source path), hash, timestamp, payload size/type, item counts, allowlisted collection/config keys, nested collection counts, and allowlisted first-array-item field names. No raw source paths, arbitrary object keys/field names (which could be record IDs), archive payload values, or imported data are emitted.
- Whether a running CRM container points at the same database endpoint as the website, using a one-way fingerprint that excludes username and password.

## Safety guarantees

The script does not:
- create, alter, migrate, truncate, insert, update, or delete database records;
- import JSON or copy customer files;
- create backups or report files;
- change Git branches, working files, Docker containers, Nginx, or services;
- print database URLs, passwords, API keys, customer PII, or record identifiers.

PostgreSQL inspection uses `default_transaction_read_only=on`, an explicit `BEGIN READ ONLY`, and `ROLLBACK`. The output always reports cutover, migration, and import as not performed.

## Interpretation

- `PREVIEW_OR_SAMPLE_NOT_IMPORTABLE`: this is preview/demo data and must never be imported into the production CRM.
- `JSON_REPOSITORY_CANDIDATE_REQUIRES_OWNER_RECONCILIATION`: a non-preview JSON source was found, but it is not approved for import until its ownership, backup, completeness, and business totals are reconciled.
- Missing `crm` schema or missing operational tables means the production database is not yet ready for CRM runtime activation.
- A successful read-only inspection is not production cutover approval. The source data and backup must still be reviewed and reconciled by the owner.
