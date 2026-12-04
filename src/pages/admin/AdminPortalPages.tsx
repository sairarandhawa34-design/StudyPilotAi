import React, { useEffect, useState } from 'react';
import { Building2, Cpu, LifeBuoy, Plus, Search, UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { WorkspaceTab } from '../../components/WorkspaceLayout.tsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import type { OrganizationItem, SupportTicket } from '../../types/index.ts';

export function AdminPortalPages({
  activeTab,
  onNavigate,
}: {
  activeTab: WorkspaceTab;
  onNavigate?: (tab: WorkspaceTab) => void;
}) {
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
  const [organizations, setOrganizations] = useState<OrganizationItem[]>([]);
  const [reports, setReports] = useState<Array<{ id: number; post_title: string; post_body: string; subject: string; reason: string; status: string; reporter_name: string; author_name: string }>>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketFilter, setTicketFilter] = useState<'all' | 'open' | 'in_progress' | 'resolved'>('all');
  const [ticketDrafts, setTicketDrafts] = useState<Record<number, { status: 'open' | 'in_progress' | 'resolved'; adminReply: string }>>({});

  const [subs, setSubs] = useState<Array<{ user_id: number; full_name: string; email: string; role: string; plan_tier: string; doc_limit: number; ai_daily_limit: number }>>([]);
  const [monitoring, setMonitoring] = useState<{
    summary: { total_calls: number; successful_calls: number; fallback_calls: number; failed_calls: number; avg_latency_ms: number };
    telemetry: Array<{ id: number; operation: string; model_used: string; latency_ms: number; retry_count: number; fallback_used: number; status: string; error_message: string; created_at: string }>;
    auditLogs: Array<{ id: number; user_email: string; action: string; resource_type: string; created_at: string }>;
    settings: Array<{ key: string; value: string }>;
    aiStatus?: {
      configured?: boolean;
      activeProvider?: string;
      primaryModel?: string;
      fallbackModel?: string;
      embeddingModel?: string;
      providers?: Array<{ name: string; configured: boolean; model: string; fallbackModel?: string }>;
      cooldowns?: Array<{
        model: string;
        status: 'ready' | 'cooldown';
        retryAfterSeconds: number;
        limitType: string | null;
        reason: string | null;
      }>;
    };
  } | null>(null);

  // Organizations Create & Member forms
  const [orgName, setOrgName] = useState('');
  const [orgDomain, setOrgDomain] = useState('');
  const [orgCountry, setOrgCountry] = useState('International');
  const [orgSeats, setOrgSeats] = useState(100);
  const [memberInputs, setMemberInputs] = useState<Record<number, { email: string; role: 'student' | 'teacher' | 'org_admin'; classroomName: string }>>({});

  // Confirm modals
  const [courseToDelete, setCourseToDelete] = useState<{ id: number; title: string } | null>(null);
  const [reportToRemove, setReportToRemove] = useState<{ id: number; title: string } | null>(null);

  const [settingsForm, setSettingsForm] = useState({
    primaryAiModel: 'gemini-4-hydrogen',
    fallbackAiModel: 'gemini-3.1-flash-lite',
    maxUploadMb: '15',
    rateLimitRpm: '60',
  });
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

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
      } else if (activeTab === 'admin_organizations') {
        const res = await apiFetch<{ organizations: OrganizationItem[] }>('/api/admin/organizations');
        setOrganizations(res.organizations);
      } else if (activeTab === 'admin_moderation') {
        const res = await apiFetch<{ reports: typeof reports }>('/api/admin/moderation');
        setReports(res.reports);
      } else if (activeTab === 'admin_tickets') {
        const res = await apiFetch<{ tickets: SupportTicket[] }>('/api/admin/tickets');
        setTickets(res.tickets);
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
    if (busyKey) return;
    setErrorMsg('');
    setFeedback('');
    setBusyKey(`user_${id}`);
    try {
      await apiFetch(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !current }),
      });
      await loadSection();
      setFeedback('User status updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update user status.');
    } finally {
      setBusyKey(null);
    }
  };

  const changeUserRole = async (id: number, newRole: string) => {
    if (busyKey) return;
    setErrorMsg('');
    setFeedback('');
    setBusyKey(`role_${id}`);
    try {
      await apiFetch(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: newRole }),
      });
      await loadSection();
      setFeedback(`User role updated to ${newRole}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update user role.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleModeration = async (reportId: number, action: 'dismiss' | 'remove_post') => {
    if (busyKey) return;
    setErrorMsg('');
    setBusyKey(`mod_${reportId}`);
    try {
      await apiFetch(`/api/admin/moderation/${reportId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      setReportToRemove(null);
      await loadSection();
      setFeedback(`Moderation action (${action}) completed.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Moderation update failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteCourseConfirm = async () => {
    if (!courseToDelete || busyKey) return;
    setErrorMsg('');
    setBusyKey(`del_course_${courseToDelete.id}`);
    try {
      await apiFetch(`/api/admin/courses/${courseToDelete.id}`, { method: 'DELETE' });
      setCourseToDelete(null);
      await loadSection();
      setFeedback('Course removed.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete course.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgName.trim() || busyKey) return;
    setErrorMsg('');
    setBusyKey('create_org');
    try {
      await apiFetch('/api/admin/organizations', {
        method: 'POST',
        body: JSON.stringify({
          name: orgName.trim(),
          domain: orgDomain.trim(),
          country: orgCountry.trim() || 'International',
          seatLimit: orgSeats,
        }),
      });
      setOrgName('');
      setOrgDomain('');
      await loadSection();
      setFeedback('Organization tenant created.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create organization.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddOrgMember = async (orgId: number) => {
    const input = memberInputs[orgId];
    if (!input?.email.trim() || busyKey) return;
    setErrorMsg('');
    setBusyKey(`org_mem_${orgId}`);
    try {
      await apiFetch(`/api/admin/organizations/${orgId}/members`, {
        method: 'POST',
        body: JSON.stringify({
          email: input.email.trim(),
          role: input.role || 'student',
          classroomName: input.classroomName.trim() || 'General Cohort',
        }),
      });
      setMemberInputs({ ...memberInputs, [orgId]: { email: '', role: 'student', classroomName: '' } });
      await loadSection();
      setFeedback('Member added to organization classroom.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add organization member.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateTicket = async (ticket: SupportTicket) => {
    if (busyKey) return;
    const draft = ticketDrafts[ticket.id] || { status: ticket.status, adminReply: ticket.admin_reply || '' };
    setErrorMsg('');
    setBusyKey(`ticket_${ticket.id}`);
    try {
      await apiFetch(`/api/admin/tickets/${ticket.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: draft.status, adminReply: draft.adminReply }),
      });
      await loadSection();
      setFeedback(`Support ticket #${ticket.id} updated.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update ticket.');
    } finally {
      setBusyKey(null);
    }
  };

  const updatePlan = async (userId: number, planTier: string) => {
    if (busyKey) return;
    setErrorMsg('');
    setBusyKey(`sub_${userId}`);
    try {
      await apiFetch(`/api/admin/subscriptions/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ planTier }),
      });
      await loadSection();
      setFeedback('Subscription updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Subscription update failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyKey) return;
    setErrorMsg('');
    setBusyKey('settings');
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settingsForm),
      });
      await loadSection();
      setFeedback('Platform settings saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save platform settings.');
    } finally {
      setBusyKey(null);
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

  const visibleTickets = tickets.filter((t) => (ticketFilter === 'all' ? true : t.status === ticketFilter));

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
              { label: 'Total Users', value: overview.stats.totalUsers, tab: 'admin_users' as const },
              { label: 'Students / Teachers', value: `${overview.stats.totalStudents} / ${overview.stats.totalTeachers}`, tab: 'admin_users' as const },
              { label: 'Uploaded Documents', value: overview.stats.uploadedDocs, tab: 'admin_courses' as const },
              { label: 'AI Requests Logged', value: overview.stats.aiRequests, tab: 'admin_monitoring' as const },
            ].map((k) => (
              <button
                key={k.label}
                type="button"
                onClick={() => onNavigate?.(k.tab)}
                className="text-start p-5 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 transition-colors"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">{k.label}</div>
                <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">{k.value}</div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <button
              type="button"
              onClick={() => onNavigate?.('admin_monitoring')}
              className="text-start p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 transition-colors space-y-2"
            >
              <h2 className="text-base font-bold">Quiz Platform Statistics</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 tabular-nums">
                Total Attempts: {overview.quizStats.attempts} · Platform Average Score: {overview.quizStats.avg_score}%
              </p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.('admin_subscriptions')}
              className="text-start p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 transition-colors space-y-2"
            >
              <h2 className="text-base font-bold">Subscription Distribution</h2>
              <div className="flex flex-wrap gap-4 text-sm tabular-nums">
                {overview.subStats.map((s) => (
                  <div key={s.plan_tier} className="capitalize">
                    <span className="font-semibold">{s.plan_tier}:</span> {s.count}
                  </div>
                ))}
              </div>
            </button>
          </div>
        </div>
      )}

      {activeTab === 'admin_users' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">User Management</h1>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Filter by name, email, or role..."
                className="w-full ps-9 pe-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </div>
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
            {filteredUsers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No users match your search filter.</div>
            ) : (
              <table className="w-full text-start text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4">User</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Plan</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-end">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 px-4">
                        <div className="font-medium">{u.full_name}</div>
                        <div className="text-xs text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 capitalize text-xs font-semibold">
                        <select
                          aria-label={`Role for ${u.full_name}`}
                          value={u.role}
                          disabled={u.id === user?.id || Boolean(busyKey)}
                          onChange={(e) => void changeUserRole(u.id, e.target.value)}
                          className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 capitalize disabled:opacity-50"
                        >
                          <option value="student">student</option>
                          <option value="teacher">teacher</option>
                          <option value="admin">admin</option>
                        </select>
                      </td>
                      <td className="py-3 px-4 capitalize text-xs">{u.plan_tier}</td>
                      <td className="py-3 px-4 text-xs font-semibold">{u.is_active ? 'Active' : 'Suspended'}</td>
                      <td className="py-3 px-4 text-end">
                        <button
                          type="button"
                          disabled={u.id === user?.id || Boolean(busyKey)}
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
              <table className="w-full text-start text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Course</th>
                    <th className="py-3 px-4">Subject</th>
                    <th className="py-3 px-4">Instructor</th>
                    <th className="py-3 px-4 text-end">Students</th>
                    <th className="py-3 px-4 text-end">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {courses.map((c) => (
                    <tr key={c.id}>
                      <td className="py-3 px-4 font-medium">{c.code} · {c.title}</td>
                      <td className="py-3 px-4 text-xs">{c.subject}</td>
                      <td className="py-3 px-4 text-xs">{c.teacher_name}</td>
                      <td className="py-3 px-4 text-end font-mono tabular-nums">{c.student_count}</td>
                      <td className="py-3 px-4 text-end">
                        <button
                          type="button"
                          onClick={() => setCourseToDelete({ id: c.id, title: `${c.code} · ${c.title}` })}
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

      {activeTab === 'admin_organizations' && (
        <div className="space-y-6">
          <div className="flex items-center gap-2.5">
            <Building2 className="w-6 h-6 text-blue-600 dark:text-violet-400" />
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Organizations &amp; Classroom Cohorts</h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Provision institutional tenants, assign teachers/students by classroom cohort, and track seat usage.
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateOrg} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Create Organization Tenant</h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="Organization Name (e.g. Oxford Tech)"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                value={orgDomain}
                onChange={(e) => setOrgDomain(e.target.value)}
                placeholder="Domain (e.g. oxfordtech.edu)"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                value={orgCountry}
                onChange={(e) => setOrgCountry(e.target.value)}
                placeholder="Country"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  min={5}
                  max={10000}
                  value={orgSeats}
                  onChange={(e) => setOrgSeats(Number(e.target.value))}
                  className="w-24 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  title="Seat Limit"
                />
                <button
                  type="submit"
                  disabled={busyKey === 'create_org'}
                  className="sp-gradient-btn flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create
                </button>
              </div>
            </div>
          </form>

          <div className="space-y-4">
            {organizations.length === 0 ? (
              <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
                No institutional organizations configured yet.
              </div>
            ) : (
              organizations.map((org) => {
                const draft = memberInputs[org.id] || { email: '', role: 'student' as const, classroomName: '' };
                return (
                  <div key={org.id} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-base font-bold text-slate-900 dark:text-white">{org.name}</div>
                        <div className="text-xs text-slate-500">
                          {org.domain || 'No domain'} · {org.country} · {org.member_count ?? 0}/{org.seat_limit} seats · {org.course_count ?? 0} courses
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="email"
                        value={draft.email}
                        onChange={(e) => setMemberInputs({ ...memberInputs, [org.id]: { ...draft, email: e.target.value } })}
                        placeholder="User email address..."
                        className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <select
                        value={draft.role}
                        onChange={(e) =>
                          setMemberInputs({
                            ...memberInputs,
                            [org.id]: { ...draft, role: e.target.value as 'student' | 'teacher' | 'org_admin' },
                          })
                        }
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="student">Student</option>
                        <option value="teacher">Teacher</option>
                        <option value="org_admin">Org Admin</option>
                      </select>
                      <input
                        type="text"
                        value={draft.classroomName}
                        onChange={(e) =>
                          setMemberInputs({ ...memberInputs, [org.id]: { ...draft, classroomName: e.target.value } })
                        }
                        placeholder="Classroom Cohort (e.g. Fall 2026)"
                        className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        disabled={busyKey === `org_mem_${org.id}`}
                        onClick={() => void handleAddOrgMember(org.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Add Member
                      </button>
                    </div>

                    {org.members && org.members.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                        {org.members.map((m) => (
                          <div key={m.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                            <div className="font-semibold text-slate-900 dark:text-white">{m.full_name}</div>
                            <div className="text-slate-500 truncate">{m.email}</div>
                            <div className="text-[11px] font-medium text-blue-600 dark:text-blue-400 capitalize">
                              {m.role.replace('_', ' ')} · {m.classroom_name}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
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
                    onClick={() => setReportToRemove({ id: r.id, title: r.post_title })}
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

      {activeTab === 'admin_tickets' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <LifeBuoy className="w-6 h-6 text-blue-600 dark:text-violet-400" />
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Support Tickets Queue</h1>
            </div>
            <select
              value={ticketFilter}
              onChange={(e) => setTicketFilter(e.target.value as typeof ticketFilter)}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="all">All Statuses ({tickets.length})</option>
              <option value="open">Open</option>
              <option value="in_progress">In Progress</option>
              <option value="resolved">Resolved</option>
            </select>
          </div>

          {visibleTickets.length === 0 ? (
            <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
              No support tickets match the selected status filter.
            </div>
          ) : (
            <div className="space-y-3">
              {visibleTickets.map((t) => {
                const draft = ticketDrafts[t.id] || { status: t.status, adminReply: t.admin_reply || '' };
                return (
                  <div key={t.id} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-sm text-slate-900 dark:text-white">#{t.id} · {t.subject}</span>
                        <div className="text-slate-500">
                          {t.user_name} ({t.user_email} · {t.user_role}) · Category: {t.category}
                        </div>
                      </div>
                      <span className="font-mono text-slate-500">{t.created_at.slice(0, 16)}</span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-3 rounded-lg">
                      {t.message}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={draft.status}
                        onChange={(e) =>
                          setTicketDrafts({
                            ...ticketDrafts,
                            [t.id]: { ...draft, status: e.target.value as 'open' | 'in_progress' | 'resolved' },
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="open">Open</option>
                        <option value="in_progress">In Progress</option>
                        <option value="resolved">Resolved</option>
                      </select>
                      <input
                        type="text"
                        value={draft.adminReply}
                        onChange={(e) => setTicketDrafts({ ...ticketDrafts, [t.id]: { ...draft, adminReply: e.target.value } })}
                        placeholder="Write administrator resolution reply..."
                        className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        disabled={busyKey === `ticket_${t.id}`}
                        onClick={() => void handleUpdateTicket(t)}
                        className="sp-gradient-btn px-4 py-1.5 font-semibold rounded-lg disabled:opacity-50"
                      >
                        {busyKey === `ticket_${t.id}` ? 'Updating...' : 'Update Ticket'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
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
              <table className="w-full text-start text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4">User</th>
                    <th className="py-3 px-4">Current Tier</th>
                    <th className="py-3 px-4 text-end">Doc Limit</th>
                    <th className="py-3 px-4 text-end">AI Daily</th>
                    <th className="py-3 px-4 text-end">Assign Plan</th>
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
                      <td className="py-3 px-4 text-end font-mono tabular-nums">{s.doc_limit}</td>
                      <td className="py-3 px-4 text-end font-mono tabular-nums">{s.ai_daily_limit}</td>
                      <td className="py-3 px-4 text-end">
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
            System Monitoring &amp; Self-Healing AI Telemetry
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

          {monitoring.aiStatus && (() => {
            const activeCooldowns = (monitoring.aiStatus.cooldowns || []).filter((cd) => cd.status === 'cooldown');
            return (
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <Cpu className="w-4 h-4 text-blue-600 dark:text-violet-400" />
                  AI Provider Abstraction &amp; Active Cooldown Guard
                </div>
                <div className="flex flex-wrap gap-3 text-xs">
                  {monitoring.aiStatus.providers?.map((p) => (
                    <div
                      key={p.name}
                      className={`px-3 py-2 rounded-lg border ${
                        p.configured
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-500'
                      }`}
                    >
                      <span className="font-semibold capitalize">{p.name.replace('_', ' ')}</span>{' '}
                      <span className="font-mono text-[11px]">
                        ({p.model}
                        {p.fallbackModel ? ` → ${p.fallbackModel}` : ''})
                      </span>{' '}
                      — {p.configured ? 'Configured' : 'Not Configured'}
                    </div>
                  ))}
                </div>
                {activeCooldowns.length > 0 && (
                  <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 space-y-1">
                    <div className="font-semibold">Active Model Cooldowns:</div>
                    {activeCooldowns.map((cd) => (
                      <div key={cd.model} className="font-mono">
                        {cd.model} · retry in {cd.retryAfterSeconds}s ({cd.reason || cd.limitType || 'cooldown'})
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          <form onSubmit={saveSettings} className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="text-base font-bold">Platform &amp; Fallback AI Configuration</h2>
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
            <button
              type="submit"
              disabled={busyKey === 'settings'}
              className="sp-gradient-btn px-4 py-2 text-xs font-semibold disabled:opacity-50 rounded-lg"
            >
              {busyKey === 'settings' ? 'Saving...' : 'Save Configuration'}
            </button>
          </form>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 overflow-x-auto">
              <h2 className="text-sm font-bold">Recent AI Telemetry</h2>
              <table className="w-full text-start text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2">Operation</th>
                    <th className="py-2">Model</th>
                    <th className="py-2">Status</th>
                    <th className="py-2 text-end">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {monitoring.telemetry.slice(0, 12).map((t) => (
                    <tr key={t.id}>
                      <td className="py-2 font-medium">{t.operation}</td>
                      <td className="py-2 font-mono">{t.model_used}</td>
                      <td className="py-2 font-semibold">{t.status}</td>
                      <td className="py-2 text-end font-mono tabular-nums">{t.latency_ms}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 overflow-x-auto">
              <h2 className="text-sm font-bold">Security Audit Logs</h2>
              <table className="w-full text-start text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2">Action</th>
                    <th className="py-2">Actor</th>
                    <th className="py-2 text-end">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {monitoring.auditLogs.slice(0, 12).map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 font-mono">{a.action}</td>
                      <td className="py-2">{a.user_email || 'System'}</td>
                      <td className="py-2 text-end font-mono tabular-nums">{a.created_at.slice(0, 16)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(courseToDelete)}
        title="Delete Course?"
        message={courseToDelete ? `Permanently delete course "${courseToDelete.title}" and its enrollments?` : ''}
        confirmLabel="Delete Course"
        busy={busyKey !== null}
        onConfirm={() => void handleDeleteCourseConfirm()}
        onCancel={() => setCourseToDelete(null)}
      />

      <ConfirmDialog
        open={Boolean(reportToRemove)}
        title="Remove Reported Post?"
        message={reportToRemove ? `Permanently remove "${reportToRemove.title}" from the community forum?` : ''}
        confirmLabel="Remove Post"
        busy={busyKey !== null}
        onConfirm={() => reportToRemove && void handleModeration(reportToRemove.id, 'remove_post')}
        onCancel={() => setReportToRemove(null)}
      />
    </div>
  );
}
