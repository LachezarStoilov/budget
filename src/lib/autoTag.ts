import { Tag } from './types';

function toLocalYmd(input: string | Date | null | undefined): string | null {
  if (!input) return null;
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}/.test(input)) {
    // Ако е локален datetime-local (напр. 2026-12-24T14:00) или YYYY-MM-DD, взимаме директно датата
    if (!input.endsWith('Z') && !/[+-]\d{2}:\d{2}$/.test(input)) {
      return input.slice(0, 10);
    }
  }
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Връща всички активни тагове/проекти, които трябва автоматично да се приложат
 * за разход на посочената дата (или чрез ръчен режим "Сега съм в проекта",
 * или защото датата попада в периода start_date..end_date при auto_tag_by_dates=true).
 */
export function getAutoTagsForDate(tags: Tag[], occurredAt?: string | Date | null): Tag[] {
  const ymd = toLocalYmd(occurredAt ?? new Date());
  return tags.filter((t) => {
    if (t.is_active === false || t.status === 'completed') return false;
    if (t.auto_tag_active) return true;
    if (t.auto_tag_by_dates && ymd && t.start_date && t.end_date) {
      return ymd >= t.start_date && ymd <= t.end_date;
    }
    return false;
  });
}

export function getAutoTagIdsForDate(tags: Tag[], occurredAt?: string | Date | null): string[] {
  return getAutoTagsForDate(tags, occurredAt).map((t) => t.id);
}
