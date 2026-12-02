import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { PublicLayout, type PublicPageId } from './components/PublicLayout.tsx';
import { WorkspaceLayout, type WorkspaceTab } from './components/WorkspaceLayout.tsx';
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
  'admin_moderation',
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
  const { user } = useAuth();
  const initial = parseHashRoute();
  const [viewMode, setViewMode] = useState<'public' | 'workspace'>(initial.viewMode);
  const [publicPage, setPublicPage] = useState<PublicPageId>(initial.publicPage);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>(initial.workspaceTab || 'student_dashboard');

  const navigatePublic = (page: PublicPageId) => {
    setPublicPage(page);
    setViewMode('public');
    window.location.hash = page;
  };

  const navigateWorkspace = (tab: WorkspaceTab) => {
    setWorkspaceTab(tab);
    setViewMode('workspace');
    window.location.hash = `workspace/${tab}`;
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
        } else {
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
  }, [user]);

  useEffect(() => {
    if (!user && viewMode === 'workspace') {
      setViewMode('public');
      setPublicPage('login');
    } else if (user && viewMode === 'workspace' && !isTabAllowedForRole(workspaceTab, user.role)) {
      const fallback = defaultTabForRole(user.role);
      setWorkspaceTab(fallback);
      window.location.hash = `workspace/${fallback}`;
    }
  }, [user, viewMode, workspaceTab]);

  const handleAuthSuccess = (authedUser: User) => {
    const nextTab = defaultTabForRole(authedUser.role);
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

  if (viewMode === 'workspace' && user) {
    return (
      <WorkspaceLayout
        activeTab={workspaceTab}
        onSelectTab={navigateWorkspace}
        onBackHome={() => navigatePublic('home')}
      >
        {user.role === 'student' && (
          <>
            {workspaceTab === 'student_dashboard' && <StudentDashboard onNavigate={navigateWorkspace} />}
            {workspaceTab === 'student_documents' && <DocumentsPage onNavigate={navigateWorkspace} />}
            {workspaceTab === 'student_assistant' && <AssistantPage />}
            {workspaceTab === 'student_notes' && <NotesPage />}
            {workspaceTab === 'student_quiz' && <QuizPage />}
            {workspaceTab === 'student_flashcards' && <FlashcardsPage />}
            {workspaceTab === 'student_planner' && <PlannerPage />}
            {workspaceTab === 'student_analytics' && <AnalyticsPage />}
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
            {workspaceTab.startsWith('admin_') && <AdminPortalPages activeTab={workspaceTab} />}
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
        <LandingPage sectionView={publicPage} onNavigate={navigatePublic} />
      )}
    </PublicLayout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}
