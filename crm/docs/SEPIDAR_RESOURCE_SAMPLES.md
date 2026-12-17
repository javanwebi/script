# Sepidar sample reading in the CRM review environment

After confirming the official GET contract for this account, set the probe HTTPS URL and credential-header settings from SEPIDAR_GET_TEST.md. The operator can optionally set CRM_SEPIDAR_SAMPLE_READS_JSON on the server. It maps any of: customers, invoices, proformas, products, prices, warehouses, stock to {path, listPath, identityField}. Example **fixture only**, not a Sepidar API URL:

    {"customers":{"path":"/example/customers?limit=2","listPath":"data.rows","identityField":"id"}}

Use an official read-only endpoint for each configured path and scope it to a small sample. listPath is empty for a root array. identityField must uniquely identify the rows for the selected dataset, not identify an unrelated parent. The browser only chooses the dataset. It never sets the host, path, headers, or response mapping. Targets stay on the configured HTTPS origin. Nothing follows redirects. Only outbound GET, with no request body. Credentials are supplied once from the manager form; no storage or logging. At most 64 KiB and 100 records; response exposes only count and validation outcome. No details, pagination, persistent import, automatic merge, or changes to operational CRM data are included. Keep this disabled on production until approved and tested.
