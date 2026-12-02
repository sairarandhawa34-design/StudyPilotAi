import React, { useEffect, useState } from 'react';
import { Flag, MessageCircle, Search, ThumbsUp } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';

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

export function CommunityPage() {
  const { apiFetch } = useAuth();
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [subjectFilter, setSubjectFilter] = useState('All Subjects');
  const [searchQuery, setSearchQuery] = useState('');

  const [subject, setSubject] = useState('Database Systems');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [resourceLink, setResourceLink] = useState('');
  const [replyMap, setReplyMap] = useState<Record<number, string>>({});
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
    setFeedback('');
    try {
      await apiFetch('/api/community/posts', {
        method: 'POST',
        body: JSON.stringify({ subject, title, body, resourceLink }),
      });
      setTitle('');
      setBody('');
      setResourceLink('');
      await loadPosts();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to create post.');
    }
  };

  const handleReply = async (postId: number) => {
    const text = replyMap[postId]?.trim();
    if (!text) return;
    setFeedback('');
    try {
      await apiFetch(`/api/community/posts/${postId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: text }),
      });
      setReplyMap({ ...replyMap, [postId]: '' });
      await loadPosts();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to post reply.');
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

  const subjects = ['All Subjects', 'Database Systems', 'Algorithms', 'Operating Systems', 'General'];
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
            Subject-based discussion groups for peer Q&A and shared study resources.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search discussions..."
              className="pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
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
        className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
      >
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">Start a Discussion or Share a Resource</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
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
            className="px-5 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
          >
            Publish Post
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
        <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
          No community posts match your search or subject filter.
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

              {/* Replies */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                {post.comments.map((c) => (
                  <div key={c.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 text-xs space-y-1">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      {c.author_name} ({c.author_role})
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">{c.body}</p>
                  </div>
                ))}

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={replyMap[post.id] || ''}
                    onChange={(e) => setReplyMap({ ...replyMap, [post.id]: e.target.value })}
                    placeholder="Write a helpful reply..."
                    className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() => void handleReply(post.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Reply
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProfileSettingsPage() {
  const { user, profile, subscription, darkMode, toggleDarkMode, apiFetch, refreshMe, updateToken } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [institution, setInstitution] = useState(profile?.institution || '');
  const [academicLevel, setAcademicLevel] = useState(profile?.academic_level || '');
  const [dailyTarget, setDailyTarget] = useState(profile?.daily_study_target_mins || 120);
  const [bio, setBio] = useState(profile?.bio || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [docCount, setDocCount] = useState(0);

  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [subMsg, setSubMsg] = useState('');

  useEffect(() => {
    if (user) setFullName(user.fullName);
    if (profile) {
      setInstitution(profile.institution);
      setAcademicLevel(profile.academic_level);
      setDailyTarget(profile.daily_study_target_mins);
      setBio(profile.bio);
    }
    if (user?.role === 'student') {
      void apiFetch<{ documents: unknown[] }>('/api/documents')
        .then((res) => setDocCount(res.documents.length))
        .catch(() => {});
    }
  }, [user, profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErrMsg('');
    if (newPassword.trim() && !currentPassword.trim()) {
      setErrMsg('Please enter your current password to set a new password.');
      return;
    }
    try {
      const res = await apiFetch<{ token?: string }>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({
          fullName,
          institution,
          academicLevel,
          dailyStudyTargetMins: dailyTarget,
          bio,
          currentPassword: currentPassword.trim() || undefined,
          newPassword: newPassword.trim() || undefined,
        }),
      });
      if (res.token) {
        updateToken(res.token);
      }
      setCurrentPassword('');
      setNewPassword('');
      await refreshMe();
      setMsg('Profile & preferences updated.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handlePlanUpgrade = async (tier: 'free' | 'premium' | 'institution') => {
    setSubMsg('');
    try {
      const res = await apiFetch<{ message: string }>('/api/subscription/upgrade', {
        method: 'POST',
        body: JSON.stringify({ planTier: tier }),
      });
      setSubMsg(res.message);
      await refreshMe();
    } catch (err) {
      setSubMsg(err instanceof Error ? err.message : 'Upgrade requires gateway configuration.');
    }
  };

  const docLimit = subscription?.doc_limit || 10;
  const docPct = Math.min(100, Math.round((docCount / docLimit) * 100));

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Profile & Settings</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Manage your academic profile, password, appearance theme, and subscription tier.
        </p>
      </div>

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
              value={dailyTarget}
              onChange={(e) => setDailyTarget(Number(e.target.value))}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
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

        {msg && <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-xs text-emerald-700 dark:text-emerald-300">{msg}</div>}
        {errMsg && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 text-xs text-red-700 dark:text-red-300">{errMsg}</div>}

        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={toggleDarkMode}
            className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700"
          >
            Theme: {darkMode ? 'Dark Mode' : 'Light Mode'} (Toggle)
          </button>
          <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg">
            Save Changes
          </button>
        </div>
      </form>

      {/* Subscription Tier & Quota Progress Card */}
      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Subscription & Usage Limits</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Current Plan: <span className="font-semibold uppercase text-blue-600 dark:text-blue-400">{subscription?.plan_tier || 'free'}</span> ·{' '}
              {docLimit} docs · {subscription?.ai_daily_limit || 30} AI queries/day
            </p>
          </div>
          <div className="flex gap-2">
            {(['free', 'premium', 'institution'] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => void handlePlanUpgrade(tier)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize border ${
                  subscription?.plan_tier === tier
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {tier}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">Document Quota Usage</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {docCount} / {docLimit} files ({docPct}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div className="h-full bg-blue-600 rounded-full" style={{ width: `${docPct}%` }} />
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">Daily AI Study Allowance</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {subscription?.ai_daily_limit || 30} queries / day
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div className="h-full bg-indigo-600 rounded-full" style={{ width: '100%' }} />
            </div>
          </div>
        </div>

        {subMsg && (
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300">
            {subMsg}
          </div>
        )}
      </div>
    </div>
  );
}
