# BudgetFlow — Family Budget & Cash Flow PWA

## Tech Stack
- **Framework:** Next.js 16.5.2 (App Router, Turbopack, TypeScript, Tailwind CSS)
- **Database & Auth:** Supabase (PostgreSQL + Row Level Security via `user_household_ids()`)
- **Hosting:** Vercel (auto-deploy from GitHub `main` branch)
- **AI:** `@google/genai` using model **`gemini-3.5-flash-lite`** (server-side API routes only, `GEMINI_API_KEY`)
- **UI Language:** Bulgarian (BG), single currency **EUR (€)** (BGN→EUR fixed rate `1.95583`).

## Critical Rules & Gotchas
1. **Next.js 16 Proxy:** Auth guard is in `src/proxy.ts` (`export async function proxy`), NOT `middleware.ts`. `/api/ingest/` (protected by `x-ingest-secret`) and `/sw.js` bypass Supabase session redirect.
2. **Next.js 16 Cache Components:** NEVER call `new Date()` directly inside `useState(...)` initializers in Client Components — always initialize with `null` or `''` and set in `useEffect`.
3. **Supabase 1000-row limit:** Never fetch all transactions and filter tags/categories client-side. Always filter server-side or paginate in chunks of 1000.
4. **Mobile (iPhone) layout:** `<main>` must keep `min-w-0 w-full` and cards must prevent horizontal overflow. Cash Flow uses a compact mobile view (`md:hidden`) and full desktop view (`hidden md:block`).
5. **Security:** Never expose `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or `INGEST_SECRET` to the client (`NEXT_PUBLIC_` is forbidden for them). `SUPABASE_SERVICE_ROLE_KEY` is used strictly server-side inside `src/app/api/ingest/email/route.ts`.

## Routes & Structure
- `src/proxy.ts` — Next.js 16 auth proxy (allows `/api/ingest/` and `/sw.js` without session redirect)
- `src/app/login/page.tsx` — Email/password login for 2 household members
- `src/app/(app)/layout.tsx` — Desktop sidebar + Mobile top bar (with live Inbox badge) & floating dock + `OfflineSyncBanner`
- `src/app/(app)/page.tsx` — Dashboard (Month / Quarter / YTD, Donut + subcategories, Balance edit modal)
- `src/app/(app)/add/page.tsx` — Quick-Add, AI Receipt OCR + Auto-Split, Manual Split, Fuzzy Duplicate warning (`±0.02 EUR`, `±48h`), Offline cache & queue fallback
- `src/app/(app)/inbox/page.tsx` — Credit Card / Gmail sync Inbox (`pending_transactions`), inline editing, duplicate & `cashflow_plans` match badges, 1-click Approve / Reject
- `src/app/(app)/transactions/page.tsx` — Day-by-day chronological history, Edit modal, Server-side `#tag` filter, grouped Split rows
- `src/app/(app)/projects/page.tsx` — Projects (`tags` with `is_project=true`), planned items (`project_budget_items`), Cash Flow due month toggle
- `src/app/(app)/cashflow/page.tsx` — Cash Flow 2.0 (3/6/12m forecast, AI Copilot, `PlanVsReality`, `recurring_occurrences`, `cashflow_plans` matching, `SavingsGoalsPanel`, Month-End Close)
- `src/app/(app)/analytics/page.tsx` — YoY comparison, category trends, top 10 notes, AI Financial Audit
- `src/app/(app)/settings/page.tsx` — Merge categories, hard delete empty categories, accounts/balances, tags
- `src/app/api/ai/` — `cashflow/route.ts`, `parse-receipt/route.ts`, `audit/route.ts`
- `src/app/api/ingest/email/route.ts` — Protected Gmail webhook (`x-ingest-secret`, Gemini `gemini-3.5-flash-lite` parser, BGN→EUR, `external_hash` & fuzzy duplicate check, `cashflow_plans` ±15% matching)
- `src/lib/duplicates.ts` — Shared exact (`external_hash`) & fuzzy (`±0.02 EUR`, `±48h`) duplicate detection
- `src/lib/offlineQueue.ts` — Local metadata cache (`accounts`, `categories`, `tags`, `note_suggestions`) + idempotent offline queue (`client_tx_id`, Split & tags)
- `src/components/OfflineSyncBanner.tsx` & `src/components/ServiceWorkerRegister.tsx` — Online/offline banner, auto-sync, and PWA Service Worker (`public/sw.js`) registration
- `scripts/gmail-sync.gs` — Google Apps Script for 5-minute Gmail → `/api/ingest/email` sync

## Database Schema (Supabase PostgreSQL)
- Core: `households` (+ `monthly_variable_budget`), `household_members`, `accounts`, `categories` (hierarchical via `parent_id`, `is_investment`, `is_archived`), `tags` (`is_project`, `budget_eur`, `include_in_cashflow`, `cashflow_month`, `status`), `project_budget_items`
- Transactions: `transactions` (columns include `split_group_id`, `external_hash`, `client_tx_id` with unique `idx_tx_client_id`, `is_refund`, `recurring_rule_id`), `transaction_tags`
- Inbox / Sync: `pending_transactions` (`external_hash`, `original_amount`, `original_currency`, `merchant`, `raw_subject`, `raw_snippet`, `account_id`, `suggested_category_id`, `duplicate_of_tx_id`, `matched_plan_id`, `status`: `pending|approved|rejected`)
- Cash Flow: `recurring_rules`, `recurring_occurrences` (`scheduled|paid|skipped`), `cashflow_plans` (`planned|paid|skipped`, `transaction_id`), `category_budgets` (`DEFAULT` or `YYYY-MM`), `savings_goals`, `monthly_closures`, `monthly_closure_accounts`
- Views: `account_balances`, `note_suggestions`, `category_usage_counts`
- RPCs: `merge_categories`, `delete_empty_category`, `adjust_account_balance`

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
