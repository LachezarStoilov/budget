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
}

export interface NoteSuggestion {
  note: string;
  category_id: string | null;
  account_id: string | null;
  type: 'expense' | 'income';
  freq: number;
}

export function fmtEur(val: number) {
  return new Intl.NumberFormat('bg-BG', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
  }).format(val);
}
