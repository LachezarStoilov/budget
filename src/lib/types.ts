export interface Account {
  id: string;
  household_id: string;
  name: string;
  account_type: string;
  current_balance?: number;
}

export interface Category {
  id: string;
  household_id: string;
  parent_id: string | null;
  name: string;
  type: 'expense' | 'income';
  icon: string;
  color: string;
  is_investment: boolean;
  is_archived: boolean;
  sort_order: number;
}

export interface Tag {
  id: string;
  household_id: string;
  name: string;
  tag_type: string;
  color: string;
  is_active: boolean;
  is_project?: boolean;
  budget_eur?: number | null;
  start_date?: string | null;
  end_date?: string | null;
  status?: 'active' | 'completed';
  include_in_cashflow?: boolean;
  cashflow_month?: string | null;
  auto_tag_active?: boolean;
  auto_tag_by_dates?: boolean;
}

export interface ProjectBudgetItem {
  id: string;
  household_id: string;
  tag_id: string;
  title: string;
  category_id: string | null;
  planned_month: string | null;
  amount_eur: number;
  include_in_cashflow?: boolean;
}

export interface NoteSuggestion {
  note: string;
  category_id: string | null;
  account_id: string | null;
  type: 'expense' | 'income';
  freq: number;
}

export interface RecurringRule {
  id: string;
  household_id: string;
  name: string;
  type: 'expense' | 'income';
  amount_eur: number;
  account_id: string | null;
  category_id: string | null;
  day_of_month: number;
  total_installments: number | null;
  paid_installments: number;
  start_date: string;
  end_date: string | null;
  is_active: boolean;
  last_paid_month: string | null;
}

export interface RecurringOccurrence {
  id: string;
  household_id: string;
  recurring_rule_id: string;
  due_date: string;
  year_month: string;
  expected_amount: number;
  status: 'scheduled' | 'paid' | 'skipped';
  transaction_id: string | null;
}

export interface CashflowPlan {
  id: string;
  household_id: string;
  year_month: string;
  title: string;
  type: 'expense' | 'income';
  amount_eur: number;
  category_id: string | null;
  tag_id: string | null;
  is_one_off: boolean;
  status?: 'planned' | 'paid' | 'skipped';
  transaction_id?: string | null;
}

export interface MonthlyClosure {
  id: string;
  household_id: string;
  year_month: string;
  opening_balance: number;
  closing_balance: number;
  total_income: number;
  total_expense: number;
  total_investments: number;
  ai_summary: string | null;
  closed_at: string;
}

export interface MonthlyClosureAccount {
  id: string;
  closure_id: string;
  household_id: string;
  account_id: string;
  opening_balance: number;
  closing_balance: number;
  reconciled_diff: number;
}

export interface CategoryBudget {
  id: string;
  household_id: string;
  category_id: string;
  group_name: string | null;
  year_month: string;
  limit_eur: number;
}

export interface SavingsGoal {
  id: string;
  household_id: string;
  name: string;
  target_eur: number;
  current_eur: number;
  deadline: string | null;
  icon: string;
  color: string;
  is_completed: boolean;
}

export interface PendingTransaction {
  id: string;
  household_id: string;
  occurred_at: string;
  type: 'expense' | 'income';
  amount_eur: number;
  original_amount: number | null;
  original_currency: string | null;
  merchant: string | null;
  raw_subject: string | null;
  raw_snippet: string | null;
  account_id: string | null;
  suggested_category_id: string | null;
  external_hash: string;
  duplicate_of_tx_id: string | null;
  matched_plan_id: string | null;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export function fmtEur(val: number) {
  return new Intl.NumberFormat('bg-BG', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
  }).format(val);
}
