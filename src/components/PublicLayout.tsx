import React, { useState } from 'react';
import { Menu, X, Sun, Moon } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';

export type PublicPageId = 'home' | 'features' | 'pricing' | 'about' | 'contact' | 'login' | 'register' | 'forgot';

interface PublicLayoutProps {
  currentPage: PublicPageId;
  onNavigate: (page: PublicPageId) => void;
  onGoToPortal: () => void;
  children: React.ReactNode;
}

export function PublicLayout({ currentPage, onNavigate, onGoToPortal, children }: PublicLayoutProps) {
  const { user, darkMode, toggleDarkMode } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: Array<{ id: PublicPageId; label: string }> = [
    { id: 'home', label: 'Home' },
    { id: 'features', label: 'Features' },
    { id: 'pricing', label: 'Pricing' },
    { id: 'about', label: 'About' },
    { id: 'contact', label: 'Contact' },
  ];

  const handleNav = (id: PublicPageId) => {
    onNavigate(id);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8FC] text-slate-900 dark:bg-[#070B16] dark:text-slate-100">
      {/* Strictly 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#0B1224]/95 backdrop-blur border-b border-slate-200/80 dark:border-slate-800/90">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single clean text element wordmark */}
          <button
            type="button"
            onClick={() => handleNav('home')}
            className="text-lg font-bold tracking-tight bg-gradient-to-r from-[#0F172A] via-blue-700 to-violet-700 dark:from-white dark:via-blue-300 dark:to-violet-300 bg-clip-text text-transparent whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600 rounded"
          >
            StudyPilot AI
          </button>

          {/* Zone 2: 5 concise single-line text nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-blue-600 dark:hover:text-violet-300 ${
                  currentPage === item.id ? 'text-blue-700 dark:text-violet-300 font-semibold underline underline-offset-8 decoration-2 decoration-violet-500' : ''
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="hidden md:flex items-center shrink-0">
            {user ? (
              <button
                type="button"
                onClick={onGoToPortal}
                className="px-4 py-2 text-sm font-semibold rounded-lg sp-gradient-btn whitespace-nowrap shrink-0"
              >
                Open Workspace
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleNav('login')}
                className="px-4 py-2 text-sm font-semibold rounded-lg sp-gradient-btn whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>

          {/* Mobile menu toggle */}
          <button
            type="button"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="md:hidden p-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-6 py-4 space-y-2">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className="block w-full text-start py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-blue-600"
              >
                {item.label}
              </button>
            ))}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              {user ? (
                <button
                  type="button"
                  onClick={onGoToPortal}
                  className="flex-1 py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 rounded-lg"
                >
                  Open Workspace
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => handleNav('login')}
                    className="flex-1 py-2.5 px-4 text-sm font-semibold text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNav('register')}
                    className="flex-1 py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 rounded-lg"
                  >
                    Create Account
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224]">
        <div className="max-w-7xl mx-auto px-6 py-12 grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="md:col-span-2 space-y-3">
            <div className="text-lg font-bold bg-gradient-to-r from-[#0F172A] via-blue-700 to-violet-700 dark:from-white dark:via-blue-300 dark:to-violet-300 bg-clip-text text-transparent">
              StudyPilot AI
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md leading-relaxed">
              Universal AI learning platform across sciences, humanities, programming, and languages. Turn PDF, DOCX, and PPTX lectures into cited explanations, exam notes, diagnostic quizzes, and personalized study schedules.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={toggleDarkMode}
                className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-violet-50 dark:hover:bg-slate-800 transition-colors"
              >
                {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-violet-600" />}
                {darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">Platform</div>
            <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <li><button type="button" onClick={() => handleNav('features')} className="hover:text-blue-600">Features Overview</button></li>
              <li><button type="button" onClick={() => handleNav('pricing')} className="hover:text-blue-600">Subscription Plans</button></li>
              <li><button type="button" onClick={() => handleNav('about')} className="hover:text-blue-600">Project Vision</button></li>
              <li><button type="button" onClick={() => handleNav('contact')} className="hover:text-blue-600">Contact Us</button></li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">Account Access</div>
            <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <li><button type="button" onClick={() => handleNav('login')} className="hover:text-blue-600">Student & Faculty Login</button></li>
              <li><button type="button" onClick={() => handleNav('register')} className="hover:text-blue-600">Create Free Account</button></li>
              <li><button type="button" onClick={() => handleNav('forgot')} className="hover:text-blue-600">Reset Password</button></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-slate-200 dark:border-slate-800 py-5 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
          © {new Date().getFullYear()} StudyPilot AI · Academic Learning Platform · BSCS Final Year Project
        </div>
      </footer>
    </div>
  );
}
