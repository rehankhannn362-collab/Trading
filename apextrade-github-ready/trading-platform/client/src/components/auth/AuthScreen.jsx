import React, { useState } from 'react';
import { Activity, TrendingUp } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';

export default function AuthScreen() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const isRegister = mode === 'register';

  const handleSubmit = async event => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (isRegister) await register({ email, password });
      else await login({ email, password });
    } catch (err) {
      setError(err.message || 'Unable to authenticate. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-dark-900 px-4 text-slate-100">
      <section className="w-full max-w-md rounded-2xl border border-dark-700 bg-dark-800 p-8 shadow-2xl">
        <div className="mb-8 flex flex-col items-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-trade-green text-dark-900">
            <TrendingUp className="h-7 w-7 stroke-[2.5]" />
          </div>
          <h1 className="text-xl font-bold tracking-widest text-white">APEX<span className="text-trade-green">TRADE</span></h1>
          <p className="mt-2 text-sm text-slate-400">
            {isRegister ? 'Create your demo trading account' : 'Sign in to your trading workspace'}
          </p>
        </div>

        <div className="mb-6 grid grid-cols-2 rounded-lg bg-dark-900 p-1">
          <button type="button" onClick={() => { setMode('login'); setError(''); }}
            className={`rounded-md py-2 text-sm font-medium ${!isRegister ? 'bg-dark-700 text-white' : 'text-slate-400'}`}>Sign in</button>
          <button type="button" onClick={() => { setMode('register'); setError(''); }}
            className={`rounded-md py-2 text-sm font-medium ${isRegister ? 'bg-dark-700 text-white' : 'text-slate-400'}`}>Create account</button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block text-xs font-medium text-slate-300">
            Email address
            <input type="email" autoComplete="email" required value={email}
              onChange={event => setEmail(event.target.value)}
              className="mt-2 w-full rounded-lg border border-dark-600 bg-dark-900 px-3 py-3 text-sm text-white outline-none focus:border-trade-green"
              placeholder="you@example.com" />
          </label>
          <label className="block text-xs font-medium text-slate-300">
            Password
            <input type="password" autoComplete={isRegister ? 'new-password' : 'current-password'}
              required minLength={isRegister ? 12 : undefined} maxLength={128} value={password}
              onChange={event => setPassword(event.target.value)}
              className="mt-2 w-full rounded-lg border border-dark-600 bg-dark-900 px-3 py-3 text-sm text-white outline-none focus:border-trade-green"
              placeholder={isRegister ? 'At least 12 characters' : 'Enter your password'} />
          </label>
          {error && <p role="alert" className="rounded-lg border border-trade-red/30 bg-trade-red/10 px-3 py-2 text-sm text-trade-red">{error}</p>}
          <button type="submit" disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-trade-green py-3 text-sm font-bold text-dark-900 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60">
            {loading && <Activity className="h-4 w-4 animate-spin" />}
            {loading ? 'Please wait…' : isRegister ? 'Create demo account' : 'Sign in'}
          </button>
        </form>
        <p className="mt-6 text-center text-[11px] leading-relaxed text-slate-500">
          ApexTrade is a simulated demo trading platform. No real funds or financial services are involved.
        </p>
      </section>
    </main>
  );
}
