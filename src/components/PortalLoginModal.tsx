import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, Lock, Scale, Shield, X } from 'lucide-react';
import type { PortalRole, PortalSession } from '../types/case';

interface PortalLoginModalProps {
  role: PortalRole;
  configured: boolean;
  onSuccess: (session: PortalSession, nowConfigured: boolean) => void;
  onClose: () => void;
}

export const PortalLoginModal: React.FC<PortalLoginModalProps> = ({
  role,
  configured,
  onSuccess,
  onClose,
}) => {
  const defaultUsername = role === 'police' ? '100' : 'advocate';
  const [username, setUsername] = useState(defaultUsername);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setUsername(defaultUsername);
    setPassword('');
    setErrorMsg(null);
  }, [defaultUsername, role]);

  const isPolice = role === 'police';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setErrorMsg('Please enter both username and password.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const endpoint = configured ? '/api/portal/login' : '/api/portal/setup';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role,
          username: username.trim(),
          password,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Authentication failed.');
      }

      onSuccess(
        {
          token: data.token,
          role: data.role,
          username: data.username,
          displayName: data.displayName,
        },
        true
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to access portal.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="portal-login-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isPolice
                  ? 'bg-slate-900 text-white dark:bg-indigo-600'
                  : 'bg-indigo-600 text-white'
              }`}
            >
              {isPolice ? <Shield className="w-5 h-5" /> : <Scale className="w-5 h-5" />}
            </div>
            <div>
              <h2
                id="portal-login-title"
                className="text-base font-bold text-slate-900 dark:text-white font-display"
              >
                {isPolice ? 'Police Official Portal' : 'Lawyer / Advocate Portal'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isPolice
                  ? 'Station Dispatch & FIR Action Desk'
                  : 'Legal Counsel & Notice Drafting Desk'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close portal login"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4">
          {!configured && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                First-Run Portal Password Setup
              </div>
              <p className="leading-relaxed">
                No access password is configured yet on the server for{' '}
                <span className="font-mono font-semibold">{defaultUsername}</span>. Enter your
                chosen password below to activate and sign into this desk.
              </p>
            </div>
          )}

          <div>
            <label
              htmlFor="portal-username"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {isPolice ? 'Police Station ID / Username' : 'Advocate Username'}
            </label>
            <input
              id="portal-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              placeholder={defaultUsername}
            />
          </div>

          <div>
            <label
              htmlFor="portal-password"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {configured ? 'Access Password' : 'Create Portal Password'}
            </label>
            <div className="relative">
              <input
                id="portal-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={configured ? 'current-password' : 'new-password'}
                className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="Enter access password"
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs text-red-700 dark:text-red-300 font-medium">
              {errorMsg}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white rounded-lg shadow-sm transition-colors disabled:opacity-50 ${
                isPolice
                  ? 'bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500'
                  : 'bg-indigo-600 hover:bg-indigo-700 dark:hover:bg-indigo-500'
              }`}
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
              {configured ? 'Sign In to Desk' : 'Set Password & Enter'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
