import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { WorkspaceTab } from '../../components/WorkspaceLayout.tsx';

export function AdminPortalPages({ activeTab }: { activeTab: WorkspaceTab }) {
  const { apiFetch, user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [userSearch, setUserSearch] = useState('');
  const [overview, setOverview] = useState<{
    stats: {
      totalUsers: number;
      totalStudents: number;
      totalTeachers: number;
      activeUsers: number;
      uploadedDocs: number;
      aiRequests: number;
    };
    quizStats: { attempts: number; avg_score: number };
    subStats: Array<{ plan_tier: string; count: number }>;
  } | null>(null);

  const [users, setUsers] = useState<Array<{ id: number; email: string; full_name: string; role: string; is_active: number; plan_tier: string }>>([]);
  const [courses, setCourses] = useState<Array<{ id: number; code: string; title: string; subject: string; teacher_name: string; student_count: number }>>([]);
  const [reports, setReports] = useState<Array<{ id: number; post_title: string; post_body: string; subject: string; reason: string; status: string; reporter_name: string; author_name: string }>>([]);
  const [subs, setSubs] = useState<Array<{ user_id: number; full_name: string; email: string; role: string; plan_tier: string; doc_limit: number; ai_daily_limit: number }>>([]);
  const [monitoring, setMonitoring] = useState<{
    summary: { total_calls: number; successful_calls: number; fallback_calls: number; failed_calls: number; avg_latency_ms: number };
    telemetry: Array<{ id: number; operation: string; model_used: string; latency_ms: number; retry_count: number; fallback_used: number; status: string; error_message: string; created_at: string }>;
    auditLogs: Array<{ id: number; user_email: string; action: string; resource_type: string; created_at: string }>;
    settings: Array<{ key: string; value: string }>;
  } | null>(null);

  const [settingsForm, setSettingsForm] = useState({
    primaryAiModel: 'gemini-4-hydrogen',
    fallbackAiModel: 'gemini-3.1-flash-lite',
    maxUploadMb: '15',
    rateLimitRpm: '60',
  });
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadSection = async () => {
    setLoading(true);
    setFeedback('');
    setErrorMsg('');
    try {
      if (activeTab === 'admin_dashboard') {
        setOverview(await apiFetch('/api/admin/overview'));
      } else if (activeTab === 'admin_users') {
        const res = await apiFetch<{ users: typeof users }>('/api/admin/users');
        setUsers(res.users);
      } else if (activeTab === 'admin_courses') {
        const res = await apiFetch<{ courses: typeof courses }>('/api/admin/courses');
        setCourses(res.courses);
      } else if (activeTab === 'admin_moderation') {
        const res = await apiFetch<{ reports: typeof reports }>('/api/admin/moderation');
        setReports(res.reports);
      } else if (activeTab === 'admin_subscriptions') {
        const res = await apiFetch<{ subscriptions: typeof subs }>('/api/admin/subscriptions');
        setSubs(res.subscriptions);
      } else if (activeTab === 'admin_monitoring') {
        const res = await apiFetch<NonNullable<typeof monitoring>>('/api/admin/monitoring');
        setMonitoring(res);
        const map = Object.fromEntries(res.settings.map((s) => [s.key, s.value]));
        setSettingsForm({
          primaryAiModel: map.primary_ai_model || 'gemini-4-hydrogen',
          fallbackAiModel: map.fallback_ai_model || 'gemini-3.1-flash-lite',
          maxUploadMb: map.max_upload_mb || '15',
          rateLimitRpm: map.rate_limit_rpm || '60',
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load admin section.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSection();
  }, [activeTab]);

  const toggleUserActive = async (id: number, current: number) => {
    setErrorMsg('');
    try {
      await apiFetch(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !current }),
      });
      await loadSection();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update user status.');
    }
  };

  const handleModeration = async (reportId: number, action: 'dismiss' | 'remove_post') => {
    setErrorMsg('');
    try {
      await apiFetch(`/api/admin/moderation/${reportId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      setFeedback(`Moderation action (${action}) completed.`);
      await loadSection();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Moderation update failed.');
    }
  };

  const updatePlan = async (userId: number, planTier: string) => {
    setErrorMsg('');
    try {
      await apiFetch(`/api/admin/subscriptions/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ planTier }),
      });
      setFeedback('Subscription updated.');
      await loadSection();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Subscription update failed.');
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settingsForm),
      });
      setFeedback('Platform settings saved.');
      await loadSection();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save platform settings.');
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-64 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      </div>
    );
  }

  const filteredUsers = users.filter((u) => {
    if (!userSearch.trim()) return true;
    const q = userSearch.toLowerCase();
    return (
      u.full_name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {activeTab === 'admin_dashboard' && overview && (
        <div className="space-y-6">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Administrator Dashboard</h1>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Total Users', value: overview.stats.totalUsers },
              { label: 'Students / Teachers', value: `${overview.stats.totalStudents} / ${overview.stats.totalTeachers}` },
              { label: 'Uploaded Documents', value: overview.stats.uploadedDocs },
              { label: 'AI Requests Logged', value: overview.stats.aiRequests },
            ].map((k) => (
              <div key={k.label} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500 dark:text-slate-400">{k.label}</div>
                <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">{k.value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <h2 className="text-base font-bold">Quiz Platform Statistics</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 tabular-nums">
                Total Attempts: {overview.quizStats.attempts} · Platform Average Score: {overview.quizStats.avg_score}%
              </p>
            </div>
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <h2 className="text-base font-bold">Subscription Distribution</h2>
              <div className="flex flex-wrap gap-4 text-sm tabular-nums">
                {overview.subStats.map((s) => (
                  <div key={s.plan_tier} className="capitalize">
                    <span className="font-semibold">{s.plan_tier}:</span> {s.count}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'admin_users' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">User Management</h1>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Filter by name, email, or role..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </div>
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
            {filteredUsers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No users match your search filter.</div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4">User</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Plan</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 px-4">
                        <div className="font-medium">{u.full_name}</div>
                        <div className="text-xs text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 capitalize text-xs font-semibold">{u.role}</td>
                      <td className="py-3 px-4 capitalize text-xs">{u.plan_tier}</td>
                      <td className="py-3 px-4 text-xs font-semibold">{u.is_active ? 'Active' : 'Suspended'}</td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={u.id === user?.id}
                          title={u.id === user?.id ? 'You cannot suspend your own administrator account' : undefined}
                          onClick={() => void toggleUserActive(u.id, u.is_active)}
                          className="px-3 py-1 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {u.is_active ? 'Suspend' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === 'admin_courses' && (
        <div className="space-y-4">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Course Management</h1>
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
            {courses.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No courses created on the platform yet.</div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Course</th>
                    <th className="py-3 px-4">Subject</th>
                    <th className="py-3 px-4">Instructor</th>
                    <th className="py-3 px-4 text-right">Students</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {courses.map((c) => (
                    <tr key={c.id}>
                      <td className="py-3 px-4 font-medium">{c.code} · {c.title}</td>
                      <td className="py-3 px-4 text-xs">{c.subject}</td>
                      <td className="py-3 px-4 text-xs">{c.teacher_name}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{c.student_count}</td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            setErrorMsg('');
                            try {
                              await apiFetch(`/api/admin/courses/${c.id}`, { method: 'DELETE' });
                              await loadSection();
                            } catch (err) {
                              setErrorMsg(err instanceof Error ? err.message : 'Failed to delete course.');
                            }
                          }}
                          className="px-3 py-1 text-xs font-semibold text-red-600 border border-red-200 dark:border-red-900 rounded-lg"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === 'admin_moderation' && (
        <div className="space-y-4">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Content Moderation</h1>
          {reports.length === 0 ? (
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-500">
              No community content reports pending review.
            </div>
          ) : (
            reports.map((r) => (
              <div key={r.id} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    Reported by {r.reporter_name} · Post by {r.author_name}
                  </span>
                  <span
                    className={`font-semibold capitalize ${
                      r.status === 'dismissed'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {r.status}
                  </span>
                </div>
                <div className="font-bold text-sm">{r.post_title}</div>
                <p className="text-xs text-slate-600 dark:text-slate-400">{r.post_body}</p>
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    disabled={r.status === 'dismissed'}
                    onClick={() => void handleModeration(r.id, 'dismiss')}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Dismiss Report
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleModeration(r.id, 'remove_post')}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white"
                  >
                    Remove Post
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === 'admin_subscriptions' && (
        <div className="space-y-4">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Subscription Management</h1>
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
            {subs.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No subscription records found.</div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4">User</th>
                    <th className="py-3 px-4">Current Tier</th>
                    <th className="py-3 px-4 text-right">Doc Limit</th>
                    <th className="py-3 px-4 text-right">AI Daily</th>
                    <th className="py-3 px-4 text-right">Assign Plan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {subs.map((s) => (
                    <tr key={s.user_id}>
                      <td className="py-3 px-4">
                        <div className="font-medium">{s.full_name}</div>
                        <div className="text-xs text-slate-500">{s.email}</div>
                      </td>
                      <td className="py-3 px-4 capitalize font-semibold text-xs">{s.plan_tier}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{s.doc_limit}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{s.ai_daily_limit}</td>
                      <td className="py-3 px-4 text-right">
                        <select
                          value={s.plan_tier}
                          onChange={(e) => void updatePlan(s.user_id, e.target.value)}
                          className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="free">Free</option>
                          <option value="premium">Premium</option>
                          <option value="institution">Institution</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === 'admin_monitoring' && monitoring && (
        <div className="space-y-6">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            System Monitoring & Self-Healing AI Telemetry
          </h1>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { label: 'Total AI Calls', value: monitoring.summary.total_calls },
              { label: 'Successful', value: monitoring.summary.successful_calls },
              { label: 'Fallback Recovered', value: monitoring.summary.fallback_calls },
              { label: 'Failed / Rate-Limited', value: monitoring.summary.failed_calls },
              { label: 'Avg Latency', value: `${monitoring.summary.avg_latency_ms} ms` },
            ].map((k) => (
              <div key={k.label} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">{k.label}</div>
                <div className="text-2xl font-bold tabular-nums mt-1">{k.value}</div>
              </div>
            ))}
          </div>

          <form onSubmit={saveSettings} className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="text-base font-bold">Platform & Fallback AI Configuration</h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Primary Model</label>
                <input
                  type="text"
                  value={settingsForm.primaryAiModel}
                  onChange={(e) => setSettingsForm({ ...settingsForm, primaryAiModel: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Fallback Model</label>
                <input
                  type="text"
                  value={settingsForm.fallbackAiModel}
                  onChange={(e) => setSettingsForm({ ...settingsForm, fallbackAiModel: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Max Upload (MB, 1–50)</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={settingsForm.maxUploadMb}
                  onChange={(e) => setSettingsForm({ ...settingsForm, maxUploadMb: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Rate Limit (RPM, 20–1000)</label>
                <input
                  type="number"
                  min={20}
                  max={1000}
                  value={settingsForm.rateLimitRpm}
                  onChange={(e) => setSettingsForm({ ...settingsForm, rateLimitRpm: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg">
              Save Configuration
            </button>
          </form>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 overflow-x-auto">
              <h2 className="text-sm font-bold">Recent AI Telemetry</h2>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2">Operation</th>
                    <th className="py-2">Model</th>
                    <th className="py-2">Status</th>
                    <th className="py-2 text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {monitoring.telemetry.slice(0, 12).map((t) => (
                    <tr key={t.id}>
                      <td className="py-2 font-medium">{t.operation}</td>
                      <td className="py-2 font-mono">{t.model_used}</td>
                      <td className="py-2 font-semibold">{t.status}</td>
                      <td className="py-2 text-right font-mono tabular-nums">{t.latency_ms}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 overflow-x-auto">
              <h2 className="text-sm font-bold">Security Audit Logs</h2>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2">Action</th>
                    <th className="py-2">Actor</th>
                    <th className="py-2 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {monitoring.auditLogs.slice(0, 12).map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 font-mono">{a.action}</td>
                      <td className="py-2">{a.user_email || 'System'}</td>
                      <td className="py-2 text-right font-mono tabular-nums">{a.created_at.slice(0, 16)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
