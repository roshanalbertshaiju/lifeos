import { useState } from 'react';
import { ObsidianTile } from '@/components/ObsidianTile';
import { signInWithEmail, signUpWithEmail } from '@/lib/supabase';

export function AuthScreen() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email.trim(), password);
      } else {
        const res = await signUpWithEmail(email.trim(), password);
        if (!res.session) {
          setInfoMsg('Check your email for the confirmation link, then sign in.');
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="black-metal-canvas min-h-screen flex items-center justify-center p-4 relative">
      <div className="skylight-caustic" />
      <ObsidianTile variant="raised" className="w-full max-w-sm p-6 sm:p-7 space-y-5 relative z-10">
        {/* Brand Header */}
        <div className="space-y-2 text-center">
          <div className="flex justify-center">
            <span
              className="w-9 h-9 rounded-lg flex items-center justify-center"
              style={{
                background: 'var(--os-tile-raised)',
                border: '1px solid var(--os-border-strong)',
                boxShadow: 'var(--os-item-shadow)',
              }}
            >
              <span
                className="w-2 h-4 rounded-[2px] block"
                style={{ background: 'var(--os-signal)' }}
              />
            </span>
          </div>
          <h1 className="os-display text-xl" style={{ color: 'var(--os-ink)' }}>
            Daily OS
          </h1>
          <p className="text-xs" style={{ color: 'var(--os-ink-muted)' }}>
            Sign in to sync your habits, tasks, workouts &amp; insights.
          </p>
        </div>

        {/* Mode Toggle */}
        <div className="grid grid-cols-2 p-1 well text-xs gap-1">
          {(
            [
              ['signin', 'Sign In'],
              ['signup', 'Create Account'],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`os-snap py-1.5 rounded-[7px] cursor-pointer ${
                mode === m ? 'shadow-item font-medium' : ''
              }`}
              style={{
                background: mode === m ? 'var(--os-inset-active)' : 'transparent',
                color: mode === m ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                border: mode === m ? '1px solid var(--os-border-strong)' : '1px solid transparent',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div
            className="text-xs px-3 py-2 well"
            style={{ borderColor: 'var(--os-border-strong)', color: 'var(--os-ink)' }}
          >
            {errorMsg}
          </div>
        )}
        {infoMsg && (
          <div
            className="text-xs px-3 py-2 well"
            style={{ borderColor: 'var(--os-border-strong)', color: 'var(--os-ink-secondary)' }}
          >
            {infoMsg}
          </div>
        )}

        {/* Email & Password Form */}
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <label className="block space-y-1.5">
            <span className="os-mono text-[10px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-muted)' }}>
              Email
            </span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3 py-2.5 text-[13.5px] well well-interactive bg-transparent focus:outline-none placeholder:text-[var(--os-ink-dim)]"
              style={{ color: 'var(--os-ink)' }}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="os-mono text-[10px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-muted)' }}>
              Password
            </span>
            <input
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2.5 text-[13.5px] well well-interactive bg-transparent focus:outline-none placeholder:text-[var(--os-ink-dim)]"
              style={{ color: 'var(--os-ink)' }}
            />
          </label>

          <button
            type="submit"
            disabled={busy}
            className="os-snap chrome-btn w-full py-2.5 rounded-[10px] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
          >
            {busy ? 'Authenticating...' : mode === 'signin' ? 'Sign In' : 'Create Account'}
          </button>
        </form>
      </ObsidianTile>
    </div>
  );
}
