import React, { useEffect, useRef, useState } from 'react';
import {
  CreditCard,
  Download,
  Flag,
  LifeBuoy,
  MessageCircle,
  Pencil,
  Receipt,
  Search,
  Shield,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useI18n, type SupportedCurrency, type SupportedLanguage } from '../../context/I18nContext.tsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { UNIVERSAL_SUBJECTS } from '../../constants/subjects.ts';
import type { PlanCatalogItem, SupportTicket } from '../../types/index.ts';

interface CommunityPost {
  id: number;
  subject: string;
  title: string;
  body: string;
  resource_link: string;
  likes_count: number;
  liked_by_me?: boolean;
  author_name: string;
  author_role: string;
  created_at: string;
  comments: Array<{
    id: number;
    body: string;
    author_name: string;
    author_role: string;
    created_at: string;
  }>;
}

interface BillingOverview {
  gatewayConfigured: boolean;
  currency: SupportedCurrency;
  catalog: PlanCatalogItem[];
  usage: {
    docsUsed: number;
    docLimit: number;
    aiUsedToday: number;
    aiDailyLimit: number;
  };
  payments: Array<{
    id: number;
    invoice_number?: string;
    plan_tier: string;
    amount_cents: number;
    currency: string;
    gateway_status: string;
    created_at: string;
  }>;
}

const TIMEZONE_OPTIONS = [
  'UTC',
  'Asia/Karachi',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
];

export function CommunityPage() {
  const { apiFetch } = useAuth();
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [subjectFilter, setSubjectFilter] = useState('All Subjects');
  const [searchQuery, setSearchQuery] = useState('');

  const [subject, setSubject] = useState('General');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [resourceLink, setResourceLink] = useState('');
  const replyInputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const [replyMap, setReplyMap] = useState<Record<number, string>>({});
  const [replyingPostId, setReplyingPostId] = useState<number | null>(null);
  const [posting, setPosting] = useState(false);
  const [feedback, setFeedback] = useState('');

  const loadPosts = async () => {
    try {
      const q = subjectFilter !== 'All Subjects' ? `?subject=${encodeURIComponent(subjectFilter)}` : '';
      const res = await apiFetch<{ posts: CommunityPost[] }>(`/api/community/posts${q}`);
      setPosts(res.posts);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to load community posts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPosts();
  }, [subjectFilter]);

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    setFeedback('');
    setPosting(true);
    try {
      await apiFetch('/api/community/posts', {
        method: 'POST',
        body: JSON.stringify({ subject, title: title.trim(), body: body.trim(), resourceLink }),
      });
      setTitle('');
      setBody('');
      setResourceLink('');
      await loadPosts();
      setFeedback('Discussion post published.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to create post.');
    } finally {
      setPosting(false);
    }
  };

  const handleReply = async (postId: number) => {
    const text = replyMap[postId]?.trim();
    if (!text) return;
    setFeedback('');
    setReplyingPostId(postId);
    try {
      await apiFetch(`/api/community/posts/${postId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: text }),
      });
      setReplyMap((prev) => ({ ...prev, [postId]: '' }));
      await loadPosts();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to post reply.');
    } finally {
      setReplyingPostId(null);
    }
  };

  const handleLike = async (postId: number) => {
    setFeedback('');
    try {
      await apiFetch(`/api/community/posts/${postId}/like`, { method: 'POST' });
      await loadPosts();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to like post.');
    }
  };

  const handleReport = async (postId: number) => {
    setFeedback('');
    try {
      const res = await apiFetch<{ message: string }>(`/api/community/posts/${postId}/report`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Flagged by community member for review' }),
      });
      setFeedback(res.message);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to submit report.');
    }
  };

  const subjects = [
    'All Subjects',
    ...Array.from(new Set([...UNIVERSAL_SUBJECTS, ...posts.map((p) => p.subject)])),
  ];
  const visiblePosts = posts.filter((p) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      p.title.toLowerCase().includes(q) ||
      p.body.toLowerCase().includes(q) ||
      p.subject.toLowerCase().includes(q) ||
      p.author_name.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Learning Community</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Subject-based discussion groups for peer Q&amp;A and shared study resources.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search discussions..."
              className="ps-9 pe-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            {subjects.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900 text-xs text-blue-700 dark:text-blue-300">
          {feedback}
        </div>
      )}

      {/* New Post Form */}
      <form
        onSubmit={handleCreatePost}
        className="p-6 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 space-y-3"
      >
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">Start a Discussion or Share a Resource</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            list="community-universal-subjects"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <datalist id="community-universal-subjects">
            {UNIVERSAL_SUBJECTS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Question or topic title"
            className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>
        <textarea
          rows={3}
          required
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Explain your question or share helpful revision tips..."
          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            type="url"
            value={resourceLink}
            onChange={(e) => setResourceLink(e.target.value)}
            placeholder="Optional resource link (https://...)"
            className="flex-1 min-w-[220px] px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={posting}
            className="sp-gradient-btn px-5 py-2 text-sm font-semibold disabled:opacity-60 rounded-lg"
          >
            {posting ? 'Publishing...' : 'Publish Post'}
          </button>
        </div>
      </form>

      {/* Posts Feed */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-44 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
      ) : visiblePosts.length === 0 ? (
        <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
          <p className="text-sm text-slate-500">No community posts match your search or subject filter.</p>
          {(searchQuery || subjectFilter !== 'All Subjects') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSubjectFilter('All Subjects');
              }}
              className="px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Clear Search &amp; Filters
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {visiblePosts.map((post) => (
            <div key={post.id} className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-blue-600 dark:text-blue-400">{post.subject}</span>
                    <span className="mx-1.5">·</span>
                    <span>{post.author_name} ({post.author_role})</span>
                    <span className="mx-1.5">·</span>
                    <span className="tabular-nums">{post.created_at.slice(0, 10)}</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{post.title}</h3>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => replyInputRefs.current[post.id]?.focus()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 tabular-nums"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-slate-500" />
                    Comment ({post.comments.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLike(post.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border tabular-nums transition-colors ${
                      post.liked_by_me
                        ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <ThumbsUp className={`w-3.5 h-3.5 text-blue-600 ${post.liked_by_me ? 'fill-blue-600' : ''}`} />
                    {post.likes_count}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReport(post.id)}
                    title="Report inappropriate content"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                  >
                    <Flag className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{post.body}</p>
              {post.resource_link && /^https?:\/\//i.test(post.resource_link) && (
                <a
                  href={post.resource_link}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Shared Resource: {post.resource_link}
                </a>
              )}

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                {post.comments.map((c) => (
                  <div key={c.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 text-xs space-y-1">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      {c.author_name} ({c.author_role})
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">{c.body}</p>
                  </div>
                ))}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleReply(post.id);
                  }}
                  className="flex gap-2"
                >
                  <input
                    ref={(el) => {
                      replyInputRefs.current[post.id] = el;
                    }}
                    type="text"
                    value={replyMap[post.id] || ''}
                    onChange={(e) => setReplyMap({ ...replyMap, [post.id]: e.target.value })}
                    placeholder="Write a helpful reply..."
                    className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    disabled={replyingPostId === post.id || !replyMap[post.id]?.trim()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 disabled:opacity-50 rounded-lg"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    {replyingPostId === post.id ? 'Posting...' : 'Reply'}
                  </button>
                </form>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProfileSettingsPage() {
  const { user, profile, subscription, darkMode, toggleDarkMode, apiFetch, refreshMe, updateToken, logout } = useAuth();
  const { language, timezone, currency, setLanguage, setTimezone, setCurrency, formatDateTime } = useI18n();

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [institution, setInstitution] = useState(profile?.institution || '');
  const [academicLevel, setAcademicLevel] = useState(profile?.academic_level || '');
  const [dailyTarget, setDailyTarget] = useState(profile?.daily_study_target_mins || 120);
  const [preferredLanguage, setPreferredLanguage] = useState<SupportedLanguage>(language);
  const [preferredTimezone, setPreferredTimezone] = useState(profile?.timezone || timezone || 'UTC');
  const [preferredCurrency, setPreferredCurrency] = useState<SupportedCurrency>(
    (profile?.currency as SupportedCurrency) || currency || 'USD'
  );
  const [bio, setBio] = useState(profile?.bio || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [upgradingTier, setUpgradingTier] = useState<string | null>(null);
  const [cancellingSub, setCancellingSub] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

  const [billing, setBilling] = useState<BillingOverview | null>(null);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketCategory, setTicketCategory] = useState<'technical' | 'billing' | 'academic' | 'account'>('technical');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);

  const [exportingData, setExportingData] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [subMsg, setSubMsg] = useState('');
  const [ticketMsg, setTicketMsg] = useState('');

  const loadBillingAndTickets = async (curr?: SupportedCurrency) => {
    const activeCurr = curr || preferredCurrency;
    try {
      const [subRes, ticketRes] = await Promise.all([
        apiFetch<BillingOverview>(`/api/subscription?currency=${encodeURIComponent(activeCurr)}`),
        apiFetch<{ tickets: SupportTicket[] }>('/api/support/tickets'),
      ]);
      setBilling(subRes);
      setTickets(ticketRes.tickets || []);
    } catch {
      // Non-fatal
    }
  };

  useEffect(() => {
    if (user) setFullName(user.fullName);
    if (profile) {
      setInstitution(profile.institution);
      setAcademicLevel(profile.academic_level);
      setDailyTarget(profile.daily_study_target_mins);
      setBio(profile.bio);
      if (profile.preferred_language === 'Urdu' || profile.preferred_language === 'English') {
        setPreferredLanguage(profile.preferred_language);
      }
      if (profile.timezone) setPreferredTimezone(profile.timezone);
      if (profile.currency && ['USD', 'EUR', 'GBP', 'PKR'].includes(profile.currency)) {
        setPreferredCurrency(profile.currency as SupportedCurrency);
      }
    }
  }, [user, profile]);

  useEffect(() => {
    void loadBillingAndTickets(preferredCurrency);
  }, [preferredCurrency]);

  const cancelEdit = () => {
    if (user) setFullName(user.fullName);
    if (profile) {
      setInstitution(profile.institution);
      setAcademicLevel(profile.academic_level);
      setDailyTarget(profile.daily_study_target_mins);
      setBio(profile.bio);
      setPreferredLanguage(language);
      setPreferredTimezone(profile.timezone || 'UTC');
      setPreferredCurrency((profile.currency as SupportedCurrency) || 'USD');
    }
    setCurrentPassword('');
    setNewPassword('');
    setErrMsg('');
    setIsEditingProfile(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErrMsg('');
    if (!fullName.trim()) {
      setErrMsg('Full name is required.');
      return;
    }
    if (dailyTarget < 15 || dailyTarget > 720) {
      setErrMsg('Daily study target must be between 15 and 720 minutes.');
      return;
    }
    if (newPassword.trim() && !currentPassword.trim()) {
      setErrMsg('Please enter your current password to set a new password.');
      return;
    }
    setSavingProfile(true);
    try {
      const res = await apiFetch<{ token?: string }>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({
          fullName: fullName.trim(),
          institution: institution.trim(),
          academicLevel: academicLevel.trim(),
          dailyStudyTargetMins: dailyTarget,
          preferredLanguage,
          timezone: preferredTimezone,
          currency: preferredCurrency,
          bio: bio.trim(),
          currentPassword: currentPassword.trim() || undefined,
          newPassword: newPassword.trim() || undefined,
        }),
      });
      if (res.token) {
        updateToken(res.token);
      }
      await setLanguage(preferredLanguage, false);
      setTimezone(preferredTimezone);
      setCurrency(preferredCurrency);
      setCurrentPassword('');
      setNewPassword('');
      await refreshMe();
      await loadBillingAndTickets(preferredCurrency);
      setMsg('Profile, localization, and currency preferences updated.');
      setIsEditingProfile(false);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePlanUpgrade = async (tier: 'free' | 'premium' | 'institution') => {
    setSubMsg('');
    setUpgradingTier(tier);
    try {
      const res = await apiFetch<{
        message: string;
        checkoutUrl?: string;
        activated?: boolean;
      }>('/api/subscription/upgrade', {
        method: 'POST',
        body: JSON.stringify({ planTier: tier, currency: preferredCurrency }),
      });
      if (res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
        return;
      }
      setSubMsg(res.message);
      await refreshMe();
      await loadBillingAndTickets(preferredCurrency);
    } catch (err) {
      setSubMsg(err instanceof Error ? err.message : 'Upgrade requires STRIPE_SECRET_KEY gateway configuration.');
      await loadBillingAndTickets(preferredCurrency);
    } finally {
      setUpgradingTier(null);
    }
  };

  const handleCancelSubscription = async () => {
    setCancellingSub(true);
    setSubMsg('');
    try {
      const res = await apiFetch<{ message: string }>('/api/subscription/cancel', { method: 'POST' });
      setSubMsg(res.message);
      setConfirmCancelOpen(false);
      await refreshMe();
      await loadBillingAndTickets(preferredCurrency);
    } catch (err) {
      setSubMsg(err instanceof Error ? err.message : 'Could not cancel subscription.');
    } finally {
      setCancellingSub(false);
    }
  };

  const handleExportPrivacyData = async () => {
    setExportingData(true);
    setErrMsg('');
    try {
      const data = await apiFetch<Record<string, unknown>>('/api/privacy/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `studypilot-gdpr-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMsg('Your complete GDPR data archive (.json) has been exported.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not export account data.');
    } finally {
      setExportingData(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!deletePassword.trim()) {
      setErrMsg('Please enter your current password to permanently delete your account.');
      return;
    }
    setDeletingAccount(true);
    setErrMsg('');
    try {
      await apiFetch('/api/privacy/account', {
        method: 'DELETE',
        body: JSON.stringify({ password: deletePassword }),
      });
      setDeleteDialogOpen(false);
      await logout();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not delete account.');
      setDeletingAccount(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketSubject.trim() || !ticketMessage.trim()) return;
    setSubmittingTicket(true);
    setTicketMsg('');
    setErrMsg('');
    try {
      await apiFetch('/api/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          category: ticketCategory,
          subject: ticketSubject.trim(),
          message: ticketMessage.trim(),
        }),
      });
      setTicketSubject('');
      setTicketMessage('');
      setTicketMsg('Support ticket submitted. An administrator will review and reply shortly.');
      await loadBillingAndTickets(preferredCurrency);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to create support ticket.');
    } finally {
      setSubmittingTicket(false);
    }
  };

  const docsUsed = billing?.usage.docsUsed ?? 0;
  const docLimit = billing?.usage.docLimit ?? subscription?.doc_limit ?? 10;
  const docPct = Math.min(100, Math.round((docsUsed / Math.max(docLimit, 1)) * 100));
  const aiUsedToday = billing?.usage.aiUsedToday ?? 0;
  const aiDailyLimit = billing?.usage.aiDailyLimit ?? subscription?.ai_daily_limit ?? 30;
  const aiPct = Math.min(100, Math.round((aiUsedToday / Math.max(aiDailyLimit, 1)) * 100));

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Profile, Localization &amp; Billing</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Manage your academic profile, language/RTL, timezone, currency, subscription invoices, GDPR export, and support.
          </p>
        </div>
        {!isEditingProfile && (
          <button
            type="button"
            onClick={() => {
              setMsg('');
              setErrMsg('');
              setIsEditingProfile(true);
            }}
            className="sp-gradient-btn inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg"
          >
            <Pencil className="w-4 h-4" />
            Edit Profile
          </button>
        )}
      </div>

      {errMsg && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 text-xs text-red-700 dark:text-red-300">{errMsg}</div>}
      {msg && <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-xs text-emerald-700 dark:text-emerald-300">{msg}</div>}

      {!isEditingProfile ? (
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Full Name</div>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{fullName || user?.fullName}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Email &amp; Role</div>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5 capitalize">
                {user?.email} · {user?.role}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Institution</div>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{institution || 'Not set'}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Academic Level</div>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{academicLevel || 'Not set'}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Daily Study Target</div>
              <div className="font-semibold text-slate-900 dark:text-white tabular-nums mt-0.5">{dailyTarget} mins/day</div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Locale, Timezone &amp; Currency</div>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                {preferredLanguage} · {preferredTimezone} · {preferredCurrency}
              </div>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Academic Bio</div>
            <div className="text-sm text-slate-700 dark:text-slate-300 mt-0.5">{bio || 'No academic bio added yet.'}</div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={toggleDarkMode}
              className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Theme: {darkMode ? 'Dark Mode' : 'Light Mode'} (Toggle)
            </button>
            <button
              type="button"
              onClick={() => {
                setMsg('');
                setErrMsg('');
                setIsEditingProfile(true);
              }}
              className="px-4 py-2 text-xs font-semibold text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/40"
            >
              Edit Profile, Localization &amp; Password
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSave}
          className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Full Name</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Institution</label>
              <input
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Academic Level</label>
              <input
                type="text"
                value={academicLevel}
                onChange={(e) => setAcademicLevel(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Daily Study Target (mins)</label>
              <input
                type="number"
                min={15}
                max={720}
                value={dailyTarget}
                onChange={(e) => setDailyTarget(Number(e.target.value))}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Preferred Language (RTL for Urdu)</label>
              <select
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value as SupportedLanguage)}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="English">English (LTR)</option>
                <option value="Urdu">Urdu (اردو · RTL)</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Timezone</label>
                <select
                  value={preferredTimezone}
                  onChange={(e) => setPreferredTimezone(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {TIMEZONE_OPTIONS.map((tz) => (
                    <option key={tz} value={tz}>{tz}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Billing Currency</label>
                <select
                  value={preferredCurrency}
                  onChange={(e) => setPreferredCurrency(e.target.value as SupportedCurrency)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="PKR">PKR (Rs)</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Bio</label>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Current Password (required when changing password)
              </label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                New Password (leave blank to keep current)
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="8+ characters"
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={toggleDarkMode}
              className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700"
            >
              Theme: {darkMode ? 'Dark Mode' : 'Light Mode'} (Toggle)
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cancelEdit}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProfile}
                className="sp-gradient-btn px-5 py-2 text-sm font-semibold disabled:opacity-60 rounded-lg"
              >
                {savingProfile ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Commercial SaaS Plans, Usage Quotas & Invoices */}
      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CreditCard className="w-5 h-5 text-blue-600 dark:text-violet-400" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Subscription Plans &amp; Usage</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Active Plan:{' '}
                <span className="font-semibold uppercase text-blue-600 dark:text-blue-400">
                  {subscription?.plan_tier || 'free'} ({subscription?.status || 'active'})
                </span>
                {' · '}
                {billing?.gatewayConfigured ? 'Stripe Checkout Live' : 'Stripe Gateway Unconfigured'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Billing display currency"
              value={preferredCurrency}
              onChange={(e) => setPreferredCurrency(e.target.value as SupportedCurrency)}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
              <option value="PKR">PKR (Rs)</option>
            </select>
            {subscription?.plan_tier !== 'free' && (
              <button
                type="button"
                onClick={() => setConfirmCancelOpen(true)}
                className="px-3 py-1.5 text-xs font-semibold text-red-600 border border-red-200 dark:border-red-900 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                Cancel Subscription
              </button>
            )}
          </div>
        </div>

        {/* Live Usage Bars */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">Document Storage Quota</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {docsUsed} / {docLimit} files ({docPct}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div className="h-full bg-blue-600 rounded-full" style={{ width: `${docPct}%` }} />
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">Daily AI Tutor Requests</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {aiUsedToday} / {aiDailyLimit} queries today ({aiPct}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div className="h-full bg-violet-600 rounded-full" style={{ width: `${aiPct}%` }} />
            </div>
          </div>
        </div>

        {/* Plan Catalog Cards */}
        {billing?.catalog && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
            {billing.catalog.map((plan) => {
              const isCurrent = subscription?.plan_tier === plan.tier;
              return (
                <div
                  key={plan.tier}
                  className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                    isCurrent
                      ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">{plan.name}</span>
                      <span className="text-sm font-extrabold font-mono text-blue-600 dark:text-violet-400">
                        {plan.price.formatted}/mo
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{plan.tagline}</p>
                    <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 list-disc ps-4">
                      {plan.features.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    disabled={isCurrent || upgradingTier !== null}
                    onClick={() => void handlePlanUpgrade(plan.tier)}
                    className={`w-full py-2 text-xs font-semibold rounded-lg disabled:opacity-50 ${
                      isCurrent
                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        : 'sp-gradient-btn'
                    }`}
                  >
                    {isCurrent
                      ? 'Current Active Plan'
                      : upgradingTier === plan.tier
                      ? 'Connecting Billing...'
                      : plan.tier === 'free'
                      ? 'Switch to Free'
                      : `Upgrade to ${plan.name}`}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {subMsg && (
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300">
            {subMsg}
          </div>
        )}

        {/* Invoice History */}
        {billing?.payments && billing.payments.length > 0 && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 overflow-x-auto">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
              <Receipt className="w-3.5 h-3.5" />
              Billing &amp; Invoice Log
            </div>
            <table className="w-full text-start text-xs">
              <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2">Invoice</th>
                  <th className="py-2">Tier</th>
                  <th className="py-2">Amount</th>
                  <th className="py-2">Gateway Status</th>
                  <th className="py-2 text-end">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {billing.payments.slice(0, 8).map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 font-mono">{p.invoice_number || `INV-${p.id}`}</td>
                    <td className="py-2 capitalize">{p.plan_tier}</td>
                    <td className="py-2 font-mono tabular-nums">
                      {(p.amount_cents / 100).toFixed(2)} {p.currency}
                    </td>
                    <td className="py-2 capitalize">{p.gateway_status.replace(/_/g, ' ')}</td>
                    <td className="py-2 text-end font-mono tabular-nums">{formatDateTime(p.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Support & Help Tickets */}
      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center gap-2">
          <LifeBuoy className="w-5 h-5 text-blue-600 dark:text-violet-400" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Support &amp; Help Desk</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Submit technical, billing, or academic questions directly to platform administrators.
            </p>
          </div>
        </div>

        <form onSubmit={handleCreateTicket} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <select
            value={ticketCategory}
            onChange={(e) => setTicketCategory(e.target.value as typeof ticketCategory)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="technical">Technical Support</option>
            <option value="billing">Billing &amp; Plan</option>
            <option value="academic">Courses &amp; Content</option>
            <option value="account">Account &amp; Privacy</option>
          </select>
          <input
            type="text"
            required
            value={ticketSubject}
            onChange={(e) => setTicketSubject(e.target.value)}
            placeholder="Ticket subject..."
            className="sm:col-span-3 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <textarea
            rows={2}
            required
            value={ticketMessage}
            onChange={(e) => setTicketMessage(e.target.value)}
            placeholder="Describe your question or issue in detail (min 10 characters)..."
            className="sm:col-span-3 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={submittingTicket}
            className="sp-gradient-btn px-4 py-2 text-xs font-semibold rounded-lg disabled:opacity-50"
          >
            {submittingTicket ? 'Submitting...' : 'Open Support Ticket'}
          </button>
        </form>

        {ticketMsg && (
          <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-xs text-emerald-700 dark:text-emerald-300">
            {ticketMsg}
          </div>
        )}

        {tickets.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            {tickets.map((t) => (
              <div key={t.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    #{t.id} · {t.subject} <span className="text-slate-400 font-normal">({t.category})</span>
                  </span>
                  <span
                    className={`capitalize font-semibold ${
                      t.status === 'resolved'
                        ? 'text-emerald-600'
                        : t.status === 'in_progress'
                        ? 'text-blue-600'
                        : 'text-amber-600'
                    }`}
                  >
                    {t.status.replace('_', ' ')}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-400">{t.message}</p>
                {t.admin_reply && (
                  <div className="mt-1 p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-blue-700 dark:text-blue-300">
                    <span className="font-semibold">Admin Reply:</span> {t.admin_reply}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Privacy & GDPR Data Controls */}
      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-emerald-600" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Privacy &amp; GDPR Data Controls</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Export your complete academic records as JSON or permanently erase your personal account.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={exportingData}
            onClick={() => void handleExportPrivacyData()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            {exportingData ? 'Preparing Archive...' : 'Export My Data (.json)'}
          </button>

          {!user?.isDemo && (
            <button
              type="button"
              onClick={() => {
                setDeletePassword('');
                setDeleteDialogOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete My Account
            </button>
          )}
          {user?.isDemo && (
            <span className="text-xs text-slate-500">
              Shared demo accounts cannot be deleted. Register a personal account to test permanent erasure.
            </span>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmCancelOpen}
        title="Cancel Paid Subscription?"
        message="This will downgrade your account back to the Free Starter plan (10 documents, 30 AI queries/day)."
        confirmLabel="Confirm Cancellation"
        busy={cancellingSub}
        onConfirm={() => void handleCancelSubscription()}
        onCancel={() => setConfirmCancelOpen(false)}
      />

      <ConfirmDialog
        open={deleteDialogOpen}
        title="Permanently Delete Account?"
        message="This removes your profile, uploaded files, notes, quiz history, and flashcards permanently. Enter your password to confirm."
        confirmLabel="Permanently Delete"
        busy={deletingAccount}
        onConfirm={() => void handleDeleteAccount()}
        onCancel={() => setDeleteDialogOpen(false)}
      >
        <input
          type="password"
          value={deletePassword}
          onChange={(e) => setDeletePassword(e.target.value)}
          placeholder="Confirm current password"
          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
        />
      </ConfirmDialog>
    </div>
  );
}
