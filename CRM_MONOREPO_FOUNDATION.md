# CRM monorepo foundation

CRM source is vendored under `crm/` from javanwebi/crm-sanatpish commit 6064381627833b17faf5b2fe16ae3dc87ad733e8 (119 original tracked files, identical subtree). Existing website runtime remains unchanged. The nested GitHub workflow is archived as source, not automatically active. The website type-check and Docker build exclude CRM until dedicated runtime integration is tested.

## Architecture decision — supersedes the earlier two-database plan

One source repository, same VPS, **one existing website Supabase/PostgreSQL database**. Keep the existing website schemas and add a private `crm` schema inside that same database after inspecting actual table definitions. Reuse canonical customer, SKU, price, order and quote data wherever ownership and compatibility are established; do not create competing sources of truth. Use explicit foreign keys where compatible, server-side typed service interfaces and ordinary database transactions for cross-module writes. No public Internet requests, OAuth client credentials or HTTP polling between the two modules. The browser never receives privileged database credentials. Define least privilege for server roles and keep CRM tables out of publicly exposed Data API schemas. Business rules and field ownership will be agreed before wiring mutations.

## Current limitations and safety gates

This change only imports the source and establishes build isolation. CRM still uses its legacy JSON repository and remote integration client; neither is enabled by the website. The imported 134-table draft was designed for a separate database and explicitly refuses any other database name. It is NOT approved for use in the website database. Do not execute its SQL or provisioning scripts. Instead audit existing schema, reconcile overlapping entities and generate a new additive migration for the existing database; test against an isolated copy with backup and restore checks before production. No second database or container is required. No deployment, database writes, or merge to main is authorized by this change. Preserve website PR 559 separately until integration review.
