# MOOJUK — Dormitory Management

MOOJUK is a mobile-first React, Vite, TypeScript, Tailwind and Supabase application for shared dormitory operations. GitHub Pages serves the static frontend; Supabase provides authentication, PostgreSQL, Row Level Security and Realtime synchronization.

## Included functions

- Members, date-based attendance and automatic 5,000 KRW absence fines
- Exactly three attendance statuses: Present, Absent and Personal Leave
- Attendance clearing with linked fine correction
- Fine accumulation periods without deleting debts or history
- Fine payments, refunds, corrections and audited cancellations
- Independent History/Trash visibility controls that never change financial totals
- Direct Current Balance adjustment with an auditable difference transaction
- Compact Finance summary, unified member fines and manageable Payment History/Trash
- Morning Podium, free-form Cleaning announcement, Economist/NPR and Notice
- Administrator/member roles and delegated department permissions
- Self-registration with email verification and mandatory administrator approval
- Installable PWA with mobile safe-area support and offline write protection
- GitHub Pages deployment workflow and Windows demo launcher

Inventory, Shopping and Rice Fund are not exposed in the active interface. Existing production tables or historical rice records are not deleted, and rice transactions are excluded from the general operating balance.

## Financial rules

```text
Current Balance = Opening Balance + Total Income - Total Expenses
```

- Opening Balance is separate from income.
- Only confirmed, active general-fund transactions affect totals.
- An incorrect fine payment is cancelled together with its allocations and linked income transaction.
- A corrected payment/refund uses an atomic cancel-and-replace database operation.
- A genuine refund is an expense and remains different from cancelling an incorrect entry.
- Voided records remain available for audit but no longer affect totals.
- Delete History, Restore and Delete Permanently only change user-facing visibility. They never void a payment or transaction.
- Unpaid fines never increase available cash.

## Quick Windows demo

1. Install [Node.js 20 or newer](https://nodejs.org/).
2. Extract this project.
3. Double-click `start-demo.bat`.
4. Open the address printed in the command window.

The launcher installs missing npm dependencies, enables `VITE_DEMO_MODE=true`, and starts Vite. Demo changes are memory-only.

## Local commands

```bash
npm install
npm run dev:demo
npm run typecheck
npm run test:logic
npm run build:demo
npm run build
```

Copy `.env.example` to `.env` for a Supabase-backed local instance. Never commit `.env`.

## Beginner deployment guide

### 1. Create a GitHub repository

1. Sign in to GitHub and select **New repository**.
2. Give it a name such as `MOOJUK`.
3. Keep it private while configuring it if desired.
4. Do not add a README during creation because this project already contains one.

Upload with GitHub Desktop, the GitHub web uploader, or Git:

```bash
git init
git add .
git commit -m "Initial MOOJUK deployment"
git branch -M main
git remote add origin https://github.com/YOUR_NAME/YOUR_REPOSITORY.git
git push -u origin main
```

### 2. Create Supabase

1. Create a project at [Supabase](https://supabase.com/).
2. Save the project password securely.
3. In **Authentication → Providers → Email**, enable Email and **Allow new users to sign up**.
4. Turn **Confirm email** on. Users must verify their address before a session is created.
5. In **Authentication → URL Configuration**, set **Site URL** to the deployed GitHub Pages URL, for example `https://YOUR_NAME.github.io/YOUR_REPOSITORY/`.
6. Add the same deployed URL to **Redirect URLs**. For local setup, also add `http://localhost:5173/`.
7. Keep the default **Confirm signup** email template enabled. Do not place service-role credentials in templates or frontend variables.

### 3. Run SQL migrations

Open **SQL Editor → New query**. Run each complete file in this exact order:

1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_initial_cleaning_areas.sql`
3. `supabase/migrations/003_finance_attendance_consistency.sql`
4. `supabase/migrations/004_history_mobile_realtime.sql`
5. `supabase/migrations/005_history_visibility.sql`
6. `supabase/migrations/006_cleaning_board.sql`
7. `supabase/migrations/007_cleaning_announcement_finance_simplification.sql`
8. `supabase/migrations/008_bulk_payment_history_management.sql`
9. `supabase/migrations/009_account_approval.sql`

Migration 004 adds attendance clearing, audited payment/refund correction and Realtime publication entries. Migration 005 adds persistent, audited history visibility. Migration 006 preserves the previous cleaning schedule data. Migration 007 adds the free-form shared Cleaning announcement and direct Current Balance adjustment. Migration 008 adds authorized bulk Payment History/Trash visibility management without changing financial totals. Migration 009 adds pending/approved/rejected/revoked account states, administrator-only approval RPCs, protected member linking, and approval-aware RLS helpers. Do not skip earlier migrations.

If migrations 001–008 are already installed, run **only** `009_account_approval.sql`. Existing profiles become pending until the first administrator is bootstrapped below.

### 4. Confirm Realtime

Migration 004 adds the operational base tables to `supabase_realtime`. In Supabase, open **Database → Replication** and verify the `supabase_realtime` publication includes members, attendance, fine records, finance transactions, settings, notices, podium announcements, cleaning and academic tables.

The browser refreshes data after:

- application start;
- returning from the background;
- browser focus;
- internet reconnection;
- a Realtime event;
- a successful mutation.

### 5. Bootstrap Stalwart as the first approved administrator

1. Deploy the updated app or run it locally with Supabase configured.
2. Select **Create Account**, register Stalwart with the intended administrator email, and complete email verification.
3. In Supabase **SQL Editor**, run the block below after replacing the email. This is the only approval that must be performed directly in SQL because no approved administrator exists yet.

```sql
do $$
declare
  v_user_id uuid;
begin
  select id into v_user_id
  from auth.users
  where lower(email) = lower('STALWART_EMAIL@example.com');

  if v_user_id is null then
    raise exception 'Stalwart authentication account was not found';
  end if;

  update public.profiles
  set display_name = 'Stalwart',
      role = 'administrator',
      account_status = 'approved',
      approved_at = now(),
      approved_by = v_user_id,
      status_changed_at = now(),
      status_changed_by = v_user_id,
      updated_at = now()
  where id = v_user_id;
end $$;
```

4. Sign out and sign in again. Open **Settings → Account Management**. The database prevents revoking or demoting the final approved administrator.

### 6. Approve member accounts

1. Each user selects **Create Account**, enters an English name, email and password, then verifies the email.
2. The user sees **Awaiting Approval** and cannot query dormitory data.
3. Stalwart opens **Settings → Account Management → Pending Requests** and selects **Approve** or **Reject**.
4. Under **Approved Users**, assign department permissions and optionally link the account to one existing dormitory member.

Approval never creates a new member record. Linking uses the existing Members data and rejects duplicate links.

### 7. Add GitHub Actions secrets

In Supabase **Project Settings → API**, copy only:

- Project URL
- browser-safe publishable key, or legacy anon key

In GitHub open **Repository → Settings → Secrets and variables → Actions** and add:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Never use the Supabase service-role key in GitHub or frontend code.

### 8. Enable GitHub Pages

1. Open **GitHub → Repository → Settings → Pages**.
2. Set **Source** to **GitHub Actions**.
3. Push to `main`, or run the workflow manually from **Actions**.
4. The workflow tests the finance/attendance logic and builds with `VITE_DEMO_MODE=false`.

Vite receives the repository-relative base path automatically, and `HashRouter` keeps refreshed routes working on GitHub Pages.

For an existing deployment: run migration 009, configure the Authentication URLs and email confirmation settings, bootstrap Stalwart, then push this updated project to `main`. No earlier migration should be rerun.

### 9. Verify two-device sharing

1. Sign in with approved accounts on two browsers or devices.
2. On device A, change one attendance status.
3. Confirm device B updates attendance and accumulated fines.
4. On device B, record a test fine payment.
5. Confirm device A updates unpaid fines and Current Balance.
6. Register a third account and leave it pending; verify internal Data API queries return no dormitory rows.
7. Approve it and verify permitted shared data loads, then revoke it and verify access is removed.
8. Test an approved user without finance/attendance permission and verify destructive actions are unavailable/rejected.

This repository cannot perform that live test without your Supabase URL, accounts and permissions.

### 10. Install on iPhone

1. Open the deployed GitHub Pages URL in Safari.
2. Tap **Share**.
3. Tap **Add to Home Screen**.
4. Confirm **MOOJUK**.

### 11. Install on Android

1. Open the deployed URL in Chrome.
2. Open the browser menu.
3. Tap **Install app** or **Add to Home screen**.
4. Confirm installation.

No App Store or Google Play registration is required.

## Offline and update behavior

The service worker caches only same-origin application-shell files. It does not cache Supabase attendance, payment or financial API responses. When offline, the app shows a warning and blocks production writes. Offline financial changes are not queued. The service worker activates updated application files after a deployment.

## Verification

```bash
npm run typecheck
npm run test:logic
npm run build:demo
npm run build
```

The logic suite covers duplicate fine prevention, payment cancellation, history visibility, direct balance adjustment and free-form Cleaning announcement persistence.
