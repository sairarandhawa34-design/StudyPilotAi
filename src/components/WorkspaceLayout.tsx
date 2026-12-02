import React, { useState, useEffect } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Brain,
  Calendar,
  CreditCard,
  FileText,
  FolderOpen,
  GraduationCap,
  LayoutDashboard,
  Layers,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  NotebookPen,
  Settings,
  ShieldAlert,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';

export type WorkspaceTab =
  | 'student_dashboard'
  | 'student_documents'
  | 'student_assistant'
  | 'student_notes'
  | 'student_quiz'
  | 'student_flashcards'
  | 'student_planner'
  | 'student_analytics'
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
  | 'admin_moderation'
  | 'admin_subscriptions'
  | 'admin_monitoring';

interface WorkspaceLayoutProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onBackHome: () => void;
  children: React.ReactNode;
}

interface NotificationItem {
  id: number;
  title: string;
  body: string;
  is_read: number;
  created_at: string;
}

export function WorkspaceLayout({ activeTab, onSelectTab, onBackHome, children }: WorkspaceLayoutProps) {
  const { user, darkMode, toggleDarkMode, logout, apiFetch, unreadNotifications, refreshMe } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  useEffect(() => {
    if (notifOpen && user) {
      void apiFetch<{ notifications: NotificationItem[] }>('/api/notifications')
        .then((d) => setNotifications(d.notifications))
        .catch(() => {});
    }
  }, [notifOpen, user, apiFetch]);

  const markRead = async (id: number) => {
    await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' }).catch(() => {});
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)));
    await refreshMe();
  };

  const studentNav: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'student_dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'student_documents', label: 'My Documents', icon: FolderOpen },
    { id: 'student_assistant', label: 'AI Study Assistant', icon: Brain },
    { id: 'student_notes', label: 'Notes Generator', icon: NotebookPen },
    { id: 'student_quiz', label: 'Quiz Generator', icon: BookOpen },
    { id: 'student_flashcards', label: 'Flashcards', icon: Layers },
    { id: 'student_planner', label: 'Study Planner', icon: Calendar },
    { id: 'student_analytics', label: 'Performance Analytics', icon: BarChart3 },
    { id: 'student_community', label: 'Learning Community', icon: MessageSquare },
    { id: 'student_profile', label: 'Profile & Settings', icon: Settings },
  ];

  const teacherNav: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'teacher_dashboard', label: 'Teacher Dashboard', icon: LayoutDashboard },
    { id: 'teacher_courses', label: 'My Courses', icon: GraduationCap },
    { id: 'teacher_uploads', label: 'Lecture Uploads', icon: FileText },
    { id: 'teacher_assignments', label: 'Assignments', icon: NotebookPen },
    { id: 'teacher_students', label: 'Student Performance', icon: Users },
    { id: 'student_community', label: 'Learning Community', icon: MessageSquare },
    { id: 'student_profile', label: 'Profile & Settings', icon: Settings },
  ];

  const adminNav: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'admin_dashboard', label: 'Admin Dashboard', icon: LayoutDashboard },
    { id: 'admin_users', label: 'User Management', icon: Users },
    { id: 'admin_courses', label: 'Course Management', icon: GraduationCap },
    { id: 'admin_moderation', label: 'Content Moderation', icon: ShieldAlert },
    { id: 'admin_subscriptions', label: 'Subscriptions', icon: CreditCard },
    { id: 'admin_monitoring', label: 'System Monitoring', icon: Activity },
    { id: 'student_profile', label: 'Profile & Settings', icon: Settings },
  ];

  const navList = user?.role === 'teacher' ? teacherNav : user?.role === 'admin' ? adminNav : studentNav;
  const activeItem = navList.find((n) => n.id === activeTab) || navList[0];
  const roleLabel = user?.role === 'teacher' ? 'Teacher Portal' : user?.role === 'admin' ? 'Admin Console' : 'Student Portal';

  const handleSelect = (id: WorkspaceTab) => {
    onSelectTab(id);
    setSidebarOpen(false);
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar (260px) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onBackHome}
            className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            StudyPilot AI
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="text-xs font-medium text-blue-600 dark:text-blue-400">{roleLabel}</div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">{user?.fullName}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{user?.email}</div>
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
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors text-left whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
          <button
            type="button"
            onClick={toggleDarkMode}
            className="w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {darkMode ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
            <span>{darkMode ? 'Light Mode' : 'Dark Mode'}</span>
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 dark:text-slate-400 truncate">
              <span>{roleLabel}</span>
              <span className="mx-2">/</span>
              <span className="font-semibold text-slate-900 dark:text-white">{activeItem?.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 relative">
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              aria-label="Notifications"
              className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadNotifications}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-12 w-80 max-h-96 overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg p-4 space-y-3 z-50">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">Notifications</span>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    Close
                  </button>
                </div>
                {notifications.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">No notifications yet.</p>
                ) : (
                  <div className="space-y-2">
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`p-3 rounded-lg border text-xs space-y-1 ${
                          n.is_read
                            ? 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                            : 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900 text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        <div className="font-semibold">{n.title}</div>
                        <p className="leading-relaxed">{n.body}</p>
                        {!n.is_read && (
                          <button
                            type="button"
                            onClick={() => void markRead(n.id)}
                            className="text-blue-600 dark:text-blue-400 font-medium hover:underline"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
