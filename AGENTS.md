# BudgetFlow — Family Budget & Cash Flow PWA

## Tech Stack
- **Framework:** Next.js 16.5.2 (App Router, Turbopack, TypeScript, Tailwind CSS)
- **Database & Auth:** Supabase (PostgreSQL + Row Level Security via `user_household_ids()`)
- **Hosting:** Vercel (auto-deploy from GitHub `main` branch)
- **AI:** `@google/genai` using model **`gemini-3.5-flash-lite`** (server-side API routes only, `GEMINI_API_KEY`)
- **UI Language:** Bulgarian (BG), single currency **EUR (€)** (BGN→EUR fixed rate `1.95583`).

## Critical Rules & Gotchas
1. **Next.js 16 Proxy:** Auth guard is in `src/proxy.ts` (`export async function proxy`), NOT `middleware.ts`.
2. **Next.js 16 Cache Components:** NEVER call `new Date()` directly inside `useState(...)` initializers in Client Components — always initialize with `null` or `''` and set in `useEffect`.
3. **Supabase 1000-row limit:** Never fetch all transactions and filter tags/categories client-side. Always filter server-side or paginate in chunks of 1000.
4. **Mobile (iPhone) layout:** `<main>` must keep `min-w-0 w-full` and cards must prevent horizontal overflow. Cash Flow uses a compact mobile view (`md:hidden`) and full desktop view (`hidden md:block`).
5. **Security:** Never expose `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or `INGEST_SECRET` to the client (`NEXT_PUBLIC_` is forbidden for them).

## Routes & Structure
- `src/app/login/page.tsx` — Email/password login for 2 household members
- `src/app/(app)/layout.tsx` — Desktop sidebar + Mobile top bar & floating dock
- `src/app/(app)/page.tsx` — Dashboard (Month / Quarter / YTD, Donut + subcategories, Balance edit modal)
- `src/app/(app)/add/page.tsx` — Quick-Add, AI Receipt OCR + Auto-Split, Manual Transaction Split
- `src/app/(app)/transactions/page.tsx` — Day-by-day chronological history, Edit modal, Server-side `#tag` filter, grouped Split rows
- `src/app/(app)/projects/page.tsx` — Projects (`tags` with `is_project=true`), planned items (`project_budget_items`), Cash Flow due month toggle
- `src/app/(app)/cashflow/page.tsx` — Cash Flow 2.0 (3/6/12m forecast, AI Copilot, `PlanVsReality`, `recurring_occurrences`, `cashflow_plans` matching, `SavingsGoalsPanel`, Month-End Close)
- `src/app/(app)/analytics/page.tsx` — YoY comparison, category trends, top 10 notes, AI Financial Audit
- `src/app/(app)/settings/page.tsx` — Merge categories, hard delete empty categories, accounts/balances, tags
- `src/app/api/ai/` — `cashflow/route.ts`, `parse-receipt/route.ts`, `audit/route.ts`

## Database Schema (Supabase PostgreSQL)
- Core: `households` (+ `monthly_variable_budget`), `household_members`, `accounts`, `categories` (hierarchical via `parent_id`, `is_investment`, `is_archived`), `tags` (`is_project`, `budget_eur`, `include_in_cashflow`, `cashflow_month`, `status`), `project_budget_items`
- Transactions: `transactions` (columns include `split_group_id`, `external_hash`, `client_tx_id`, `is_refund`, `recurring_rule_id`), `transaction_tags`
- Cash Flow: `recurring_rules`, `recurring_occurrences` (`scheduled|paid|skipped`), `cashflow_plans` (`planned|paid|skipped`, `transaction_id`), `category_budgets` (`DEFAULT` or `YYYY-MM`), `savings_goals`, `monthly_closures`, `monthly_closure_accounts`
- Views: `account_balances`, `note_suggestions`, `category_usage_counts`
- RPCs: `merge_categories`, `delete_empty_category`, `adjust_account_balance`
- Pending Sprint 5 table: `pending_transactions` (for Credit Card / Gmail email sync queue)
