import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import type { PublicPageId } from '../components/PublicLayout.tsx';
import type { User } from '../types/index.ts';

interface AuthPagesProps {
  mode: 'login' | 'register' | 'forgot';
  onNavigate: (page: PublicPageId) => void;
  onAuthSuccess: (user: User) => void;
}

export function AuthPages({ mode, onNavigate, onAuthSuccess }: AuthPagesProps) {
  const { setSession } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [institution, setInstitution] = useState('');
  const [role, setRole] = useState<'student' | 'teacher'>('student');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetStage, setResetStage] = useState<'request' | 'confirm'>('request');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    setError('');
    setSuccess('');
    setResetStage('request');
  }, [mode]);

  const handleLogin = async (loginEmail: string, loginPass: string) => {
    setError('');
    setSuccess('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail, password: loginPass }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sign in failed.');
      await setSession(data.token, data.user);
      onAuthSuccess(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, password, role, institution }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed.');
      await setSession(data.token, data.user);
      onAuthSuccess(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setLoading(true);
    try {
      if (resetStage === 'request') {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not request reset.');
        if (data.emailServiceConfigured) {
          setSuccess(data.message);
          setResetStage('confirm');
        } else {
          setError(data.message || 'Password reset email delivery is not configured in this environment.');
        }
      } else {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, resetCode, newPassword }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not reset password.');
        setSuccess(data.message);
        setResetCode('');
        setNewPassword('');
        setResetStage('request');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Main Form Card */}
      <div className="lg:col-span-7 p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400"
          >
            ← Back to Home
          </button>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            {mode === 'login' && 'Sign in to StudyPilot AI'}
            {mode === 'register' && 'Create your StudyPilot AI account'}
            {mode === 'forgot' && 'Reset your password'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {mode === 'login' && 'Access your lecture documents, AI assistant, quizzes, and analytics.'}
            {mode === 'register' && 'Choose your academic role to get started.'}
            {mode === 'forgot' && 'Request a verification code to set a new password.'}
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {success && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
            <div>{success}</div>
          </div>
        )}

        {mode === 'login' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleLogin(email, password);
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@university.edu"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Password</label>
                <button
                  type="button"
                  onClick={() => onNavigate('forgot')}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl sp-gradient-btn disabled:opacity-60"
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
            <p className="text-xs text-center text-slate-600 dark:text-slate-400">
              New to StudyPilot AI?{' '}
              <button type="button" onClick={() => onNavigate('register')} className="text-blue-600 dark:text-blue-400 font-semibold hover:underline">
                Create an account
              </button>
            </p>
          </form>
        )}

        {mode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-4">
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['student', 'teacher'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRole(r)}
                  className={`py-2 text-xs font-semibold rounded-md capitalize transition-colors ${
                    role === r
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {r} Account
                </button>
              ))}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Bilal Mahmood"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="bilal@university.edu"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">University / School</label>
              <input
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                placeholder="e.g. FAST-NUCES / College"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Password (8+ characters)</label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a strong password"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl sp-gradient-btn disabled:opacity-60"
            >
              {loading ? 'Creating Account...' : 'Create Account'}
            </button>
            <p className="text-xs text-center text-slate-600 dark:text-slate-400">
              Already registered?{' '}
              <button type="button" onClick={() => onNavigate('login')} className="text-blue-600 dark:text-blue-400 font-semibold hover:underline">
                Sign in here
              </button>
            </p>
          </form>
        )}

        {mode === 'forgot' && (
          <form onSubmit={handleForgotSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Account Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@university.edu"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            {resetStage === 'confirm' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Verification Code</label>
                  <input
                    type="text"
                    required
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="8-character code"
                    className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">New Password</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              </>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg"
            >
              {loading ? 'Processing...' : resetStage === 'request' ? 'Send Reset Code' : 'Update Password'}
            </button>
            <button
              type="button"
              onClick={() => {
                setError('');
                setSuccess('');
                setResetStage(resetStage === 'request' ? 'confirm' : 'request');
              }}
              className="w-full text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              {resetStage === 'request'
                ? 'Already have a reset verification code? Enter code'
                : 'Request a new verification code'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="w-full text-xs text-slate-600 dark:text-slate-400 hover:text-blue-600"
            >
              Back to Sign In
            </button>
          </form>
        )}
      </div>

      {/* Clearly Marked Demo Accounts Sidebar */}
      <div className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">Sample Demo Accounts</div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Explore Role Portals</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            These clearly identified demo accounts include realistic sample lectures, quiz records, courses, and telemetry so you can test every role immediately.
          </p>
        </div>

        <div className="space-y-3">
          {[
            {
              label: 'Demo Student (Aisha Khan)',
              email: 'student@studypilot.demo',
              desc: 'Includes 3 lecture docs, RAG chat, saved notes, weakness diagnostics (45% Normalization), flashcards & planner.',
            },
            {
              label: 'Demo Teacher (Dr. Sara Ahmed)',
              email: 'teacher@studypilot.demo',
              desc: 'Manage CS-301 & CS-302 courses, upload lecture materials, grade assignments & view enrolled students.',
            },
            {
              label: 'Demo Administrator',
              email: 'admin@studypilot.demo',
              desc: 'Platform statistics, user & course management, content moderation, subscriptions & AI monitoring.',
            },
          ].map((demo) => (
            <div key={demo.email} className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">{demo.label}</div>
              <p className="text-xs text-slate-600 dark:text-slate-400">{demo.desc}</p>
              <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                {demo.email} · StudyPilot123!
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleLogin(demo.email, 'StudyPilot123!')}
                className="w-full py-2 px-3 text-xs font-semibold text-blue-700 dark:text-violet-200 bg-violet-50 dark:bg-violet-950/60 hover:bg-violet-100 dark:hover:bg-violet-900/60 border border-violet-200 dark:border-violet-800 rounded-lg transition-colors"
              >
                Sign in as {demo.label.split(' ')[1]}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
