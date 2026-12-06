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


## Price inquiry and quote response workflow

The first business workflow is connected to the existing adopted portal inquiry document:

- `GET /api/v1/inquiries?status=pending&limit=50&offset=0` requires `inquiries:read`.
- `GET /api/v1/inquiries/{id}` requires `inquiries:read`.
- Phone numbers are included only when the client also has `customers:read`.
- `POST /api/v1/inquiries/{id}/response` requires `quotes:write`.

For the end-to-end inquiry workflow, assign both `inquiries:read` and `quotes:write`. Other module scopes remain reserved until their corresponding business endpoints are implemented and tested.

The list response includes the current global `revision`. Send that value as `expectedRevision` when posting a quote. If any portal document changes before the response is saved, the API returns HTTP 409 and the integration must reload the inquiry before retrying.

Example response body for a single-item inquiry:

```json
{
  "expectedRevision": 42,
  "currency": "TOMAN",
  "unitPrice": 1250000,
  "discountPercent": 5,
  "validityDays": 7,
  "externalReference": "ACC-78521",
  "note": "قیمت با شرایط همکاری محاسبه شده است."
}
```

For multi-item inquiries, send one `items` entry for each requested product:

```json
{
  "expectedRevision": 42,
  "currency": "TOMAN",
  "validityDays": 7,
  "items": [
    { "productCode": "SKU-1025", "unitPrice": 1250000, "discountPercent": 5 },
    { "productCode": "SKU-2040", "unitPrice": 850000, "discountPercent": 0 }
  ],
  "externalReference": "ACC-78522",
  "note": "پاسخ از نرم‌افزار حسابداری"
}
```

Amounts are in Toman in this first release. The API calculates the net line prices and total from the original requested quantities, marks the inquiry as answered, and writes through the existing portal repository. It does not create an official invoice or an order.

## Available permission scopes

The admin UI can assign scopes for catalog, customers, inquiries, quotes, orders, CRM, warehouse, FORZA and reports. Scopes are deny-by-default. A scope does not itself create a business endpoint: each module's read/write operations must be connected to the existing server service and tested before it is advertised as operational.

The first release implements client creation, rotation, revocation, short-lived token exchange, client identity, API health verification, inquiry listing and quote response. Remaining business endpoints for catalog, customers, orders, CRM, warehouse, FORZA and reports are the next integration phase.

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
