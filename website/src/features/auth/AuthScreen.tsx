import { useState } from 'react';
import { ObsidianTile } from '@/components/ObsidianTile';
import { signInWithEmail, signInWithGoogle, signUpWithEmail } from '@/lib/supabase';

export function AuthScreen() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleGoogle = async () => {
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed');
      setBusy(false);
    }
  };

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

        {/* Google OAuth Button */}
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleGoogle()}
          className="os-snap chrome-btn w-full py-2.5 px-4 rounded-[10px] text-[13px] font-semibold cursor-pointer flex items-center justify-center gap-2.5 disabled:opacity-50"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.24-.93 2.29-1.98 3v2.49h3.2c1.87-1.72 2.95-4.26 2.95-7.27 0-.42-.04-.82-.26-1.2z"
            />
            <path
              fill="currentColor"
              d="M12.17 22c2.67 0 4.91-.88 6.55-2.43l-3.2-2.49c-.89.6-2.02.95-3.35.95-2.58 0-4.77-1.74-5.55-4.08H3.31v2.57A9.89 9.89 0 0 0 12.17 22z"
            />
            <path
              fill="currentColor"
              d="M6.62 13.95a5.94 5.94 0 0 1 0-3.9V7.48H3.31a9.9 9.9 0 0 0 0 9.04l3.31-2.57z"
            />
            <path
              fill="currentColor"
              d="M12.17 5.97c1.45 0 2.76.5 3.79 1.48l2.84-2.84C17.07 2.99 14.84 2 12.17 2a9.89 9.89 0 0 0-8.86 5.48l3.31 2.57c.78-2.34 2.97-4.08 5.55-4.08z"
            />
          </svg>
          <span>Continue with Google</span>
        </button>

        {/* Hairline Divider */}
        <div className="flex items-center gap-3">
          <div className="flex-1 h-px" style={{ background: 'var(--os-border)' }} />
          <span className="os-mono text-[10px] uppercase tracking-[0.12em]" style={{ color: 'var(--os-ink-dim)' }}>
            or email
          </span>
          <div className="flex-1 h-px" style={{ background: 'var(--os-border)' }} />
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
            className="os-snap shadow-item w-full py-2.5 text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            style={{
              background: 'var(--os-inset-active)',
              borderColor: 'var(--os-border-strong)',
              color: 'var(--os-ink)',
            }}
          >
            {busy ? 'Authenticating...' : mode === 'signin' ? 'Sign In with Email' : 'Create Account'}
          </button>
        </form>
      </ObsidianTile>
    </div>
  );
}
