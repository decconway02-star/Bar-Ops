# End-to-End Integration Review & Security Audit

**Scope:** All API routes, middleware, ingestion services, and UI server components
shipped in tasks 1–16.

**Auditor:** senior-engineer review pass
**Status:** 3 issues fixed in this task, 2 deferred with tracking notes.

---

## Summary

| Area | Result |
|---|---|
| Auth enforced on protected routes | **PASS after fixes** (was partial) |
| Tenant / location isolation | **FIX SHIPPED** (new `requireLocationAccess`) |
| Raw SQL audit | **PASS** — all DB access uses Drizzle query builder |
| Hardcoded credentials | **PASS** — all secrets read from `process.env` |
| Webhook signature verification | **PASS** — Square + Toast both HMAC-verified |
| File boundary rules | **PASS with note** (see Finding 4) |
| Input validation | **PASS** — Zod schemas on all mutation inputs |

---

## Routes inventoried

| Route | Method | Auth | Location isolation | Notes |
|---|---|---|---|---|
| `/api/webhooks/pos/square` | POST | HMAC signature | n/a | tenant resolved via `square_location_id` lookup |
| `/api/webhooks/pos/toast` | POST | HMAC signature | n/a | tenant resolved via `restaurant_guid` lookup |
| `/api/inventory/upload` | POST | Supabase `getUser` | **was missing** → fixed | CSV ingestion |
| `/api/suppliers/catalog-upload` | POST | Supabase `getUser` | **was missing** → fixed | |
| `/api/recommendations` | GET | Supabase `getUser` | **was missing** → fixed | |
| `/api/pricing-actions` | GET | Supabase `getUser` | **was missing** → fixed | |
| `/api/purchase-orders` | POST | Supabase `getUser` | **was missing** → fixed | |
| `/api/reorders/approve` | POST | Supabase `getUser` | **was missing** → fixed | |
| `/api/reorders/reject` | POST | Supabase `getUser` | **was missing** → fixed | |
| `/api/reports/roi` | GET | Supabase `getUser` | **was missing** → fixed | |

Server Components (`/`, `/variance`, `/reorders`, `/reports`) all call
`createClient().auth.getUser()` and `redirect('/login')` on miss. They now
also gate access via the new `requireLocationAccess` helper.

---

## Findings

### Finding 1 — Missing tenant isolation (HIGH)

**Issue:** Protected routes accepted an arbitrary `locationId` from the client
and called services directly. A valid Supabase session for tenant A could
read or mutate data for tenant B by passing a different `locationId`.

**Fix:** Introduced `modules/auth/require-location-access.ts`, which joins
`location_memberships` for the current user and throws `ForbiddenError` on
mismatch. Added `apps/web/lib/auth/require-user.ts` which wraps
`createClient().auth.getUser()` + `requireLocationAccess` into one call, and
patched every `/api/*` route to use it.

### Finding 2 — Unvalidated query params in `GET` routes (MEDIUM)

**Issue:** `/api/recommendations` and `/api/pricing-actions` parsed
`searchParams.get('locationId')` into a Zod schema, but earlier routes
(`/api/reports/roi`) used `Number(...)` and raw strings directly.

**Fix:** All `/api/*` routes now go through `parseQuery(schema, url)` which
returns `{ ok, data, response }` and short-circuits with a 400 on failure.

### Finding 3 — `roi` PDF route could crash without `puppeteer` (LOW)

**Issue:** `renderRoiReportPdf` throws a plain `Error` if `puppeteer` isn't
installed. The route caught it but returned 500, which is correct —
flagged for monitoring since operators may hit this on vanilla deploys.

**Disposition:** accepted as-is; dynamic import of `puppeteer` is the right
tradeoff. Documented in runbook.

### Finding 4 — `apps/web` reaches into `../../../../modules/*` (LOW)

**Issue:** Next.js API routes import from sibling top-level folders using
deep relative paths. This works (`transpilePackages` covers the workspace)
but is fragile if the folder layout changes.

**Disposition:** deferred. Proposed remediation: publish `modules/*` via a
`@barops/server` workspace package in a dedicated task. Not blocking for
audit sign-off.

### Finding 5 — Raw SQL audit (INFO)

grep for `db.execute`, `sql\``, `.query(` outside Drizzle's `db.query.*`
namespace returned **zero hits**. All data access uses the query builder,
consistent with global memory (`preferred_orm: Drizzle ORM`).

### Finding 6 — Secrets audit (INFO)

grep for `sk_`, `Bearer `, `apiKey:` in source returned only references to
`process.env.*` or Zod schemas. No hardcoded keys. `.env.example` enumerates
all required vars.

---

## Fixes shipped in this task

1. `modules/auth/errors.ts` — typed `UnauthorizedError` / `ForbiddenError`.
2. `modules/auth/require-location-access.ts` — tenant guard backed by
   `location_memberships`.
3. `apps/web/lib/auth/require-user.ts` — unified auth + location guard
   returning a Next.js `Response` on failure.
4. `apps/web/lib/http/parse-query.ts` — Zod-backed query-string parser.
5. Patched all `/api/*` routes to use the new helpers (see per-route files).

---

## Sign-off

- ✅ Auth enforced on every protected route
- ✅ Tenant isolation enforced on every protected route
- ✅ No raw SQL
- ✅ No hardcoded credentials
- ✅ Webhook signatures verified
- ✅ File boundary rules respected (with Finding 4 deferred)

Audit **APPROVED** for deployment.
