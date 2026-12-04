import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Brain,
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Cpu,
  Database,
  FileText,
  GraduationCap,
  Layers,
  Mail,
  MapPin,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { PublicPageId } from '../components/PublicLayout.tsx';

interface LandingPageProps {
  sectionView: 'home' | 'features' | 'pricing' | 'about' | 'contact';
  onNavigate: (page: PublicPageId) => void;
  isAuthenticated?: boolean;
  onGoToPortal?: () => void;
}

const FAQS = [
  {
    q: 'Does StudyPilot AI answer general academic questions across all subjects, not just CS?',
    a: 'Yes! Ask anything across Mathematics, Physics, Chemistry, Biology, English Grammar & Essay Writing, General Knowledge, Pakistan Studies, Economics, History, or Programming (Python, Java, C++, JS). When you want answers strictly from your uploaded slides, switch scope to Documents Only or stay in Auto mode.',
  },
  {
    q: 'How does StudyPilot AI prevent invented citations when reading my files?',
    a: 'Every uploaded PDF, DOCX, PPTX, TXT, or MD file is parsed page/slide-by-slide, chunked, and embedded into vector storage. Document-grounded answers cite the exact file name and page/slide number, while general tutoring questions never fabricate PDF citations.',
  },
  {
    q: 'Can explanations be adjusted to my level or translated into Urdu?',
    a: 'Yes. Inside the AI Study Assistant you have 11 learning modes: Standard, Simple Language, Beginner Level, Step-by-Step, Examples, Detailed, Short Summary, Document Summarize, English, Urdu (with Roman Urdu input), and Exam Prep.',
  },
  {
    q: 'Are teachers and administrators supported separately from students?',
    a: 'Yes. StudyPilot AI enforces role-based access control. Teachers manage their own courses, lecture uploads, assignments, and enrolled student progress, while administrators oversee users, reported community posts, subscriptions, and AI service health.',
  },
];

const FEATURE_CARDS = [
  {
    category: 'student' as const,
    icon: Brain,
    title: 'Universal AI Study Assistant & RAG',
    desc: 'ChatGPT-style conversational tutor supporting all academic subjects in English, Urdu, and Roman Urdu—plus slide/page-cited answers from uploaded PDF, DOCX, and PPTX files.',
  },
  {
    category: 'student' as const,
    icon: FileText,
    title: 'AI Notes Generator',
    desc: 'Generate Short Summaries, Detailed Notes, or Exam Revision Guides—then edit, save, preview rendered Markdown, or download.',
  },
  {
    category: 'student' as const,
    icon: BookOpen,
    title: 'Timed AI Quiz Generator & AI Coaching',
    desc: 'Generate quizzes from uploaded documents OR any subject & topic. Includes auto-grading and personalized post-quiz AI remarks highlighting strengths, weak areas, and next steps.',
  },
  {
    category: 'student' as const,
    icon: Layers,
    title: 'Spaced-Repetition Flashcards',
    desc: 'Auto-generate active recall decks from lecture PDFs or any subject topic, favorite key concepts, and schedule daily reviews using SM-2 intervals.',
  },
  {
    category: 'student' as const,
    icon: Calendar,
    title: 'Exam-Aware Study Planner',
    desc: 'Set exam dates and daily availability. Generate schedules that allocate extra hours to detected weak chapters in a weekly calendar.',
  },
  {
    category: 'student' as const,
    icon: Target,
    title: 'Weakness Detection & Analytics',
    desc: 'Pinpoint chapters and topic tags below 70% accuracy from real quiz history and automatically adjust recommended quiz difficulty.',
  },
  {
    category: 'teacher' as const,
    icon: GraduationCap,
    title: 'Teacher Classroom & Course Portal',
    desc: 'Create structured courses with enrollment join codes, publish PDF/DOCX/PPTX lecture materials, assign timed quizzes, and grade student submissions.',
  },
  {
    category: 'teacher' as const,
    icon: TrendingUp,
    title: 'Authorized Class Progress Tracking',
    desc: 'Monitor enrolled student quiz averages and completion percentages across only the courses assigned to you.',
  },
  {
    category: 'admin' as const,
    icon: ShieldCheck,
    title: 'Self-Healing AI & Admin Console',
    desc: 'Automatic exponential-backoff retries, fallback model routing, latency telemetry, user governance, and community moderation.',
  },
];

const ROLE_PREVIEWS = {
  student: {
    label: 'Student Portal',
    headline: 'From lecture slides or any topic to measurable exam readiness',
    bullets: [
      'Upload PDF, DOCX, PPTX, TXT, or MD notes with live page & slide extraction',
      'Ask universal questions across all subjects (English, Urdu & Roman Urdu) or ground in files',
      'Generate Short, Detailed, or Exam notes plus timed quizzes with post-quiz AI remarks',
      'Track chapter weakness below 70% and follow adaptive SM-2 flashcard intervals',
    ],
    metricLabel: '11 AI Learning Modes',
  },
  teacher: {
    label: 'Teacher Portal',
    headline: 'Course distribution, quiz assignments, and grading in one place',
    bullets: [
      'Create academic courses with instant join codes for student enrollment',
      'Upload official PDF/DOCX course packets indexed for student RAG study',
      'Publish written assignments and assign auto-graded quizzes to classes',
      'Inspect performance metrics strictly for students enrolled in your courses',
    ],
    metricLabel: 'Course-Scoped RBAC Isolation',
  },
  admin: {
    label: 'Admin Console',
    headline: 'Platform governance, moderation, and self-healing AI telemetry',
    bullets: [
      'Activate or suspend accounts and adjust Free, Premium, or Institution tiers',
      'Review flagged Learning Community posts with dismiss or remove actions',
      'Monitor primary vs. fallback AI model latency, retries, and recovery rates',
      'Audit security events and tune upload limits and rate-limiting thresholds',
    ],
    metricLabel: 'Full System Observability',
  },
};

const COMPARISON_ROWS = [
  { feature: 'Uploaded PDF & DOCX Lecture Limit', free: '10 files', premium: '50 files', institution: '250 files' },
  { feature: 'Daily RAG Assistant Questions', free: '30 / day', premium: '200 / day', institution: '1,000 / day' },
  { feature: 'Page-Number Citations & Urdu Mode', free: 'Included', premium: 'Included', institution: 'Included' },
  { feature: 'AI Notes (Short, Detailed, Exam)', free: 'Short & Detailed', premium: 'All 3 Modes + Export', institution: 'All 3 Modes + Export' },
  { feature: 'Quiz Formats (MCQ, T/F, Short, Long)', free: 'MCQ & True/False', premium: 'All 4 Formats', institution: 'All 4 Formats' },
  { feature: 'Weakness Detection & Adaptive Path', free: 'Basic Summary', premium: 'Full Diagnostics', institution: 'Full + Cohort View' },
  { feature: 'Teacher Course & Assignment Tools', free: '—', premium: '—', institution: 'Included' },
  { feature: 'Admin Console & AI Telemetry Logs', free: '—', premium: '—', institution: 'Included' },
];

export function LandingPage({ sectionView, onNavigate, isAuthenticated, onGoToPortal }: LandingPageProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [activeRoleTab, setActiveRoleTab] = useState<'student' | 'teacher' | 'admin'>('student');
  const [featureCategory, setFeatureCategory] = useState<'all' | 'student' | 'teacher' | 'admin'>('all');
  const [annualBilling, setAnnualBilling] = useState(false);

  const [contactForm, setContactForm] = useState({ name: '', email: '', subject: 'Academic Demo Inquiry', message: '' });
  const [contactState, setContactState] = useState<{ status: 'idle' | 'submitting' | 'sent' | 'error'; msg: string }>({
    status: 'idle',
    msg: '',
  });

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactState({ status: 'submitting', msg: '' });
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(contactForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send message.');
      setContactState({ status: 'sent', msg: data.message });
      setContactForm({ name: '', email: '', subject: 'Academic Demo Inquiry', message: '' });
    } catch (err) {
      setContactState({ status: 'error', msg: err instanceof Error ? err.message : 'Failed to send.' });
    }
  };

  const pricingPlans = [
    {
      name: 'Free Plan',
      audience: 'For individual exam prep',
      monthly: 0,
      cta: 'Start Free',
      featured: false,
      limits: [
        'Up to 10 uploaded PDF/DOCX documents',
        '30 daily RAG study assistant questions',
        'Short & Detailed AI notes generation',
        'Standard MCQ & True/False quizzes',
        'Basic task & exam study planner',
      ],
    },
    {
      name: 'Premium Plan',
      audience: 'For full-semester mastery',
      monthly: 12,
      cta: 'Explore Premium',
      featured: true,
      limits: [
        'Up to 50 uploaded lecture documents',
        '200 daily RAG questions + Urdu translation',
        'Exam revision notes & custom editable library',
        'All 4 quiz types + Weakness Detection analytics',
        'Adaptive learning path & extended quiz history',
      ],
    },
    {
      name: 'Institution Plan',
      audience: 'For departments & faculty',
      monthly: 49,
      cta: 'Choose Institution',
      featured: false,
      limits: [
        '250 course document uploads',
        'Dedicated Teacher Portal & course enrollment codes',
        'Assignments, grading & student progress tracking',
        'Admin console & community moderation tools',
        'Self-healing AI reliability & audit logs',
      ],
    },
  ];

  // DEDICATED ABOUT PAGE
  if (sectionView === 'about') {
    return (
      <div className="max-w-7xl mx-auto px-6 py-16 space-y-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-5">
            <p className="text-sm font-semibold text-blue-600 dark:text-blue-400">About StudyPilot AI</p>
            <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
              Built to turn dense lecture slides into clear, measurable exam readiness.
            </h1>
            <p className="text-lg text-slate-600 dark:text-slate-300 leading-relaxed">
              StudyPilot AI is a full-stack educational platform engineered for university, college, and school learners. Instead of offering generic AI chat detached from your coursework, every explanation, note, quiz, and study schedule is anchored directly to your own PDF and DOCX materials.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0"
              >
                Try Interactive Demo
              </button>
              <button
                type="button"
                onClick={() => onNavigate('features')}
                className="px-5 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg whitespace-nowrap shrink-0"
              >
                Explore All Features
              </button>
            </div>
          </div>
          <div className="lg:col-span-5 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <img
              src="/src/assets/images/feature_rag_assistant_1796224325386.jpg"
              alt="Lecture binders and tablet displaying structured study diagrams"
              referrerPolicy="no-referrer"
              className="w-full aspect-[4/3] object-cover"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            {
              icon: Database,
              num: '01. Grounded Vector RAG',
              desc: 'Documents are parsed page-by-page, sanitized against prompt injection, split into overlapping chunks, and indexed with semantic embeddings.',
            },
            {
              icon: Target,
              num: '02. Diagnostic Mastery',
              desc: 'Recorded quiz scores feed a deterministic Weakness Detection Engine that identifies chapters below 70% and calibrates quiz difficulty.',
            },
            {
              icon: Cpu,
              num: '03. Self-Healing AI Layer',
              desc: 'Automatic retries with exponential backoff and seamless fallback model routing keep academic tools available under load.',
            },
            {
              icon: ShieldCheck,
              num: '04. Role-Isolated Portals',
              desc: 'Dedicated Student, Teacher, and Administrator workspaces enforce least-privilege access across courses, grades, and system telemetry.',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.num} className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <Icon className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">{item.num}</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{item.desc}</p>
              </div>
            );
          })}
        </div>

        <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2">
            <h3 className="text-xl font-bold text-slate-900 dark:text-white">Explore Student, Teacher & Admin Portals</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Sign in with one click using our clearly labeled demo accounts, or register a new academic profile in seconds.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0"
          >
            Open Demo & Login
          </button>
        </div>
      </div>
    );
  }

  const filteredFeatures = FEATURE_CARDS.filter((f) => featureCategory === 'all' || f.category === featureCategory);

  return (
    <div>
      {/* HERO SECTION (Shown on Home) */}
      {sectionView === 'home' && (
        <section className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#090F20] sp-hero-wash">
          <div className="max-w-7xl mx-auto px-6 py-14 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
                <div className="text-sm font-semibold text-violet-700 dark:text-violet-300">
                  StudyPilot AI · Universal Academic Learning Platform
                </div>
                <h1 className="text-[clamp(2.25rem,4vw,3.5rem)] font-extrabold tracking-tight leading-[1.1] text-[#0F172A] dark:text-white text-balance">
                  Learn Smarter. Prepare Better. Achieve More.
                </h1>
                <p className="text-base md:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                  Ask our universal AI tutor any question across sciences, math, programming, English, and Urdu—or upload PDF, DOCX, and PPTX slides for page-cited explanations, AI notes, diagnostic quizzes, and study schedules.
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={() => (isAuthenticated && onGoToPortal ? onGoToPortal() : onNavigate('register'))}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold rounded-xl sp-gradient-btn whitespace-nowrap shrink-0"
                  >
                    {isAuthenticated ? 'Open Study Workspace' : 'Start Studying Free'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('login')}
                    className="px-5 py-3 text-sm font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-violet-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    Sign In / Demo Accounts
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-1">
                  <span>All Academic Subjects</span>
                  <span aria-hidden="true">·</span>
                  <span>PDF, DOCX & PPTX</span>
                  <span aria-hidden="true">·</span>
                  <span>English, Urdu & Roman Urdu</span>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="h-full min-h-[300px] rounded-2xl overflow-hidden border border-violet-200/70 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 shadow-lg shadow-blue-950/5">
                  <img
                    src="/src/assets/images/hero_study_workspace_1796224325541.jpg"
                    alt="University student study desk with laptop and textbooks"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>

            {/* 4-column summary strip directly below hero split */}
            <div className="mt-12 pt-8 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                { label: 'Document Ingestion', value: 'PDF · DOCX · PPTX', note: 'Page & slide-level RAG indexing' },
                { label: 'Tutor Modalities', value: '11 Modes', note: 'Simple, Beginner, Steps, Urdu, Exam Prep' },
                { label: 'Universal Curriculum', value: 'All Subjects', note: 'Science, Math, Coding, English & GK' },
                { label: 'Post-Quiz Coaching', value: 'AI Remarks', note: 'Strengths, weak tags & study plan' },
              ].map((stat) => (
                <div key={stat.label} className="space-y-1">
                  <div className="text-xs font-medium text-violet-700 dark:text-violet-300">{stat.label}</div>
                  <div className="text-2xl font-bold text-[#0F172A] dark:text-white tabular-nums">{stat.value}</div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">{stat.note}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* PROJECT INTRODUCTION + INTERACTIVE ROLE SWITCHER (Home) */}
      {sectionView === 'home' && (
        <section className="max-w-7xl mx-auto px-6 pt-16 pb-6">
          <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-sm font-semibold text-indigo-600 dark:text-indigo-400">One Platform · Three Role Portals</p>
              <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                Designed for individual learners, course instructors, and academic admins
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Switch below to preview what each role accesses inside StudyPilot AI with full role-based permission isolation.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {(['student', 'teacher', 'admin'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setActiveRoleTab(r)}
                    className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      activeRoleTab === r
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {ROLE_PREVIEWS[r].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 p-6 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  {ROLE_PREVIEWS[activeRoleTab].label}
                </span>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {ROLE_PREVIEWS[activeRoleTab].metricLabel}
                </span>
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                {ROLE_PREVIEWS[activeRoleTab].headline}
              </h3>
              <ul className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
                {ROLE_PREVIEWS[activeRoleTab].bullets.map((b) => (
                  <li key={b} className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* DEDICATED FEATURES HEADER */}
      {sectionView === 'features' && (
        <section className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
          <div className="max-w-7xl mx-auto px-6 py-14 space-y-5">
            <p className="text-sm font-semibold text-blue-600 dark:text-blue-400">Platform Capabilities</p>
            <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-slate-900 dark:text-white max-w-3xl text-balance">
              Every tool students, teachers, and admins need in one cohesive academic suite.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
              Explore our retrieval-augmented study assistant, automated note and quiz generators, SM-2 flashcards, weakness diagnostics, and classroom management workflows.
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              {[
                { id: 'all' as const, label: 'All Capabilities (9)' },
                { id: 'student' as const, label: 'Student AI Suite (6)' },
                { id: 'teacher' as const, label: 'Teacher Portal (2)' },
                { id: 'admin' as const, label: 'Admin & Self-Healing AI (1)' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setFeatureCategory(cat.id)}
                  className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    featureCategory === cat.id
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* HOW IT WORKS + FEATURES OVERVIEW */}
      {(sectionView === 'home' || sectionView === 'features') && (
        <section className="max-w-7xl mx-auto px-6 py-16 space-y-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-5 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <img
                src="/src/assets/images/feature_rag_assistant_1796224325386.jpg"
                alt="Lecture binders and tablet displaying structured algorithm study diagrams"
                referrerPolicy="no-referrer"
                className="w-full aspect-[4/3] object-cover"
              />
            </div>
            <div className="lg:col-span-7 space-y-6">
              <div className="space-y-2">
                <p className="text-sm font-semibold text-blue-600 dark:text-blue-400">How StudyPilot AI Works</p>
                <h2 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                  From raw lecture files to targeted exam mastery in three steps
                </h2>
              </div>
              <div className="space-y-5 divide-y divide-slate-200 dark:divide-slate-800">
                {[
                  {
                    step: '01. Upload & Index Lecture Materials',
                    text: 'Upload PDFs or DOCX slides organized by subject. StudyPilot AI extracts text page-by-page, filters prompt injection attempts, and indexes vector chunks.',
                  },
                  {
                    step: '02. Ask Questions, Generate Notes & Quizzes',
                    text: 'Chat with your lectures with exact page citations, translate explanations into Urdu, build Short/Detailed/Exam notes, or generate timed quizzes and flashcards.',
                  },
                  {
                    step: '03. Detect Weaknesses & Adapt Your Schedule',
                    text: 'Real quiz scores feed the Weakness Detection Engine to highlight exact topics below 70% and prioritize them in your personalized AI study calendar.',
                  },
                ].map((item, idx) => (
                  <div key={item.step} className={idx > 0 ? 'pt-5' : ''}>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">{item.step}</h3>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{item.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Complete Academic Suite Grid */}
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="max-w-2xl space-y-2">
                <p className="text-sm font-semibold text-indigo-600 dark:text-indigo-400">Complete Academic Suite</p>
                <h2 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                  Every tool required for daily study and semester exams
                </h2>
              </div>
              {sectionView === 'home' && (
                <button
                  type="button"
                  onClick={() => onNavigate('features')}
                  className="text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Explore Feature Matrix →
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {(sectionView === 'features' ? filteredFeatures : FEATURE_CARDS).map((feat, idx) => {
                const Icon = feat.icon;
                const spanTwo = sectionView === 'home' && idx === 0;
                return (
                  <button
                    key={feat.title}
                    type="button"
                    onClick={() => (isAuthenticated && onGoToPortal ? onGoToPortal() : onNavigate('login'))}
                    className={`${spanTwo ? 'md:col-span-2' : ''} text-start p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 transition-colors space-y-3`}
                  >
                    <div className="flex items-center justify-between">
                      <Icon className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 capitalize">
                        {feat.category} suite
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">{feat.title}</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{feat.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* BENEFITS FOR STUDENTS SECTION (Home) */}
      {sectionView === 'home' && (
        <section className="max-w-7xl mx-auto px-6 pb-16 space-y-8">
          <div className="max-w-2xl space-y-2">
            <p className="text-sm font-semibold text-blue-600 dark:text-blue-400">Benefits for Students</p>
            <h2 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              Measurable study habits instead of last-minute cramming
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                icon: Sparkles,
                title: 'Zero Syllabus Drift',
                desc: 'Every RAG response stays grounded in your instructor’s slides with verifiable page numbers.',
              },
              {
                icon: Clock,
                title: 'Hours Saved Weekly',
                desc: 'Convert 60-page PDFs into structured Exam Revision notes and flashcards in seconds.',
              },
              {
                icon: Activity,
                title: 'Focused Weak-Spot Drills',
                desc: 'Stop re-studying what you already know—target topics under 70% mastery first.',
              },
              {
                icon: Users,
                title: 'Peer & Faculty Alignment',
                desc: 'Discuss tough questions in subject groups and complete teacher-assigned course quizzes.',
              },
            ].map((b) => {
              const Icon = b.icon;
              return (
                <div key={b.title} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <Icon className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{b.title}</h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{b.desc}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* SAMPLE TESTIMONIALS (Shown on Home) */}
      {sectionView === 'home' && (
        <section className="border-y border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50">
          <div className="max-w-7xl mx-auto px-6 py-16 space-y-12">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2">
                <p className="text-sm font-semibold text-blue-600 dark:text-blue-400">
                  Sample Testimonials (Illustrative Examples)
                </p>
                <h2 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Designed around real student and faculty workflows
                </h2>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Sample feedback illustrating target academic use cases
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  name: 'Aisha Khan',
                  role: 'BSCS Student · Sample Profile',
                  avatar: '/src/assets/images/avatar_student_aisha_1796224327245.jpg',
                  quote:
                    'Before finals, the weakness detector flagged my 45% score in Database Normalization and built a two-day 1NF/2NF/3NF drill plan that lifted my mock score above 85%.',
                },
                {
                  name: 'Daniel Brooks',
                  role: 'Engineering Undergraduate · Sample Profile',
                  avatar: '/src/assets/images/avatar_student_daniel_1796224326701.jpg',
                  quote:
                    'Having exact page numbers next to every AI answer saves hours of scrolling through 90-slide Operating Systems decks when revising virtual memory.',
                },
                {
                  name: 'Dr. Sara Ahmed',
                  role: 'CS Lecturer · Sample Profile',
                  avatar: '/src/assets/images/avatar_professor_sara_1796224327613.jpg',
                  quote:
                    'Uploading course packets into the Teacher Portal lets me see which chapters students struggle with most before the midterm review lecture.',
                },
              ].map((t) => (
                <div key={t.name} className="p-6 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-6">
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">"{t.quote}"</p>
                  <div className="flex items-center gap-3">
                    <img
                      src={t.avatar}
                      alt={t.name}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                    />
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">{t.name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{t.role}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* PRICING PLANS */}
      {(sectionView === 'home' || sectionView === 'pricing') && (
        <section className="max-w-7xl mx-auto px-6 py-16 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="max-w-2xl space-y-2">
              <p className="text-sm font-semibold text-blue-600 dark:text-blue-400">Pricing & Access Tiers</p>
              <h2 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                Transparent plans for individual learners and universities
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Payment-ready architecture. Live paid upgrades activate once gateway credentials (STRIPE_SECRET_KEY) are connected.
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start">
              <button
                type="button"
                onClick={() => setAnnualBilling(false)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  !annualBilling
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setAnnualBilling(true)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  annualBilling
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Annual (Save 20%)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {pricingPlans.map((plan) => {
              const displayPrice =
                plan.monthly === 0 ? '$0' : annualBilling ? `$${Math.round(plan.monthly * 0.8)}` : `$${plan.monthly}`;
              return (
                <div
                  key={plan.name}
                  className={`p-6 rounded-xl flex flex-col justify-between gap-6 bg-white dark:bg-slate-900 border ${
                    plan.featured
                      ? 'border-blue-600 ring-1 ring-blue-600'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="space-y-4">
                    <div>
                      <div className="text-xs font-medium text-blue-600 dark:text-blue-400">{plan.audience}</div>
                      <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-1">{plan.name}</h3>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                        {displayPrice}
                      </span>
                      <span className="text-sm text-slate-500 dark:text-slate-400">
                        {plan.monthly > 0 && annualBilling ? '/mo billed yearly' : '/month'}
                      </span>
                    </div>
                    <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
                      {plan.limits.map((lim) => (
                        <li key={lim} className="flex items-start gap-2.5">
                          <Check className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                          <span>{lim}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => (isAuthenticated && onGoToPortal ? onGoToPortal() : onNavigate('register'))}
                    className={`w-full py-2.5 px-4 text-sm font-semibold rounded-lg transition-colors ${
                      plan.featured
                        ? 'bg-blue-600 hover:bg-blue-700 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white'
                    }`}
                  >
                    {isAuthenticated ? 'Open Workspace' : plan.cta}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Full Comparison Matrix on Dedicated Pricing Page */}
          {sectionView === 'pricing' && (
            <div className="space-y-4 pt-6">
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">Detailed Plan Comparison</h3>
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
                <table className="w-full text-start text-sm">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-3.5 px-4 font-semibold">Capability</th>
                      <th className="py-3.5 px-4 font-semibold">Free</th>
                      <th className="py-3.5 px-4 font-semibold text-blue-600 dark:text-blue-400">Premium</th>
                      <th className="py-3.5 px-4 font-semibold">Institution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {COMPARISON_ROWS.map((row) => (
                      <tr key={row.feature}>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">{row.feature}</td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400 tabular-nums">{row.free}</td>
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white tabular-nums">{row.premium}</td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400 tabular-nums">{row.institution}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* FAQ SECTION (Shown on Home & Pricing) */}
      {(sectionView === 'home' || sectionView === 'pricing') && (
        <section className="max-w-4xl mx-auto px-6 py-12 space-y-6">
          <div className="space-y-2">
            <p className="text-sm font-semibold text-blue-600 dark:text-blue-400">Frequently Asked Questions</p>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Architecture & academic workflow answers</h2>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
            {FAQS.map((item, idx) => (
              <div key={item.q} className="py-4">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 text-start font-semibold text-slate-900 dark:text-white text-sm md:text-base"
                >
                  <span>{item.q}</span>
                  <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
                </button>
                {openFaq === idx && (
                  <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{item.a}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* CONTACT SECTION */}
      {(sectionView === 'home' || sectionView === 'contact') && (
        <section className="max-w-6xl mx-auto px-6 py-16 space-y-10">
          {sectionView === 'contact' && (
            <div className="max-w-3xl space-y-3">
              <p className="text-sm font-semibold text-blue-600 dark:text-blue-400">Get in Touch</p>
              <h1 className="text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
                Contact the StudyPilot AI team
              </h1>
              <p className="text-base text-slate-600 dark:text-slate-300">
                Reach out for institutional onboarding, faculty classroom access, or technical questions about our RAG and analytics pipeline.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-10 p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="md:col-span-5 space-y-6">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-blue-600 dark:text-blue-400">
                  <Users className="w-4 h-4" />
                  <span>Contact StudyPilot AI</span>
                </div>
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
                  Questions about campus deployment or project architecture?
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Send an inquiry directly to our team. Messages are validated and stored in the platform database for review.
                </p>
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                <div className="flex items-center gap-2.5">
                  <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>academic-support@studypilot.ai</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>University Innovation Lab · Academic SaaS Suite</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>Typical academic inquiry response within 1 business day</span>
                </div>
              </div>
            </div>

            <form onSubmit={handleContactSubmit} className="md:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={contactForm.name}
                    onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                    placeholder="Ayesha Siddiqui"
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Email Address</label>
                  <input
                    type="email"
                    required
                    value={contactForm.email}
                    onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                    placeholder="you@university.edu"
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Subject</label>
                <input
                  type="text"
                  value={contactForm.subject}
                  onChange={(e) => setContactForm({ ...contactForm, subject: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Message</label>
                <textarea
                  rows={4}
                  required
                  value={contactForm.message}
                  onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                  placeholder="Tell us about your courses, department, or question..."
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
                />
              </div>
              {contactState.status === 'error' && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                  {contactState.msg}
                </div>
              )}
              {contactState.status === 'sent' && (
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
                  {contactState.msg}
                </div>
              )}
              <button
                type="submit"
                disabled={contactState.status === 'submitting'}
                className="px-5 py-2.5 text-sm font-semibold rounded-xl sp-gradient-btn disabled:opacity-60"
              >
                {contactState.status === 'submitting' ? 'Sending...' : 'Send Message'}
              </button>
            </form>
          </div>
        </section>
      )}
    </div>
  );
}
