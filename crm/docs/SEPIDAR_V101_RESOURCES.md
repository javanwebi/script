# Sepidar API 101: department previews

Source: Sepidar e-commerce web service v1.0.0, PDF physical pages 25–32, 38–39 and 51–52.
After release approval and verification of the account connection, enable the existing v101 setup in SEPIDAR_V101_CUSTOMER.md plus CRM_SEPIDAR_V101_RESOURCES_PREVIEW=1 and CRM_SEPIDAR_CUSTOMER_PREVIEW=1. These controls are off by default. Only PostgreSQL CRM super-admins can read. No extra service is installed.

- Catalog/price: GET /api/Items and /api/PriceNoteItems.
- Warehouse: GET /api/Stocks and /api/Items/Inventories/. StockeRef is the documented inventory field.
- Sales proforma: GET /api/Quotations.
- Finance final invoices: GET /api/invoices/.

Each read accepts one existing JWT, never stores it, requests only a fixed documented path, times out and caps the response at 5 MiB. It shows a maximum of 20 projected rows. There is no persisted sync, no account linking, no sending or publication, no modification of existing workflow or price book, and no outbound POST. CurrencyRef is displayed as an identifier, not guessed as rial/toman. Payment status is not inferred; this manual does not document reading per-invoice receipt allocations via GET. If the response shape is different or too large, no results are assumed or stored.
