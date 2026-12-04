import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { I18nProvider } from './context/I18nContext.tsx';
import { PublicLayout, type PublicPageId } from './components/PublicLayout.tsx';
import { WorkspaceLayout, type WorkspaceNavContext, type WorkspaceTab } from './components/WorkspaceLayout.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { AuthPages } from './pages/AuthPages.tsx';
import { StudentDashboard } from './pages/student/StudentDashboard.tsx';
import { DocumentsPage } from './pages/student/DocumentsPage.tsx';
import { AssistantPage } from './pages/student/AssistantPage.tsx';
import { NotesPage } from './pages/student/NotesPage.tsx';
import { QuizPage } from './pages/student/QuizPage.tsx';
import { FlashcardsPage } from './pages/student/FlashcardsPage.tsx';
import { PlannerPage } from './pages/student/PlannerPage.tsx';
import { AnalyticsPage } from './pages/student/AnalyticsPage.tsx';
import { AdaptiveLearningPage } from './pages/student/AdaptiveLearningPage.tsx';
import { CommunityPage, ProfileSettingsPage } from './pages/student/CommunityAndProfilePages.tsx';
import { TeacherPortalPages } from './pages/teacher/TeacherPortalPages.tsx';
import { AdminPortalPages } from './pages/admin/AdminPortalPages.tsx';
import type { User } from './types/index.ts';

const PUBLIC_PAGES: PublicPageId[] = ['home', 'features', 'pricing', 'about', 'contact', 'login', 'register', 'forgot'];

const WORKSPACE_TABS: WorkspaceTab[] = [
  'student_dashboard',
  'student_documents',
  'student_assistant',
  'student_notes',
  'student_quiz',
  'student_flashcards',
  'student_planner',
  'student_analytics',
  'student_adaptive',
  'student_community',
  'student_profile',
  'teacher_dashboard',
  'teacher_courses',
  'teacher_uploads',
  'teacher_assignments',
  'teacher_students',
  'admin_dashboard',
  'admin_users',
  'admin_courses',
  'admin_organizations',
  'admin_moderation',
  'admin_tickets',
  'admin_subscriptions',
  'admin_monitoring',
];

function defaultTabForRole(role: User['role']): WorkspaceTab {
  if (role === 'teacher') return 'teacher_dashboard';
  if (role === 'admin') return 'admin_dashboard';
  return 'student_dashboard';
}

function isTabAllowedForRole(tab: WorkspaceTab, role: User['role']): boolean {
  if (role === 'student') return tab.startsWith('student_');
  if (role === 'teacher') return tab.startsWith('teacher_') || tab === 'student_community' || tab === 'student_profile';
  if (role === 'admin') return tab.startsWith('admin_') || tab === 'student_profile';
  return false;
}

function parseHashRoute(): { viewMode: 'public' | 'workspace'; publicPage: PublicPageId; workspaceTab?: WorkspaceTab } {
  const raw = window.location.hash.replace(/^#/, '');
  if (raw.startsWith('workspace/')) {
    const tab = raw.slice('workspace/'.length) as WorkspaceTab;
    if (WORKSPACE_TABS.includes(tab)) {
      return { viewMode: 'workspace', publicPage: 'home', workspaceTab: tab };
    }
  }
  if (PUBLIC_PAGES.includes(raw as PublicPageId)) {
    return { viewMode: 'public', publicPage: raw as PublicPageId };
  }
  return { viewMode: 'public', publicPage: 'home' };
}

function AppRouter() {
  const { user, authLoading } = useAuth();
  const initial = parseHashRoute();
  const [viewMode, setViewMode] = useState<'public' | 'workspace'>(initial.viewMode);
  const [publicPage, setPublicPage] = useState<PublicPageId>(initial.publicPage);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>(initial.workspaceTab || 'student_dashboard');
  const [tabHistory, setTabHistory] = useState<WorkspaceTab[]>([]);
  const [navContext, setNavContext] = useState<WorkspaceNavContext | null>(null);

  const navigatePublic = (page: PublicPageId) => {
    setPublicPage(page);
    setViewMode('public');
    window.location.hash = page;
  };

  const navigateWorkspace = (tab: WorkspaceTab, ctx?: WorkspaceNavContext) => {
    setTabHistory((prev) => (workspaceTab !== tab && viewMode === 'workspace' ? [...prev.slice(-10), workspaceTab] : prev));
    setNavContext(ctx || null);
    setWorkspaceTab(tab);
    setViewMode('workspace');
    window.location.hash = `workspace/${tab}`;
  };

  const handleBackInWorkspace = () => {
    if (!user) return;
    setNavContext(null);
    if (tabHistory.length > 0) {
      const prevTab = tabHistory[tabHistory.length - 1];
      setTabHistory((h) => h.slice(0, -1));
      const safe = isTabAllowedForRole(prevTab, user.role) ? prevTab : defaultTabForRole(user.role);
      setWorkspaceTab(safe);
      window.location.hash = `workspace/${safe}`;
      return;
    }
    const homeTab = defaultTabForRole(user.role);
    setWorkspaceTab(homeTab);
    window.location.hash = `workspace/${homeTab}`;
  };

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHashRoute();
      if (parsed.viewMode === 'workspace' && parsed.workspaceTab) {
        if (user) {
          const safeTab = isTabAllowedForRole(parsed.workspaceTab, user.role)
            ? parsed.workspaceTab
            : defaultTabForRole(user.role);
          setWorkspaceTab(safeTab);
          setViewMode('workspace');
        } else if (!authLoading) {
          setPublicPage('login');
          setViewMode('public');
        }
      } else {
        setPublicPage(parsed.publicPage);
        setViewMode('public');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [user, authLoading]);

  useEffect(() => {
    if (authLoading) return;
    if (!user && viewMode === 'workspace') {
      setViewMode('public');
      setPublicPage('login');
    } else if (user && viewMode === 'workspace' && !isTabAllowedForRole(workspaceTab, user.role)) {
      const fallback = defaultTabForRole(user.role);
      setWorkspaceTab(fallback);
      window.location.hash = `workspace/${fallback}`;
    }
  }, [user, authLoading, viewMode, workspaceTab]);

  const handleAuthSuccess = (authedUser: User) => {
    const nextTab = defaultTabForRole(authedUser.role);
    setTabHistory([]);
    navigateWorkspace(nextTab);
  };

  const handleGoToPortal = () => {
    if (!user) {
      navigatePublic('login');
      return;
    }
    const nextTab = isTabAllowedForRole(workspaceTab, user.role) ? workspaceTab : defaultTabForRole(user.role);
    navigateWorkspace(nextTab);
  };

  if (authLoading && viewMode === 'workspace') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-600 dark:text-slate-300">
        Restoring StudyPilot AI workspace...
      </div>
    );
  }

  if (viewMode === 'workspace' && user) {
    const isDefaultTab = workspaceTab === defaultTabForRole(user.role);
    const canGoBack = tabHistory.length > 0 || !isDefaultTab;
    return (
      <WorkspaceLayout
        activeTab={workspaceTab}
        onSelectTab={navigateWorkspace}
        onBackHome={() => navigatePublic('home')}
        canGoBack={canGoBack}
        onBack={handleBackInWorkspace}
      >
        {user.role === 'student' && (
          <>
            {workspaceTab === 'student_dashboard' && <StudentDashboard onNavigate={navigateWorkspace} />}
            {workspaceTab === 'student_documents' && <DocumentsPage onNavigate={navigateWorkspace} navContext={navContext} />}
            {workspaceTab === 'student_assistant' && <AssistantPage navContext={navContext} />}
            {workspaceTab === 'student_notes' && <NotesPage onNavigate={navigateWorkspace} navContext={navContext} />}
            {workspaceTab === 'student_quiz' && <QuizPage onNavigate={navigateWorkspace} navContext={navContext} />}
            {workspaceTab === 'student_flashcards' && <FlashcardsPage navContext={navContext} />}
            {workspaceTab === 'student_planner' && <PlannerPage navContext={navContext} />}
            {workspaceTab === 'student_analytics' && <AnalyticsPage onNavigate={navigateWorkspace} />}
            {workspaceTab === 'student_adaptive' && <AdaptiveLearningPage onNavigate={navigateWorkspace} />}
            {workspaceTab === 'student_community' && <CommunityPage />}
            {workspaceTab === 'student_profile' && <ProfileSettingsPage />}
          </>
        )}

        {user.role === 'teacher' && (
          <>
            {workspaceTab.startsWith('teacher_') && (
              <TeacherPortalPages activeTab={workspaceTab} onNavigate={navigateWorkspace} />
            )}
            {workspaceTab === 'student_community' && <CommunityPage />}
            {workspaceTab === 'student_profile' && <ProfileSettingsPage />}
          </>
        )}

        {user.role === 'admin' && (
          <>
            {workspaceTab.startsWith('admin_') && (
              <AdminPortalPages activeTab={workspaceTab} onNavigate={navigateWorkspace} />
            )}
            {workspaceTab === 'student_profile' && <ProfileSettingsPage />}
          </>
        )}
      </WorkspaceLayout>
    );
  }

  return (
    <PublicLayout
      currentPage={publicPage}
      onNavigate={navigatePublic}
      onGoToPortal={handleGoToPortal}
    >
      {publicPage === 'login' || publicPage === 'register' || publicPage === 'forgot' ? (
        <AuthPages mode={publicPage} onNavigate={navigatePublic} onAuthSuccess={handleAuthSuccess} />
      ) : (
        <LandingPage
          sectionView={publicPage}
          onNavigate={navigatePublic}
          isAuthenticated={Boolean(user)}
          onGoToPortal={handleGoToPortal}
        />
      )}
    </PublicLayout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <I18nProvider>
        <AppRouter />
      </I18nProvider>
    </AuthProvider>
  );
}
