# Sanat Pish private Integration API

This document describes the first private API foundation. It does not claim that every admin/customer panel operation is already exposed.

## Base URL

`https://sanatpish.com/api/v1`

## Create a client

Create clients only from the owner-only admin page:

`/admin/settings` → `اتصالات و API` → `مدیریت کلیدهای API خصوصی`

The admin page returns:
- `clientId`
- `clientSecret` (shown only once)
- selected scopes
- optional IP allowlist and expiry

The server stores only a scrypt hash of the client secret. It never returns the secret from list or detail endpoints.

## Exchange client credentials for a short-lived token

```bash
curl -X POST https://sanatpish.com/api/v1/auth/token \
  -H 'Content-Type: application/json' \
  -d '{
    "grant_type": "client_credentials",
    "client_id": "spc_REPLACE_ME",
    "client_secret": "spc_sec_REPLACE_ME"
  }'
```

The access token expires after 900 seconds. The client secret must remain on the external server and must never be embedded in browser JavaScript or a mobile app.

## Verify the connection

```bash
curl https://sanatpish.com/api/v1/integrations/me \
  -H 'Authorization: Bearer spat_REPLACE_ME'

curl https://sanatpish.com/api/v1/integrations/ping \
  -H 'Authorization: Bearer spat_REPLACE_ME'
```

The ping endpoint requires `integration:health:read`.

## Available permission scopes

The admin UI can assign scopes for catalog, customers, inquiries, quotes, orders, CRM, warehouse, FORZA and reports. Scopes are deny-by-default. A scope does not itself create a business endpoint: each module's read/write operations must be connected to the existing server service and tested before it is advertised as operational.

The first release implements client creation, rotation, revocation, short-lived token exchange, client identity and API health verification. Business endpoints for the panel modules are the next integration phase.

## Security model

- Owner-only client management via the existing admin session.
- Independent client ID and one-time client secret per external system.
- Scrypt-hashed client secrets; SHA-256 hashes for opaque short-lived access tokens.
- 15-minute bearer token lifetime.
- Optional exact IPv4/IPv6 allowlist.
- Revoking or rotating a client revokes all issued tokens.
- RLS enabled and direct `anon` / `authenticated` table access revoked.
- Minimal audit events; request bodies, secrets and tokens are never logged.
- The storefront preview gate remains enabled. Only the dedicated `/api/v1` token exchange and authenticated integration routes are registered before the gate; unknown `/api/v1` routes return 404.

## Database migration

The migration is additive and isolated to `app_private.api_integration_*` tables. Production application must follow the repository's adopted migration plan, verified backup, restore review and explicit owner approval gates.
