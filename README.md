# MOOJUK 2.0

Mobile-first dormitory management using React, Vite, TypeScript, Tailwind CSS and Supabase. GitHub Pages serves the frontend at `/MOOJUK/`; Supabase supplies authentication, PostgreSQL, Row Level Security and Realtime.

## What's included

- Monthly shared household income and expense ledger, audited corrections, month-only display resets, and an authoritative operating balance
- Member management and three attendance states (Present, Absent, Personal Leave), with **no new attendance fines**
- Voluntary daily Whereabouts, shared among approved accounts only, expiring at 00:00 Asia/Seoul
- Economist subscription roster for approved accounts and separately added people; academic assignment archive and restore
- Editable shared Morning Session time, Morning Podium, Cleaning announcement, Notice and account approval
- Installable PWA, desktop sidebar and five-item mobile navigation

Existing fine charges/payments/refunds and their financial effects remain in the database. They are not shown in the current Finance or Members interface. Existing rice-fund records remain separate from the operating balance.

## Production upgrade (existing project)

**Back up your Supabase production database and retain the current GitHub commit before the upgrade.** This release does not erase or reseed existing rows. Do not recreate your Supabase project or GitHub repository.

1. Open the **existing** Supabase project → **SQL Editor** → New query. Run the **entire** file [010_production_feature_update.sql](supabase/migrations/010_production_feature_update.sql) **once**. Migrations 001–009 and the authenticated API grants are already applied; do not run them again. The new migration adds only new tables, functions, policies and columns, disables future fine generation, and preserves historical records.
2. In **Database → Replication**, verify `supabase_realtime` lists `finance_month_resets`, `whereabouts_status` and `economist_subscription_participants`. Migration 010 adds these automatically. Base tables from prior migrations remain published.
3. Keep existing GitHub Actions secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` unchanged. These are browser-safe values; **never** add service-role credentials or database passwords to frontend files or Actions. Keep GitHub Pages **Source: GitHub Actions**.
4. Replace the existing repository source with the contents of this ZIP (keep the existing `.git` directory), then commit and push to its current `main` branch. The workflow runs the logic tests and builds with `VITE_DEMO_MODE=false` and `VITE_BASE_PATH=/MOOJUK/`.

Windows CMD, from the existing Git repository after copying in the new source:

```bat
cd C:\path\to\MOOJUK
npm ci
npm run test:logic
set VITE_DEMO_MODE=false
set VITE_BASE_PATH=/MOOJUK/
npm run build
git status
git add .
git commit -m "Upgrade MOOJUK to 2.0"
git push origin main
```

Do not put a real `.env` into the repository. The workflow retrieves the existing Secrets. Verify that GitHub Actions succeeded and reload the deployed site. Existing PWA installations receive the new service worker cache version.

**Deployment order matters:** apply migration 010 before publishing the new frontend. If the SQL Editor reports an error, do not push the new frontend; check the database state and fix the specific failed statement before retrying. The migration is wrapped in a transaction, so a failure rolls it all back. A previous frontend build can be redeployed from GitHub if needed, but after migration 010 attendance fines are intentionally disabled; restoring the old fine policy requires a deliberate separate database migration. Month reset hides the selected month's historical entries without changing cash; reversing a reset would need a separate guarded database change. Never roll back by dropping historical finance tables or deleting payments.

## Verify after deployment

1. Sign in as an approved administrator. Open Finance; compare its Current Balance with Home before entering anything. View the current month and a prior month.
2. Add a small test income and expense in a test database if available; edit, void and reset a month. Reset Month changes only the displayed monthly list/totals; it does not change the overall balance.
3. Record an attendance status and confirm no new fine is generated. Historic fine payments must remain part of the overall balance.
4. On two approved accounts, check Status sharing, Economist subscription updates, assignment archive/restore and Morning Session updates. Verify pending/revoked accounts see no dormitory information.
5. Verify the installed PWA receives the update after it reconnects.

There are no production Supabase credentials in this project. Live multi-device behavior and the production migration must be checked by your administrators after deployment.

## Local use

Install Node.js 20 or newer. For the isolated, memory-only demo, double-click `start-demo.bat` on Windows, or run:

```bash
npm ci
npm run dev:demo
```

For a local Supabase-backed run, copy `.env.example` to `.env`, enter your existing Supabase URL and publishable key, keep `VITE_DEMO_MODE=false`, and run `npm run dev`. Only approved accounts can access internal pages. Offline writes are blocked and the service worker caches same-origin shell assets only, never Supabase API responses.

If starting from a completely **new**, empty database, apply migrations 001 through 010 in numerical order and follow the initial administrator bootstrapping instructions in migration 009. This production upgrade targets an existing project and runs **010 only**.

## Accounts and permissions

The existing registration, email verification and administrator approval workflow remains in place. Approved administrators and Finance department managers edit the ledger; approved Morning Podium managers edit the session time; approved Academic managers edit subscriptions and assignments. Each approved account edits only its own whereabouts. Attendance and member management permissions remain unchanged. Pending, rejected, revoked and anonymous accounts cannot call the new data functions.
