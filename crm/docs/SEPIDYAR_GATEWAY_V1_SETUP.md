# Sepidyar Gateway v1 — read-only connection probe

This is a distinct provider from native Sepidar 101. The production integration
screen lets an administrator select either provider. Gateway v1 only uses
documented POST read endpoints with a bounded sample; there is no login refresh,
write endpoint, automatic import, database modification or durable sync.

The observed public endpoint on 78.39.83.109:8585 answered HTTP (401 at
/api/v1/Party/Get without credentials). HTTPS on that port did not negotiate TLS.
**Do not send real tokens/API keys to that HTTP endpoint.** The installed
gateway's secure origin and exact API-key header must be verified with the
provider first. An HTTPS proxy must be located at the accounting end or travel
over an authorized encrypted tunnel; TLS on the CRM alone is not sufficient.

After obtaining a verified HTTPS origin, a host admin can provision
/workspace/.sepidyar-gateway-config.json in the existing read-only bind, owned by
root, not group/world writable. Example (replace the hostname and header with
verified details; no secret values):

```json
{"version":1,"enabled":true,"origin":"https://gateway.example:8585","apiKeyHeader":"x-api-key"}
```

The existing native Sepidar configuration is separate and unchanged. The UI
allows only the super-admin to test one resource at a time, with a pre-issued JWT
and API key. A JSON response is evidence of transport only, not a verified
accounting response contract. Confirm actual response schemas before exposing
values or enabling synchronization. Pre-invoices/invoices are intentionally
excluded at this stage because the quotation documentation includes flags for
automatic accounting operations. Never merge or deploy before full CI review.

Provider reference: https://docs.sepidyar.me/
