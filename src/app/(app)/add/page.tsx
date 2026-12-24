'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Plus,
  CreditCard,
  Banknote,
  Ticket,
  Calendar,
  RotateCcw,
  Check,
  Tag as TagIcon,
  ArrowRightLeft,
  Split,
  Trash2,
  Camera,
  Loader2,
  AlertTriangle,
  FileText,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Account, Category, NoteSuggestion, Tag, fmtEur } from '@/lib/types';
import { DuplicateCandidate, findFuzzyDuplicate } from '@/lib/duplicates';
import { getAutoTagIdsForDate } from '@/lib/autoTag';
import {
  OfflineTxItem,
  enqueueOfflineEntry,
  generateClientUuid,
  isNetworkError,
  loadMetaCache,
  saveMetaCache,
} from '@/lib/offlineQueue';

function getLocalDateTimeValue() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function formatDateTimeBg(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('bg-BG', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

interface SplitRow {
  key: string;
  categoryId: string;
  amount: string;
  note: string;
}

export default function AddTransactionPage() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const splitCounterRef = useRef(3);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [householdId, setHouseholdId] = useState<string>('');
  const [cachedUserId, setCachedUserId] = useState<string | null>(null);
  const [txType, setTxType] = useState<'expense' | 'income' | 'transfer'>('expense');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [parentCatId, setParentCatId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const userTouchedTagsRef = useRef(false);
  const [newTagName, setNewTagName] = useState('');
  const [isRefund, setIsRefund] = useState(false);
  const [occurredAt, setOccurredAt] = useState('');

  // AI Quick-Add & Receipt Scanner състояние
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiBanner, setAiBanner] = useState<string | null>(null);

  // Split състояние
  const [isSplit, setIsSplit] = useState(false);
  const [splitRows, setSplitRows] = useState<SplitRow[]>([
    { key: 's-1', categoryId: '', amount: '', note: '' },
    { key: 's-2', categoryId: '', amount: '', note: '' },
  ]);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<{
    candidate: DuplicateCandidate;
    keepAdding: boolean;
  } | null>(null);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [suggestions, setSuggestions] = useState<NoteSuggestion[]>([]);

  // Автоматично избира активните проектни тагове за разходи (ръчен режим или по дати)
  useEffect(() => {
    if (userTouchedTagsRef.current) return;
    if (txType !== 'expense') {
      setSelectedTags([]);
      return;
    }
    if (tags.length === 0 || !occurredAt) return;
    setSelectedTags(getAutoTagIdsForDate(tags, occurredAt));
  }, [tags, occurredAt, txType]);

  useEffect(() => {
    let active = true;

    async function init() {
      await Promise.resolve();
      if (!active) return;

      setOccurredAt(getLocalDateTimeValue());

      // 1. Зареждаме незабавно от localStorage кеш (за работа и без интернет)
      const cached = loadMetaCache();
      if (cached) {
        if (cached.householdId) setHouseholdId(cached.householdId);
        if (cached.userId) setCachedUserId(cached.userId);
        if (cached.accounts.length > 0) {
          setAccounts(cached.accounts);
          setAccountId((prev) => prev || cached.accounts[0].id);
          if (cached.accounts[1]) setToAccountId((prev) => prev || cached.accounts[1].id);
        }
        if (cached.categories.length > 0) setCategories(cached.categories);
        if (cached.tags.length > 0) setTags(cached.tags);
        if (cached.suggestions.length > 0) setSuggestions(cached.suggestions);
      }

      // 2. Обновяваме от Supabase, ако сме онлайн
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      try {
        const [userRes, hhRes, accRes, catRes, tagRes, sugRes] = await Promise.all([
          supabase.auth.getUser(),
          supabase.from('households').select('id').limit(1).single(),
          supabase.from('accounts').select('*').eq('is_archived', false).order('sort_order'),
          supabase.from('categories').select('*').eq('is_archived', false).order('sort_order'),
          supabase.from('tags').select('*').eq('is_active', true).order('name'),
          supabase.from('note_suggestions').select('*').limit(500),
        ]);
        if (!active) return;

        const freshUserId = userRes.data.user?.id ?? cached?.userId ?? null;
        const freshHouseholdId = hhRes.data?.id ?? cached?.householdId ?? '';
        const freshAccounts = (accRes.data as Account[] | null) ?? cached?.accounts ?? [];
        const freshCategories = (catRes.data as Category[] | null) ?? cached?.categories ?? [];
        const freshTags = (tagRes.data as Tag[] | null) ?? cached?.tags ?? [];
        const freshSuggestions = (sugRes.data as NoteSuggestion[] | null) ?? cached?.suggestions ?? [];

        if (freshUserId) setCachedUserId(freshUserId);
        if (freshHouseholdId) setHouseholdId(freshHouseholdId);
        if (accRes.data) {
          setAccounts(freshAccounts);
          if (freshAccounts[0]) setAccountId((prev) => prev || freshAccounts[0].id);
          if (freshAccounts[1]) setToAccountId((prev) => prev || freshAccounts[1].id);
        }
        if (catRes.data) setCategories(freshCategories);
        if (tagRes.data) setTags(freshTags);
        if (sugRes.data) setSuggestions(freshSuggestions);

        if (freshHouseholdId && freshAccounts.length > 0) {
          saveMetaCache({
            householdId: freshHouseholdId,
            userId: freshUserId,
            accounts: freshAccounts,
            categories: freshCategories,
            tags: freshTags,
            suggestions: freshSuggestions,
          });
        }
      } catch {
        // При офлайн оставаме с кешираните данни
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [supabase]);

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const parentCategories = useMemo(
    () => categories.filter((c) => !c.parent_id && c.type === txType),
    [categories, txType]
  );

  const subCategories = useMemo(
    () => categories.filter((c) => c.parent_id === parentCatId),
    [categories, parentCatId]
  );

  const selectableSplitCategories = useMemo(() => {
    const res: { id: string; label: string }[] = [];
    for (const p of parentCategories) {
      const children = categories.filter((c) => c.parent_id === p.id);
      if (children.length === 0) {
        res.push({ id: p.id, label: `${p.icon} ${p.name}` });
      } else {
        for (const ch of children) {
          res.push({ id: ch.id, label: `${p.icon} ${p.name} → ${ch.name}` });
        }
      }
    }
    return res;
  }, [parentCategories, categories]);

  const filteredSuggestions = useMemo(() => {
    const q = note.trim().toLowerCase();
    if (q.length < 2 || txType === 'transfer') return [];
    return suggestions
      .filter((s) => s.type === txType && s.note.toLowerCase().includes(q))
      .slice(0, 6);
  }, [note, suggestions, txType]);

  const parsedReceiptTotal = parseFloat(amount.replace(',', '.')) || 0;
  const splitAllocated = splitRows.reduce((s, r) => s + (parseFloat(r.amount.replace(',', '.')) || 0), 0);
  const splitRemaining = Math.round((parsedReceiptTotal - splitAllocated) * 100) / 100;

  // Изпращане на текст или снимка към Gemini AI
  async function runAiParse(payload: { text?: string; imageBase64?: string; mimeType?: string }) {
    setAiLoading(true);
    setErrorMsg(null);
    setAiBanner(null);

    try {
      const catContext = categories.map((c) => {
        const p = c.parent_id ? catById.get(c.parent_id) : null;
        return { id: c.id, name: p ? `${p.name} > ${c.name}` : c.name, type: c.type };
      });
      const historyHints = suggestions.slice(0, 40).map((s) => ({
        note: s.note,
        category_id: s.category_id,
      }));

      const res = await fetch('/api/ai/parse-receipt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          categories: catContext,
          accounts: accounts.map((a) => ({ id: a.id, name: a.name })),
          tags: tags.map((t) => ({ id: t.id, name: t.name })),
          historyHints,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI не успя да разпознае записа.');

      if (data.type === 'income' || data.type === 'expense') setTxType(data.type);
      if (data.total_eur) setAmount(String(Number(data.total_eur).toFixed(2)));
      if (data.merchant_or_note) setNote(data.merchant_or_note);
      if (data.account_id && accounts.some((a) => a.id === data.account_id)) {
        setAccountId(data.account_id);
      }
      if (data.occurred_at && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(data.occurred_at)) {
        setOccurredAt(data.occurred_at.slice(0, 16));
      }
      if (Array.isArray(data.tag_ids) && data.tag_ids.length > 0) {
        const validTagIds = data.tag_ids.filter((id: string) => tags.some((t) => t.id === id));
        if (validTagIds.length > 0) setSelectedTags(validTagIds);
      }

      // Auto-Split, ако AI е върнал 2+ категории
      if (Array.isArray(data.splits) && data.splits.length >= 2) {
        setIsSplit(true);
        setSplitRows(
          data.splits.map((sp: { category_id?: string; amount_eur?: number; note?: string }) => ({
            key: `s-${splitCounterRef.current++}`,
            categoryId: sp.category_id && catById.has(sp.category_id) ? sp.category_id : '',
            amount: sp.amount_eur != null ? Number(sp.amount_eur).toFixed(2) : '',
            note: sp.note ?? '',
          }))
        );
      } else if (data.category_id && catById.has(data.category_id)) {
        setIsSplit(false);
        const cat = catById.get(data.category_id)!;
        setParentCatId(cat.parent_id ?? cat.id);
        setCategoryId(cat.id);
      }

      setAiBanner(data.confidence_note || 'AI попълни формата — провери и натисни Запази.');
      setAiInput('');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Грешка при AI разпознаване.');
    } finally {
      setAiLoading(false);
    }
  }

  function handleReceiptFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      runAiParse({ imageBase64: base64, mimeType: file.type || 'image/jpeg' });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  function applySuggestion(s: NoteSuggestion) {
    setNote(s.note);
    setShowSuggestions(false);
    if (s.account_id) setAccountId(s.account_id);
    if (s.category_id && !isSplit) {
      const cat = catById.get(s.category_id);
      if (cat) {
        setParentCatId(cat.parent_id ?? cat.id);
        setCategoryId(cat.id);
      }
    }
  }

  function selectParent(cat: Category) {
    setParentCatId(cat.id);
    const children = categories.filter((c) => c.parent_id === cat.id);
    setCategoryId(children.length > 0 ? children[0].id : cat.id);
  }

  function updateSplitRow(key: string, patch: Partial<SplitRow>) {
    setSplitRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function addSplitRow() {
    const k = `s-${splitCounterRef.current++}`;
    setSplitRows((prev) => [...prev, { key: k, categoryId: '', amount: '', note: '' }]);
  }

  function removeSplitRow(key: string) {
    if (splitRows.length <= 2) return;
    setSplitRows((prev) => prev.filter((r) => r.key !== key));
  }

  async function handleAddTag() {
    const clean = newTagName.trim().replace(/^#/, '');
    if (!clean || !householdId) return;

    const existing = tags.find((t) => t.name.toLowerCase() === clean.toLowerCase());
    if (existing) {
      if (!selectedTags.includes(existing.id)) setSelectedTags((prev) => [...prev, existing.id]);
      setNewTagName('');
      return;
    }

    const { data, error } = await supabase
      .from('tags')
      .insert({ household_id: householdId, name: clean, tag_type: 'project', color: '#8b5cf6' })
      .select()
      .single();

    if (!error && data) {
      setTags((prev) => [...prev, data as Tag]);
      setSelectedTags((prev) => [...prev, data.id]);
      setNewTagName('');
    }
  }

  function resetFormAfterSave(toastText: string, resetSplits: boolean) {
    setAmount('');
    setNote('');
    setIsRefund(false);
    setAiBanner(null);
    setDuplicateWarning(null);
    if (resetSplits) {
      setSplitRows([
        { key: `s-${splitCounterRef.current++}`, categoryId: '', amount: '', note: '' },
        { key: `s-${splitCounterRef.current++}`, categoryId: '', amount: '', note: '' },
      ]);
    }
    const nextOccurred = getLocalDateTimeValue();
    setOccurredAt(nextOccurred);
    userTouchedTagsRef.current = false;
    setSelectedTags(txType === 'expense' ? getAutoTagIdsForDate(tags, nextOccurred) : []);
    setSavedToast(toastText);
    setTimeout(() => setSavedToast(null), 3200);
  }

  async function saveTransaction(keepAdding: boolean, bypassDuplicateCheck = false) {
    setErrorMsg(null);
    if (!bypassDuplicateCheck) {
      setDuplicateWarning(null);
    }

    if (!householdId || !accountId) {
      setErrorMsg('Избери сметка.');
      return;
    }

    const occurredIso = occurredAt ? new Date(occurredAt).toISOString() : new Date().toISOString();
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;

    let userId: string | null = cachedUserId;
    if (isOnline && !userId) {
      try {
        const { data: userRes } = await supabase.auth.getUser();
        userId = userRes.user?.id ?? null;
      } catch {
        // Оставаме с кеширания userId при network проблем
      }
    }

    // Изграждаме редовете за запис (Split или единична транзакция) с уникален client_tx_id
    let txItems: OfflineTxItem[] = [];
    let duplicateCheckAmount = 0;

    if (isSplit && txType !== 'transfer') {
      const validRows = splitRows
        .map((r) => ({ ...r, val: parseFloat(r.amount.replace(',', '.')) }))
        .filter((r) => r.val > 0 || r.categoryId);

      if (validRows.length < 2) {
        setErrorMsg('При разделяне попълни поне 2 реда с категория и сума.');
        return;
      }
      if (validRows.some((r) => !r.categoryId || isNaN(r.val) || r.val <= 0)) {
        setErrorMsg('Всеки ред от разделянето трябва да има избрана категория и сума по-голяма от 0.');
        return;
      }
      if (parsedReceiptTotal > 0 && Math.abs(splitRemaining) >= 0.01) {
        setErrorMsg(
          `Сумата на редовете (${fmtEur(splitAllocated)}) се различава от общата бележка (${fmtEur(
            parsedReceiptTotal
          )}) с ${fmtEur(Math.abs(splitRemaining))}.`
        );
        return;
      }

      const groupId = generateClientUuid();
      const baseNote = note.trim();

      txItems = validRows.map((r) => {
        const lineNote = r.note.trim();
        const combinedNote =
          baseNote && lineNote ? `${baseNote} — ${lineNote}` : lineNote || baseNote || null;
        const amt = txType === 'expense' && isRefund ? -Math.abs(r.val) : Math.abs(r.val);

        return {
          client_tx_id: generateClientUuid(),
          household_id: householdId,
          occurred_at: occurredIso,
          type: txType,
          amount_eur: Math.round(amt * 100) / 100,
          account_id: accountId,
          to_account_id: null,
          category_id: r.categoryId,
          note: combinedNote,
          is_refund: txType === 'expense' && isRefund,
          split_group_id: groupId,
          created_by: userId,
        };
      });

      const sumTotal = validRows.reduce((s, r) => s + r.val, 0);
      duplicateCheckAmount = txType === 'expense' && isRefund ? -Math.abs(sumTotal) : Math.abs(sumTotal);
    } else {
      const parsed = parseFloat(amount.replace(',', '.'));
      if (!parsed || parsed <= 0) {
        setErrorMsg('Въведи валидна сума по-голяма от 0.');
        return;
      }
      if (txType === 'transfer' && accountId === toAccountId) {
        setErrorMsg('Изходната и целевата сметка трябва да са различни.');
        return;
      }
      if (txType !== 'transfer' && !categoryId) {
        setErrorMsg('Избери категория.');
        return;
      }

      const finalAmount = txType === 'expense' && isRefund ? -Math.abs(parsed) : Math.abs(parsed);
      duplicateCheckAmount = Math.round(finalAmount * 100) / 100;

      txItems = [
        {
          client_tx_id: generateClientUuid(),
          household_id: householdId,
          occurred_at: occurredIso,
          type: txType,
          amount_eur: duplicateCheckAmount,
          account_id: accountId,
          to_account_id: txType === 'transfer' ? toAccountId : null,
          category_id: txType === 'transfer' ? null : categoryId,
          note: note.trim() || null,
          is_refund: txType === 'expense' && isRefund,
          split_group_id: null,
          created_by: userId,
        },
      ];
    }

    const tagsToAttach = txType === 'transfer' ? [] : selectedTags;

    // Ако сме офлайн -> записваме директно в локалната офлайн опашка
    if (!isOnline) {
      enqueueOfflineEntry({ items: txItems, tagIds: tagsToAttach });
      resetFormAfterSave('Записано офлайн — ще се синхронизира при интернет!', isSplit);
      return;
    }

    setSaving(true);

    // Fuzzy проверка за вероятен дубликат преди запис (освен ако потребителят не е натиснал „Запиши въпреки това“)
    if (!bypassDuplicateCheck) {
      try {
        let candidate = await findFuzzyDuplicate(supabase, {
          householdId,
          accountId,
          type: txType,
          amountEur: duplicateCheckAmount,
          occurredAt: occurredIso,
        });

        // При Split проверяваме и отделните редове, ако общата сума не съвпада
        if (!candidate && isSplit && txItems.length > 1) {
          for (const item of txItems) {
            candidate = await findFuzzyDuplicate(supabase, {
              householdId,
              accountId,
              type: item.type,
              amountEur: item.amount_eur,
              occurredAt: occurredIso,
            });
            if (candidate) break;
          }
        }

        if (candidate) {
          setDuplicateWarning({ candidate, keepAdding });
          setSaving(false);
          if (typeof window !== 'undefined') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
          return;
        }
      } catch (err) {
        if (isNetworkError(err)) {
          enqueueOfflineEntry({ items: txItems, tagIds: tagsToAttach });
          setSaving(false);
          resetFormAfterSave('Няма връзка — записано в офлайн опашката!', isSplit);
          return;
        }
      }
    }

    try {
      const { data: created, error } = await supabase
        .from('transactions')
        .insert(txItems)
        .select('id');

      if (error) {
        if (isNetworkError(error)) {
          enqueueOfflineEntry({ items: txItems, tagIds: tagsToAttach });
          setSaving(false);
          resetFormAfterSave('Няма връзка — записано в офлайн опашката!', isSplit);
          return;
        }
        setErrorMsg('Грешка при запис: ' + error.message);
        setSaving(false);
        return;
      }

      if (created && tagsToAttach.length > 0) {
        const tagLinks = created.flatMap((tx) =>
          tagsToAttach.map((tag_id) => ({ transaction_id: tx.id, tag_id }))
        );
        await supabase.from('transaction_tags').insert(tagLinks);
      }

      setSaving(false);
      setDuplicateWarning(null);
      if (keepAdding) {
        resetFormAfterSave('Записано!', isSplit);
      } else {
        router.push('/');
        router.refresh();
      }
    } catch (err) {
      if (isNetworkError(err)) {
        enqueueOfflineEntry({ items: txItems, tagIds: tagsToAttach });
        setSaving(false);
        resetFormAfterSave('Няма връзка — записано в офлайн опашката!', isSplit);
        return;
      }
      setErrorMsg('Грешка при запис: ' + (err instanceof Error ? err.message : 'Неизвестна грешка'));
      setSaving(false);
    }
  }

  function accountIcon(type: string) {
    if (type === 'cash') return <Banknote className="w-4 h-4 text-emerald-400" />;
    if (type === 'voucher') return <Ticket className="w-4 h-4 text-amber-400" />;
    return <CreditCard className="w-4 h-4 text-sky-400" />;
  }

  return (
    <div className="space-y-5 min-w-0">
      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            className="p-2.5 rounded-2xl bg-white/[0.04] border border-white/[0.08] text-zinc-400 hover:text-white transition shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-white truncate">Нова транзакция</h1>
            <p className="text-xs text-zinc-400">AI скенер на бележки, Split и умни подсказки</p>
          </div>
        </div>

        {savedToast && (
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
            <Check className="w-3.5 h-3.5 shrink-0" /> {savedToast}
          </div>
        )}
      </div>

      {/* AI QUICK-ADD & RECEIPT SCANNER (OCR + AUTO-SPLIT) */}
      <div className="rounded-3xl bg-gradient-to-r from-violet-500/[0.1] via-[#111524] to-emerald-500/[0.08] border border-violet-400/25 p-4 space-y-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleReceiptFile}
            className="hidden"
          />

          <button
            type="button"
            disabled={aiLoading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-violet-500 hover:bg-violet-400 text-white text-xs font-bold shrink-0 disabled:opacity-50 transition"
            title="Снимай или качи касова бележка"
          >
            {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
            <span>Бележка</span>
          </button>

          <input
            type="text"
            placeholder='Или опиши: "DM 85€: 40 храна, 30 деца, 15 дома" или "Лидл 48.50 карта Лъчо"...'
            value={aiInput}
            onChange={(e) => setAiInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (aiInput.trim()) runAiParse({ text: aiInput.trim() });
              }
            }}
            disabled={aiLoading}
            className="flex-1 min-w-0 rounded-2xl bg-black/35 border border-white/[0.1] px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 outline-none focus:border-violet-400"
          />

          <button
            type="button"
            disabled={aiLoading || !aiInput.trim()}
            onClick={() => runAiParse({ text: aiInput.trim() })}
            className="inline-flex items-center gap-1 px-3.5 py-2.5 rounded-2xl bg-white/[0.08] hover:bg-white/[0.15] text-white text-xs font-semibold shrink-0 disabled:opacity-40 transition"
          >
            <span className="hidden sm:inline">AI Попълни</span>
            <span className="sm:hidden">OK</span>
          </button>
        </div>

        {aiBanner && (
          <p className="text-xs text-emerald-300 flex items-center gap-1.5 pl-1">
            <Check className="w-3.5 h-3.5 shrink-0" />
            {aiBanner}
          </p>
        )}
      </div>

      {/* ПРЕДУПРЕЖДЕНИЕ ЗА ВЕРОЯТЕН ДУБЛИКАТ */}
      {duplicateWarning && (
        <div className="rounded-3xl bg-amber-500/15 border border-amber-400/45 p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <p className="text-sm font-bold text-amber-200">
                Открит е вероятен дубликат!
              </p>
              <p className="text-xs text-zinc-200 leading-relaxed break-words">
                Вече има подобна транзакция по тази сметка (в рамките на ±0.02 € и ±2 дни):
              </p>
              <div className="rounded-2xl bg-black/30 border border-amber-400/25 px-3 py-2 text-xs text-zinc-100 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-bold text-amber-200 tabular-nums">
                  {fmtEur(Number(duplicateWarning.candidate.amount_eur))}
                </span>
                <span>• {duplicateWarning.candidate.note || 'Без бележка'}</span>
                <span className="text-zinc-300">
                  • {formatDateTimeBg(duplicateWarning.candidate.occurred_at)}
                </span>
                {accById.get(duplicateWarning.candidate.account_id) && (
                  <span className="text-zinc-400">
                    • {accById.get(duplicateWarning.candidate.account_id)!.name}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setDuplicateWarning(null)}
              className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-zinc-200 text-xs font-semibold transition"
            >
              Откажи
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => saveTransaction(duplicateWarning.keepAdding, true)}
              className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold transition disabled:opacity-50"
            >
              {saving ? 'Записване...' : 'Запиши въпреки това'}
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-sm text-rose-300">
          {errorMsg}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveTransaction(false);
        }}
        className="grid grid-cols-1 lg:grid-cols-12 gap-5"
      >
        {/* ЛЯВА КОЛОНА */}
        <div className="lg:col-span-7 space-y-5">
          <div className="rounded-3xl bg-gradient-to-br from-[#131826] via-[#0e121d] to-[#0a0d14] border border-white/[0.08] p-6 space-y-5">
            <div className="grid grid-cols-3 bg-white/[0.04] p-1 rounded-2xl border border-white/[0.06]">
              {(
                [
                  { id: 'expense', label: 'Разход', active: 'bg-rose-500 text-white shadow-lg shadow-rose-500/25' },
                  { id: 'income', label: 'Приход', active: 'bg-emerald-500 text-zinc-950 shadow-lg shadow-emerald-500/25' },
                  { id: 'transfer', label: 'Прехвърляне', active: 'bg-sky-500 text-zinc-950 shadow-lg shadow-sky-500/25' },
                ] as const
              ).map((t) => (
                <button
                  type="button"
                  key={t.id}
                  onClick={() => {
                    setTxType(t.id);
                    setParentCatId('');
                    setCategoryId('');
                    if (t.id === 'transfer') setIsSplit(false);
                    setErrorMsg(null);
                  }}
                  className={`py-2.5 rounded-xl text-sm font-semibold transition ${
                    txType === t.id ? t.active : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-baseline gap-3 border-b border-white/[0.08] pb-3">
              <span className="text-3xl font-bold text-zinc-500">€</span>
              <input
                type="text"
                inputMode="decimal"
                autoFocus
                placeholder={isSplit ? 'Общо по бележка (по избор)' : '0.00'}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full bg-transparent text-4xl sm:text-5xl font-bold tracking-tight text-white tabular-nums outline-none placeholder:text-zinc-700 placeholder:text-2xl"
              />
            </div>

            <div className="relative">
              <div className="relative">
                <FileText className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder={isSplit ? 'Търговец / Обща бележка (напр. DM, Lidl...)' : 'Бележка (напр. Лидл, Вода, Гориво...)'}
                  value={note}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                  onChange={(e) => {
                    setNote(e.target.value);
                    setShowSuggestions(true);
                  }}
                  className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.08] pl-10 pr-4 py-3 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-emerald-500/60 transition"
                />
              </div>

              {showSuggestions && filteredSuggestions.length > 0 && (
                <div className="absolute inset-x-0 top-13 bg-[#141824] border border-white/[0.12] rounded-2xl shadow-2xl shadow-black/70 z-30 overflow-hidden divide-y divide-white/[0.05]">
                  {filteredSuggestions.map((s) => {
                    const cat = s.category_id ? catById.get(s.category_id) : undefined;
                    const parent = cat?.parent_id ? catById.get(cat.parent_id) : cat;
                    return (
                      <button
                        type="button"
                        key={`${s.note}-${s.category_id}`}
                        onMouseDown={() => applySuggestion(s)}
                        className="w-full text-left px-4 py-2.5 text-sm hover:bg-white/[0.06] flex items-center justify-between gap-2 transition"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-zinc-100 font-medium truncate">{s.note}</span>
                          {cat && (
                            <span className="text-xs text-zinc-400 truncate">
                              • {parent?.icon} {cat.name}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-zinc-500 shrink-0">{s.freq}x</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {txType !== 'transfer' && (
            <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="text-sm font-semibold text-white">
                  {isSplit ? 'Разделяне по категории (Split)' : 'Категория'}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setIsSplit((v) => !v);
                    setErrorMsg(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                    isSplit
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                      : 'bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:text-white'
                  }`}
                >
                  <Split className="w-3.5 h-3.5" />
                  {isSplit ? 'Върни 1 категория' : 'Раздели (Split)'}
                </button>
              </div>

              {isSplit ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs rounded-2xl bg-white/[0.03] border border-white/[0.06] px-3.5 py-2.5">
                    <span className="text-zinc-400">
                      Разпределени: <strong className="text-white tabular-nums">{fmtEur(splitAllocated)}</strong>
                    </span>
                    {parsedReceiptTotal > 0 && (
                      <span
                        className={`font-semibold tabular-nums ${
                          Math.abs(splitRemaining) < 0.01
                            ? 'text-emerald-400'
                            : splitRemaining > 0
                            ? 'text-amber-300'
                            : 'text-rose-400'
                        }`}
                      >
                        {Math.abs(splitRemaining) < 0.01
                          ? 'Точно до цент ✓'
                          : splitRemaining > 0
                          ? `Остават: ${fmtEur(splitRemaining)}`
                          : `Надвишено с: ${fmtEur(Math.abs(splitRemaining))}`}
                      </span>
                    )}
                  </div>

                  {splitRows.map((row, idx) => (
                    <div
                      key={row.key}
                      className="rounded-2xl bg-white/[0.02] border border-white/[0.07] p-3 space-y-2"
                    >
                      <div className="grid grid-cols-12 gap-2">
                        <select
                          value={row.categoryId}
                          onChange={(e) => updateSplitRow(row.key, { categoryId: e.target.value })}
                          className="col-span-7 rounded-xl bg-[#12151f] border border-white/[0.08] px-2.5 py-2 text-xs text-white outline-none"
                        >
                          <option value="">Избери категория #{idx + 1}...</option>
                          {selectableSplitCategories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>

                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="Сума €"
                          value={row.amount}
                          onChange={(e) => updateSplitRow(row.key, { amount: e.target.value })}
                          className="col-span-4 rounded-xl bg-white/[0.05] border border-white/[0.08] px-2.5 py-2 text-xs font-bold text-white tabular-nums outline-none"
                        />

                        <button
                          type="button"
                          onClick={() => removeSplitRow(row.key)}
                          disabled={splitRows.length <= 2}
                          className="col-span-1 flex items-center justify-center rounded-xl text-zinc-500 hover:text-rose-400 disabled:opacity-30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="Подбележка (по избор, напр. Памперси)"
                          value={row.note}
                          onChange={(e) => updateSplitRow(row.key, { note: e.target.value })}
                          className="flex-1 rounded-xl bg-white/[0.03] border border-white/[0.06] px-2.5 py-1.5 text-[11px] text-zinc-200 outline-none"
                        />
                        {idx === splitRows.length - 1 && parsedReceiptTotal > 0 && splitRemaining > 0.01 && (
                          <button
                            type="button"
                            onClick={() => {
                              const curVal = parseFloat(row.amount.replace(',', '.')) || 0;
                              updateSplitRow(row.key, {
                                amount: (Math.round((curVal + splitRemaining) * 100) / 100).toFixed(2),
                              });
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-300 text-[11px] font-semibold shrink-0 hover:bg-emerald-500/25"
                          >
                            +{fmtEur(splitRemaining)}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={addSplitRow}
                    className="w-full py-2 rounded-xl border border-dashed border-white/[0.14] text-xs text-zinc-300 hover:text-white hover:border-white/[0.3] inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Добави още една категория
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {parentCategories.map((c) => {
                      const active = parentCatId === c.id;
                      return (
                        <button
                          type="button"
                          key={c.id}
                          onClick={() => selectParent(c)}
                          className={`px-3.5 py-2 rounded-2xl text-sm border flex items-center gap-2 transition ${
                            active
                              ? 'bg-white text-zinc-950 border-white font-semibold shadow-md'
                              : 'bg-white/[0.03] border-white/[0.07] text-zinc-300 hover:bg-white/[0.07]'
                          }`}
                        >
                          <span>{c.icon}</span>
                          <span>{c.name}</span>
                        </button>
                      );
                    })}
                  </div>

                  {subCategories.length > 0 && (
                    <div className="pt-3 border-t border-white/[0.06] space-y-2">
                      <p className="text-xs text-zinc-400">Подкатегория</p>
                      <div className="flex flex-wrap gap-2">
                        {subCategories.map((sc) => {
                          const active = categoryId === sc.id;
                          return (
                            <button
                              type="button"
                              key={sc.id}
                              onClick={() => setCategoryId(sc.id)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                                active
                                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                                  : 'bg-white/[0.03] border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              {sc.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* ДЯСНА КОЛОНА */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-4">
            <h2 className="text-sm font-semibold text-white">
              {txType === 'transfer' ? 'От сметка' : 'Сметка'}
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {accounts.map((a) => {
                const active = accountId === a.id;
                return (
                  <button
                    type="button"
                    key={a.id}
                    onClick={() => setAccountId(a.id)}
                    className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition ${
                      active
                        ? 'bg-sky-500/15 border-sky-400/60 text-white'
                        : 'bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:bg-white/[0.05]'
                    }`}
                  >
                    {accountIcon(a.account_type)}
                    <span className="text-xs font-medium truncate">{a.name}</span>
                  </button>
                );
              })}
            </div>

            {txType === 'transfer' && (
              <div className="pt-3 border-t border-white/[0.06] space-y-3">
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Към сметка</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {accounts.map((a) => {
                    const active = toAccountId === a.id;
                    return (
                      <button
                        type="button"
                        key={a.id}
                        onClick={() => setToAccountId(a.id)}
                        className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition ${
                          active
                            ? 'bg-emerald-500/15 border-emerald-400/60 text-white'
                            : 'bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:bg-white/[0.05]'
                        }`}
                      >
                        {accountIcon(a.account_type)}
                        <span className="text-xs font-medium truncate">{a.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {txType !== 'transfer' && (
            <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-6 space-y-3">
              <div className="flex items-center gap-2">
                <TagIcon className="w-4 h-4 text-violet-400" />
                <h2 className="text-sm font-semibold text-white">Проекти и тагове</h2>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {tags.map((t) => {
                  const active = selectedTags.includes(t.id);
                  return (
                    <button
                      type="button"
                      key={t.id}
                      onClick={() => {
                        userTouchedTagsRef.current = true;
                        setSelectedTags((prev) =>
                          active ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                        );
                      }}
                      className={`px-3 py-1 rounded-full text-xs border transition ${
                        active
                          ? 'bg-violet-500/25 border-violet-400 text-violet-200 font-medium'
                          : 'bg-white/[0.03] border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      #{t.name}
                    </button>
                  );
                })}
              </div>

              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  placeholder="Нов таг (напр. Австрия2027)"
                  value={newTagName}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                  onChange={(e) => setNewTagName(e.target.value)}
                  className="flex-1 rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-violet-400/60"
                />
                <button
                  type="button"
                  onClick={handleAddTag}
                  className="px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white transition"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          <div className="rounded-3xl bg-white/[0.03] border border-white/[0.07] p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Calendar className="w-4 h-4" />
                <span>Дата и час</span>
              </div>
              <input
                type="datetime-local"
                value={occurredAt}
                onChange={(e) => setOccurredAt(e.target.value)}
                className="rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-1.5 text-xs text-zinc-200 outline-none"
              />
            </div>

            {txType === 'expense' && (
              <label className="flex items-center justify-between pt-2 border-t border-white/[0.06] cursor-pointer">
                <span className="flex items-center gap-2 text-xs text-zinc-300">
                  <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                  Възстановяване към категория (минус разход)
                </span>
                <input
                  type="checkbox"
                  checked={isRefund}
                  onChange={(e) => setIsRefund(e.target.checked)}
                  className="accent-amber-400 w-4 h-4"
                />
              </label>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="submit"
              disabled={saving}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-zinc-950 font-bold text-sm shadow-lg shadow-emerald-500/20 disabled:opacity-50 transition"
            >
              {saving ? 'Записване...' : isSplit ? 'Запази разделянето' : 'Запази'}
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => saveTransaction(true)}
              className="w-full py-3.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-white font-semibold text-sm disabled:opacity-50 transition"
            >
              Запази и нов
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
