# Pinned CRM review artifact (not production authorization)

The CI review job tests customer and module GET previews, builds the website and CRM, checks the CRM server bundle, and uploads a CRM-only archive with a SHA-256 checksum. It does not publish an image, run an SSH command, move traffic or make configuration changes. The archive has the built CRM frontend and server with a sidecar tied to the exact Git checkout. It contains neither operational database configuration nor credentials and relies on a compatible Node runtime and external dependencies.

Once this bundle eventually runs, the existing CRM health endpoint can return the full revision stamped at build time. An absent/invalid stamp returns null, never a guess from an environment variable or checkout. Health revision verifies the artifact, not the business behavior or database compatibility.

Do not deploy the review branch to production. Reconcile the operational PostgreSQL CRM source with main explicitly and verify that the applied database schema, runtime dependencies, traffic route, and rollback procedure match before release. Keep all existing VPS files and service settings, with no silent migrations or Nginx changes. No change in this PR reads real credentials or writes customer data.
