# Sepidar: one-shot read-only connectivity test
This feature is disabled by default. It neither persists credentials nor imports records. It is not a production accounting connector.

In an isolated CRM instance, verify the official contract for the licensed Sepidar account before setting server-side configuration:

- `CRM_SEPIDAR_GET_TEST=1` explicitly enables the test.
- `CRM_SEPIDAR_GET_TEST_URL`: operator-pinned HTTPS GET endpoint returning one small JSON object or list. Credentials in the URL are rejected. The browser cannot supply or override this URL.
- `CRM_SEPIDAR_API_KEY_HEADER`: exact documented API key header, only if required.
- `CRM_SEPIDAR_LOGIN_TOKEN_HEADER` and `CRM_SEPIDAR_LOGIN_TOKEN_SCHEME` (either `raw` or `bearer`): use only when the official GET contract requires a previously issued token. There is no login, refresh or registration request.

The manager enters only the credentials required for that configuration. These go once over the authenticated same-origin CRM request, then the inputs clear. The CRM makes one outbound GET, does not follow redirects, and does not return the accounting response body. Successful JSON parsing checks connectivity and response format only, not the contents or suitability for import. Use a scoped test credential and keep request-body logging disabled on the test infrastructure.

The generic legacy accounting form is not a Sepidar setup path. It rejects Sepidar-branded configuration and the configured Sepidar hostname; the legacy push cannot follow redirects. No existing documents are changed.

Before approving a business-data connector, verify customer identity and document/payment field mapping with one authorized sample, preserve records, and keep the import feature disabled until reviewed. Do not copy real credentials, customer samples, or private hostnames into this repository.
