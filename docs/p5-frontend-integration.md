# P5 frontend integration and P4 Insurance v1 review

This evidence accompanies [frontend PR #33](https://github.com/SaleemCastle/dental-booking/pull/33), the existing [backend P5 feature coverage](https://github.com/SaleemCastle/dental-booking-api/blob/main/docs/p5-inventory-feature-coverage.md), and [P5-M7 release QA](https://trello.com/c/Pa93RtG5/109-p5-m7p0-complete-inventory-and-procurement-end-to-end-qa).

## Endpoint coverage

Paths are relative to `/api`. Each action uses the specified exact clinic grant. Inspecting a record before editing also uses the relevant read grant. Standalone creation and recording forms can use known clinic record IDs when the operator has write access without lookup access.

| Backend method and path | Stock action and contract | Exact permission | Verification | Status |
| --- | --- | --- | --- | --- |
| GET `/inventory/items`; POST same | Page items and record SKU, name, fixed base unit | `inventory.view`; `inventory.manage_catalog` | Catalog creation and read, exact grant | Implemented |
| GET `/inventory/locations`; POST same | Page locations and add code and name | `inventory.view`; `inventory.manage_catalog` | Location creation and read | Implemented |
| GET `/inventory/lots`; POST same | Page lots by item and add item, lot code and optional expiry | `inventory.view`; `inventory.manage_catalog` | Dated lot creation and read | Implemented |
| GET `/inventory/balances` | Page balances by item, location and lot, preserving decimal strings | `inventory.view` | Two buckets and pagination metadata | Implemented |
| GET `/inventory/movements`; POST same | Browse append-only movement history and record receipt, issue or adjustment with reason and quantity | `inventory.view`; `inventory.record_movements` | Receipt and negative issue payloads, CSRF, replay, insufficient stock, expired lot | Implemented |
| POST `/inventory/movements/{id}/corrections` | Record a reason and append an inverse movement against the original | `inventory.correct_movements` | Original movement remains present and correction carries its ID | Implemented |
| GET `/procurement/suppliers`; POST same; PATCH `/procurement/suppliers/{id}` | List, create, edit contact details and set active status | `suppliers.view`; `suppliers.manage` | Supplier creation, edit and readback | Implemented |
| GET `/procurement/purchase-orders`; GET `/procurement/purchase-orders/{id}` | List drafts by supplier and open notes, version and lines | `purchase_orders.view` | List and inspect created draft | Implemented |
| POST `/procurement/purchase-orders`; PUT `/procurement/purchase-orders/{id}` | Create a draft with supplier and quantity lines, or replace its lines and notes using the current version | `purchase_orders.manage` | Draft creation and versioned replacement with decimal quantities | Implemented |
| GET `/procurement/supplier-receipts`; GET `/procurement/supplier-receipts/{id}`; POST `/procurement/supplier-receipts` | List and inspect direct deliveries, including original movement and lot lineage. Record receipt date, reference, and item/location/lot lines | `supplier_receipts.view`; `supplier_receipts.record` | Direct receipt write, detail, and expiry report stock reconciliation | Implemented |
| GET `/procurement/supplier-invoices`; GET `/procurement/supplier-invoices/{id}`; POST `/procurement/supplier-invoices` | List, inspect and record nonposting invoice observations with supplier, reference, dates, currency, exact total, and optional receipt | `supplier_invoices.view`; `supplier_invoices.record` | Nonposting screen, exact total and receipt lineage | Implemented |
| GET `/equipment`; GET `/equipment/{id}`; POST `/equipment`; PATCH `/equipment/{id}` | Browse by status, inspect, register by asset tag and update details or status using current version | `equipment.view`; `equipment.manage` | Register, inspect, update status and verify version | Implemented |
| GET `/equipment/{id}/maintenance`; POST same | Browse and append completed maintenance with optional due date and provenance | `equipment.view`; `equipment.record_history` | Record and read maintenance history | Implemented |
| GET `/equipment/{id}/warranties`; POST same | Browse and append provider and warranty date range | `equipment.view`; `equipment.record_history` | Record and read warranty history | Implemented |
| GET `/inventory/reports/low-stock` | Run by decimal threshold and optional location. Show usable quantity and server criteria | `inventory_reports.view` | Exact threshold, expired stock exclusion, report-only access and location scoping | Implemented |
| GET `/inventory/reports/expiry` | Run by UTC days window and optional location. Show expired or expiring lots with positive physical stock | `inventory_reports.view` | Zero-day window, physical quantity, foreign location denial | Implemented |

## P4 Insurance v1

- Catalog reads are keyed by clinic, insurer, plan and version. Changing a parent selection resets its descendant selection and forms. A slow previous read can populate its own cache entry only. Denied catalog reads hide the data for that key.
- Patient coverage stays inside the selected patient’s Insurance tab. The clinic workspace links to the patient list. Patient association and history reads carry the selected clinic and patient, and claim and authorization selection cancels previous history reads.
- Refreshing the same patient after opening their detail keeps the selected tab. Changing patient IDs resets the detail to Patient Information.
- Clinic receipt history and date-range report reads cancel superseded requests. The aggregate report requires exact `patients.view` and `insurance_reports.view`, matching the backend access policy.
- The authenticated app remounts its workspace and discards its request cache when the account, clinic, or permission snapshot changes.

## Verification and release QA

The focused browser test is [tests/p5-integration.browser.cjs](../tests/p5-integration.browser.cjs). It uses the real Next.js UI and local Laravel API, with the backend’s normal Sanctum session and PostgreSQL migrations. The fixture is [tests/fixtures/p5-integration-seed.php](../tests/fixtures/p5-integration-seed.php). Use only the disposable `dental_p5_integration_qa` database. The test expects Next.js on port 3033, Laravel on port 10001, matching CORS and Sanctum settings for `localhost:3033`, and the same synthetic `P5_QA_PASSWORD` for the seed and browser run. The two synthetic clinics have separate records and exact grants. Domain-specific staff accounts exercise the existing rate-limited API.

| Run | Result |
| --- | --- |
| `node tests/p5-integration.browser.cjs` | Exit 0 against [backend `cdba573`](https://github.com/SaleemCastle/dental-booking-api/commit/cdba573b2a07e615b711829fd5424454b35d6a27) and PostgreSQL 16.10. Exercised every scoped P5 endpoint, real session cookies and CSRF, tenant headers, exact decimals, replay, role-specific views and cross-clinic denials. Also exercised patient Insurance navigation, exact insurance report grants and a delayed catalog request against real Laravel responses. |
| `node tests/tenant-session.browser.cjs` | Exit 0 with mocked sessions. Covered cache reset after clinic/grant changes, revocation, and recovery. |
| Focused permission, Insurance frontend, API contract, and auth/tenant session tests | Exit 0. Insurance frontend contract test ran 55 assertions. |
| `tsc --noEmit --incremental false` | Exit 0. |
| Isolated PostgreSQL readback | Six P5 migrations applied. Supplier invoice register contained synthetic entries. Billing invoices and payments each had zero rows. |
| Local Postman requests | Health returned 200 and the assertion passed with exit 0. Anonymous low-stock returned the expected 401 and its assertion passed. The CLI returned exit 1 for the 401 response. |

For a repeat run from the frontend checkout, point the current backend image at a fresh disposable database. Keep the existing clinic data in its regular database.

```powershell
Push-Location ../dental-booking-backend
docker compose exec -T postgres createdb -U dental_user dental_p5_integration_qa
docker compose run -d --no-deps --name dental-p5-integration-api -p 127.0.0.1:10001:10000 `
    -e DB_DATABASE=dental_p5_integration_qa -e FRONTEND_URLS=http://localhost:3033 `
    -e SANCTUM_STATEFUL_DOMAINS=localhost:3033 -e SESSION_DRIVER=file `
    -e RUN_PERMISSION_SEEDER=true -e RUN_STAGING_SEEDER=false -e RUN_ISOLATION_SEEDER=false api
Pop-Location
# Wait for http://localhost:10001/api/health to return 200.
$env:P5_QA_PASSWORD = [guid]::NewGuid().ToString('N')
Get-Content tests/fixtures/p5-integration-seed.php -Raw | docker exec -i -e P5_QA_PASSWORD dental-p5-integration-api php
```

Start the frontend from a separate shell in the frontend checkout.

```powershell
$env:NEXT_DIST_DIR = '.next-p5-integration'
$env:NEXT_PUBLIC_BACKEND_URL = 'http://localhost:10001'
node node_modules/next/dist/bin/next dev -p 3033
```

Run with Node 22+ and Chromium from the shell that seeded the fixtures.

```powershell
node tests/p5-integration.browser.cjs
```

P5-M7 tracks release acceptance and review. This evidence covers implemented frontend workflows on the referenced API and records local verification. Hosted release validation and sign-off remain part of P5-M7.
