'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export default function LoginPage() {
  const router = useRouter();
  const supabase = createClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setError('Грешен имейл или парола.');
      setLoading(false);
    } else {
      router.push('/');
      router.refresh();
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-zinc-950 p-4">
      <form
        onSubmit={handleLogin}
        className="w-full max-w-sm bg-zinc-900 border border-zinc-800 rounded-2xl p-6 space-y-4"
      >
        <h1 className="text-xl font-bold text-center text-white">Семеен Бюджет €</h1>
        {error && <p className="text-sm text-red-400 bg-red-950/50 p-2 rounded-lg">{error}</p>}
        <input
          type="email"
          required
          placeholder="Имейл"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded-xl bg-zinc-800 border border-zinc-700 px-3 py-2.5 text-white"
        />
        <input
          type="password"
          required
          placeholder="Парола"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-xl bg-zinc-800 border border-zinc-700 px-3 py-2.5 text-white"
        />
        <button
          disabled={loading}
          className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 py-2.5 font-semibold text-white disabled:opacity-50"
        >
          {loading ? 'Влизане...' : 'Вход'}
        </button>
      </form>
    </main>
  );
}
