import React, { useState, useEffect, useRef } from 'react';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Bell,
  BookOpen,
  Brain,
  Building2,
  Calendar,
  CreditCard,
  FileText,
  FolderOpen,
  Globe,
  GraduationCap,
  LayoutDashboard,
  Layers,
  LifeBuoy,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  NotebookPen,
  Search,
  Settings,
  ShieldAlert,
  Sun,
  Target,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useI18n } from '../context/I18nContext.tsx';

export type WorkspaceTab =
  | 'student_dashboard'
  | 'student_documents'
  | 'student_assistant'
  | 'student_notes'
  | 'student_quiz'
  | 'student_flashcards'
  | 'student_planner'
  | 'student_analytics'
  | 'student_adaptive'
  | 'student_community'
  | 'student_profile'
  | 'teacher_dashboard'
  | 'teacher_courses'
  | 'teacher_uploads'
  | 'teacher_assignments'
  | 'teacher_students'
  | 'admin_dashboard'
  | 'admin_users'
  | 'admin_courses'
  | 'admin_organizations'
  | 'admin_moderation'
  | 'admin_tickets'
  | 'admin_subscriptions'
  | 'admin_monitoring';

export interface WorkspaceNavContext {
  docId?: number;
  subject?: string;
  chapter?: string;
  difficulty?: 'Easy' | 'Medium' | 'Hard';
  prompt?: string;
}

interface WorkspaceLayoutProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab, ctx?: WorkspaceNavContext) => void;
  onBackHome: () => void;
  canGoBack?: boolean;
  onBack?: () => void;
  children: React.ReactNode;
}

interface NotificationItem {
  id: number;
  title: string;
  body: string;
  is_read: number;
  created_at: string;
}

interface GlobalSearchResult {
  id: number;
  title: string;
  subtitle: string;
  module: 'documents' | 'notes' | 'quizzes' | 'flashcards' | 'assistant' | 'community';
  kind: string;
}

function resolveNotificationTarget(n: NotificationItem, role?: string): WorkspaceTab {
  const text = `${n.title} ${n.body}`.toLowerCase();
  if (role === 'admin') {
    if (text.includes('ticket') || text.includes('support')) return 'admin_tickets';
    if (text.includes('organization')) return 'admin_organizations';
    if (text.includes('moderation') || text.includes('report')) return 'admin_moderation';
    if (text.includes('ai') || text.includes('telemetry') || text.includes('failure')) return 'admin_monitoring';
    if (text.includes('subscription') || text.includes('plan')) return 'admin_subscriptions';
    if (text.includes('course')) return 'admin_courses';
    return 'admin_dashboard';
  }
  if (role === 'teacher') {
    if (text.includes('submission') || text.includes('assignment')) return 'teacher_assignments';
    if (text.includes('course') || text.includes('material')) return 'teacher_courses';
    if (text.includes('community') || text.includes('post')) return 'student_community';
    return 'teacher_dashboard';
  }
  if (text.includes('weak') || text.includes('adaptive') || text.includes('mastery')) return 'student_adaptive';
  if (text.includes('exam') || text.includes('planner') || text.includes('task') || text.includes('schedule')) return 'student_planner';
  if (text.includes('quiz') || text.includes('grade')) return 'student_quiz';
  if (text.includes('flashcard')) return 'student_flashcards';
  if (text.includes('note')) return 'student_notes';
  if (text.includes('document') || text.includes('upload')) return 'student_documents';
  if (text.includes('community') || text.includes('comment') || text.includes('reply')) return 'student_community';
  if (text.includes('support') || text.includes('ticket')) return 'student_profile';
  return 'student_dashboard';
}

function mapSearchModuleToTab(mod: GlobalSearchResult['module'], role?: string): WorkspaceTab {
  if (mod === 'community') return 'student_community';
  if (role === 'teacher') {
    if (mod === 'documents') return 'teacher_uploads';
    if (mod === 'quizzes') return 'teacher_assignments';
    return 'teacher_dashboard';
  }
  if (mod === 'documents') return 'student_documents';
  if (mod === 'notes') return 'student_notes';
  if (mod === 'quizzes') return 'student_quiz';
  if (mod === 'flashcards') return 'student_flashcards';
  return 'student_assistant';
}

export function WorkspaceLayout({ activeTab, onSelectTab, onBackHome, canGoBack, onBack, children }: WorkspaceLayoutProps) {
  const { user, darkMode, toggleDarkMode, logout, apiFetch, unreadNotifications, refreshMe } = useAuth();
  const { language, setLanguage, t } = useI18n();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const notifContainerRef = useRef<HTMLDivElement>(null);

  // Global search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GlobalSearchResult[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const mobileSearchContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (notifOpen && user) {
      void apiFetch<{ notifications: NotificationItem[] }>('/api/notifications')
        .then((d) => setNotifications(d.notifications))
        .catch(() => {});
    }
  }, [notifOpen, user, apiFetch]);

  useEffect(() => {
    if (!notifOpen && !searchOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (notifOpen && notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      const inDesktopSearch = searchContainerRef.current && searchContainerRef.current.contains(e.target as Node);
      const inMobileSearch = mobileSearchContainerRef.current && mobileSearchContainerRef.current.contains(e.target as Node);
      if (searchOpen && !inDesktopSearch && !inMobileSearch) {
        setSearchOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [notifOpen, searchOpen]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!user || user.role === 'admin' || q.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void apiFetch<{ results: GlobalSearchResult[] }>(`/api/search?q=${encodeURIComponent(q)}`)
        .then((res) => {
          if (!cancelled) {
            setSearchResults(res.results || []);
            setSearchOpen(true);
          }
        })
        .catch(() => {
          if (!cancelled) setSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, user, apiFetch]);

  const markRead = async (id: number) => {
    await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' }).catch(() => {});
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)));
    await refreshMe();
  };

  const markAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    await refreshMe();
  };

  const handleNotificationClick = async (n: NotificationItem) => {
    if (!n.is_read) {
      await markRead(n.id);
    }
    setNotifOpen(false);
    const target = resolveNotificationTarget(n, user?.role);
    onSelectTab(target);
  };

  const handleSearchSelect = (item: GlobalSearchResult) => {
    setSearchOpen(false);
    setSearchQuery('');
    const target = mapSearchModuleToTab(item.module, user?.role);
    onSelectTab(target, {
      ...(item.module === 'documents' ? { docId: item.id } : {}),
      ...(item.subtitle ? { subject: item.subtitle } : {}),
    });
  };

  const studentNav: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'student_dashboard', label: t('nav.student_dashboard', 'Dashboard'), icon: LayoutDashboard },
    { id: 'student_documents', label: t('nav.student_documents', 'My Documents'), icon: FolderOpen },
    { id: 'student_assistant', label: t('nav.student_assistant', 'AI Study Assistant'), icon: Brain },
    { id: 'student_notes', label: t('nav.student_notes', 'Notes Generator'), icon: NotebookPen },
    { id: 'student_quiz', label: t('nav.student_quiz', 'Quiz Generator'), icon: BookOpen },
    { id: 'student_flashcards', label: t('nav.student_flashcards', 'Flashcards'), icon: Layers },
    { id: 'student_planner', label: t('nav.student_planner', 'Study Planner'), icon: Calendar },
    { id: 'student_analytics', label: t('nav.student_analytics', 'Performance Analytics'), icon: BarChart3 },
    { id: 'student_adaptive', label: t('nav.student_adaptive', 'Adaptive Learning'), icon: Target },
    { id: 'student_community', label: t('nav.student_community', 'Learning Community'), icon: MessageSquare },
    { id: 'student_profile', label: t('nav.student_profile', 'Profile & Settings'), icon: Settings },
  ];

  const teacherNav: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'teacher_dashboard', label: t('nav.teacher_dashboard', 'Teacher Dashboard'), icon: LayoutDashboard },
    { id: 'teacher_courses', label: t('nav.teacher_courses', 'My Courses'), icon: GraduationCap },
    { id: 'teacher_uploads', label: t('nav.teacher_uploads', 'Lecture Uploads'), icon: FileText },
    { id: 'teacher_assignments', label: t('nav.teacher_assignments', 'Assignments & Grading'), icon: NotebookPen },
    { id: 'teacher_students', label: t('nav.teacher_students', 'Student Performance'), icon: Users },
    { id: 'student_community', label: t('nav.student_community', 'Learning Community'), icon: MessageSquare },
    { id: 'student_profile', label: t('nav.student_profile', 'Profile & Settings'), icon: Settings },
  ];

  const adminNav: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'admin_dashboard', label: t('nav.admin_dashboard', 'Admin Dashboard'), icon: LayoutDashboard },
    { id: 'admin_users', label: t('nav.admin_users', 'User Management'), icon: Users },
    { id: 'admin_courses', label: t('nav.admin_courses', 'Course Management'), icon: GraduationCap },
    { id: 'admin_organizations', label: t('nav.admin_organizations', 'Organizations & Cohorts'), icon: Building2 },
    { id: 'admin_moderation', label: t('nav.admin_moderation', 'Content Moderation'), icon: ShieldAlert },
    { id: 'admin_tickets', label: t('nav.admin_tickets', 'Support Tickets'), icon: LifeBuoy },
    { id: 'admin_subscriptions', label: t('nav.admin_subscriptions', 'Subscriptions'), icon: CreditCard },
    { id: 'admin_monitoring', label: t('nav.admin_monitoring', 'System Monitoring'), icon: Activity },
    { id: 'student_profile', label: t('nav.student_profile', 'Profile & Settings'), icon: Settings },
  ];

  const navList = user?.role === 'teacher' ? teacherNav : user?.role === 'admin' ? adminNav : studentNav;
  const activeItem = navList.find((n) => n.id === activeTab) || navList[0];
  const roleLabel =
    user?.role === 'teacher'
      ? t('role.teacher', 'Teacher Portal')
      : user?.role === 'admin'
      ? t('role.admin', 'Admin Console')
      : t('role.student', 'Student Portal');

  const handleSelect = (id: WorkspaceTab) => {
    onSelectTab(id);
    setSidebarOpen(false);
  };

  return (
    <div className="min-h-screen flex bg-[#F7F8FC] text-slate-900 dark:bg-[#070B16] dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#070B16]/60 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar (Deep Navy Identity) */}
      <aside
        className={`fixed inset-y-0 start-0 z-50 w-64 bg-[#0B1224] text-slate-100 border-e border-slate-800/90 flex flex-col transition-transform lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800/80">
          <button
            type="button"
            onClick={onBackHome}
            className="flex items-center gap-2.5 text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center shadow-sm">
              <Brain className="w-4 h-4 text-white" />
            </span>
            <span>StudyPilot AI</span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-3.5 border-b border-slate-800/80 bg-[#101933]/60">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-violet-300">{roleLabel}</div>
          <div className="text-sm font-semibold text-white truncate mt-0.5">{user?.fullName}</div>
          <div className="text-xs text-slate-400 truncate">{user?.email}</div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {navList.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-xl transition-all text-start whitespace-nowrap ${
                  active
                    ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-md shadow-blue-950/50'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800/80 space-y-1">
          <button
            type="button"
            onClick={toggleDarkMode}
            className="w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-xl text-slate-300 hover:bg-white/5 hover:text-white transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4 shrink-0 text-amber-400" /> : <Moon className="w-4 h-4 shrink-0 text-violet-300" />}
            <span>{darkMode ? t('header.light_mode', 'Light Mode') : t('header.dark_mode', 'Dark Mode')}</span>
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-xl text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>{t('header.sign_out', 'Sign Out')}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-6 bg-white/95 dark:bg-[#0B1224]/95 backdrop-blur border-b border-slate-200/90 dark:border-slate-800 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            {canGoBack && onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                <span>{t('header.back', 'Back')}</span>
              </button>
            )}
            <div className="text-sm text-slate-500 dark:text-slate-400 truncate hidden sm:block">
              <span>{roleLabel}</span>
              <span className="mx-2">/</span>
              <span className="font-semibold text-slate-900 dark:text-white">{activeItem?.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Global Workspace Search */}
            {user && user.role !== 'admin' && (
              <div ref={searchContainerRef} className="relative hidden md:block w-64 lg:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => searchQuery.trim().length >= 2 && setSearchOpen(true)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('header.search_placeholder', 'Search docs, notes, quizzes, cards...')}
                  aria-label="Global workspace search"
                  className="w-full ps-8 pe-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
                />
                {searchOpen && searchQuery.trim().length >= 2 && (
                  <div className="absolute end-0 top-10 w-80 max-h-80 overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-2 space-y-1 z-50">
                    {searching ? (
                      <div className="p-3 text-xs text-slate-500">Searching library...</div>
                    ) : searchResults.length === 0 ? (
                      <div className="p-3 text-xs text-slate-500">{t('common.no_results', 'No matching learning assets found.')}</div>
                    ) : (
                      searchResults.map((item) => (
                        <button
                          key={`${item.module}-${item.id}`}
                          type="button"
                          onClick={() => handleSearchSelect(item)}
                          className="w-full text-start p-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{item.title}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{item.subtitle}</div>
                          </div>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 shrink-0">
                            {item.kind}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Quick Language Switcher */}
            <button
              type="button"
              onClick={() => void setLanguage(language === 'English' ? 'Urdu' : 'English', true)}
              title="Switch UI Language (English / Urdu RTL)"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-violet-400" />
              <span>{language === 'English' ? 'EN' : 'اردو'}</span>
            </button>

            <div ref={notifContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -end-1 w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadNotifications}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute end-0 top-12 w-80 max-h-96 overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg p-4 space-y-3 z-50">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">Notifications</span>
                    <div className="flex items-center gap-2">
                      {unreadNotifications > 0 && (
                        <button
                          type="button"
                          onClick={() => void markAllRead()}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">No notifications yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {notifications.map((n) => (
                        <div
                          key={n.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => void handleNotificationClick(n)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              void handleNotificationClick(n);
                            }
                          }}
                          className={`p-3 rounded-lg border text-xs space-y-1 cursor-pointer transition-colors ${
                            n.is_read
                              ? 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                              : 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900 text-slate-900 dark:text-slate-100 hover:bg-blue-100/70 dark:hover:bg-blue-950/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">{n.title}</span>
                            {!n.is_read && <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />}
                          </div>
                          <p className="leading-relaxed">{n.body}</p>
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                              Open details →
                            </span>
                            {!n.is_read && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void markRead(n.id);
                                }}
                                className="text-slate-500 hover:text-blue-600 font-medium hover:underline"
                              >
                                Mark read
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Mobile Global Workspace Search Bar (< 768px) */}
        {user && user.role !== 'admin' && (
          <div className="md:hidden px-4 py-2.5 bg-white/90 dark:bg-[#0B1224]/90 border-b border-slate-200/80 dark:border-slate-800">
            <div ref={mobileSearchContainerRef} className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => searchQuery.trim().length >= 2 && setSearchOpen(true)}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('header.search_placeholder', 'Search docs, notes, quizzes, cards...')}
                aria-label="Mobile global workspace search"
                className="w-full ps-8 pe-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
              />
              {searchOpen && searchQuery.trim().length >= 2 && (
                <div className="absolute inset-x-0 top-10 max-h-72 overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-2 space-y-1 z-50">
                  {searching ? (
                    <div className="p-3 text-xs text-slate-500">Searching library...</div>
                  ) : searchResults.length === 0 ? (
                    <div className="p-3 text-xs text-slate-500">{t('common.no_results', 'No matching learning assets found.')}</div>
                  ) : (
                    searchResults.map((item) => (
                      <button
                        key={`mob-${item.module}-${item.id}`}
                        type="button"
                        onClick={() => handleSearchSelect(item)}
                        className="w-full text-start p-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{item.title}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{item.subtitle}</div>
                        </div>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 shrink-0">
                          {item.kind}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
