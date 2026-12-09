# Canonical customer bridge (staged)

PR #568 is stacked on PR #567. Keep CRM_CANONICAL_LINKS_ENABLED=0 in production until all gates pass.

- The existing public customer directory is authoritative. The CRM-only dossier projection and one-to-one link are committed in the same serializable transaction as the audit entry. The website customer and Supabase Auth account are not changed.
- Manager-only create is restricted to unlinked manual website contacts with no login, no approved B2B status, zero recorded credit limit/usage, no known nonzero debt, and an existing active price list with the same ID/currency and matching CRM grade code. This is a conservative cash-only initial dossier, not a financial reconciliation or price-list synchronization.
- If the commercial mapping is missing, duplicate identity is suspected (including normalized Persian/Arabic digits), an account exists, or existing balances need mapping, refuse without writes. A repeated verified create returns the existing contact.
- Existing links and directory reads are revalidated. Link conflicts are not silently reassigned.
- Do not import preview JSON. Do not initialize live prices, grant credit, approve customers or create accounts as a side effect of this endpoint.
- CI uses disposable PostgreSQL only. The previous integration fixture failed on an audit foreign key because the test actor was absent; seed a real test staff row, never remove the constraint.
- Before enabling: reconcile actual pricing and units, implement verified customer account mapping and canonical write-through, eliminate conflicting legacy CRM and remote polling writers, validate dossier UI refresh and complete production-like portal workflow tests. Exact price ID/currency alone does not establish parity of price-list items; reconcile those separately.
- Live website and Nginx remain unchanged. No deployment approval is implied.
