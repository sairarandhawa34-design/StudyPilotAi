export type UserRole = 'student' | 'teacher' | 'admin';

export interface User {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  isDemo: boolean;
}

export interface Profile {
  user_id: number;
  avatar_url: string;
  institution: string;
  academic_level: string;
  daily_study_target_mins: number;
  preferred_language: string;
  bio: string;
}

export interface Subscription {
  plan_tier: 'free' | 'premium' | 'institution';
  status: string;
  doc_limit: number;
  ai_daily_limit: number;
}

export interface DocumentItem {
  id: number;
  user_id?: number;
  course_id?: number | null;
  title: string;
  original_filename: string;
  file_type: 'pdf' | 'docx' | 'txt' | 'md';
  file_size_bytes: number;
  subject: string;
  page_count: number;
  processing_status: 'uploading' | 'processing' | 'completed' | 'failed';
  error_message?: string;
  extracted_text?: string;
  has_file?: number | boolean;
  created_at: string;
}

export interface Citation {
  documentId: number;
  documentTitle: string;
  subject?: string;
  pageNumber: number;
  relevanceScore?: number;
  excerpt: string;
}

export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  citations_json?: string;
  mode?: string;
  created_at: string;
}

export interface NoteItem {
  id: number;
  document_id: number | null;
  subject: string;
  title: string;
  summary_mode: 'short' | 'detailed' | 'exam';
  content_markdown: string;
  updated_at: string;
}

export interface QuizItem {
  id: number;
  title: string;
  subject: string;
  chapter: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  time_limit_mins: number;
  question_count?: number;
  created_at: string;
}

export interface QuestionItem {
  id: number;
  quiz_id: number;
  question_type: 'mcq' | 'true_false' | 'short' | 'long';
  prompt: string;
  options_json: string;
  correct_answer: string;
  explanation: string;
  topic_tag: string;
}

export interface FlashcardItem {
  id: number;
  subject: string;
  question: string;
  answer: string;
  is_favorite: number;
  interval_days: number;
  correct_count: number;
  incorrect_count: number;
  next_review_at: string;
}

export interface StudyTask {
  id: number;
  subject: string;
  title: string;
  scheduled_date: string;
  duration_mins: number;
  priority: string;
  is_completed: number;
  reminder_enabled: number;
}

export interface StudyPlan {
  id: number;
  subject: string;
  exam_date: string;
  daily_target_mins: number;
  ai_strategy_summary: string;
}

export interface WeaknessReport {
  overallAveragePct: number;
  totalAttempts: number;
  weakSubjects: Array<{ subject: string; avgScore: number; attempts: number }>;
  weakChapters: Array<{ chapter: string; subject: string; avgScore: number; attempts: number }>;
  frequentlyMissedTopics: Array<{ topic: string; missCount: number; totalSeen: number; accuracyPct: number }>;
  trendHistory: Array<{ date: string; scorePct: number; quizTitle: string; subject: string }>;
  recommendations: Array<{
    severity: 'critical' | 'moderate' | 'strong';
    subject: string;
    chapter: string;
    message: string;
    recommendedDifficulty: 'Easy' | 'Medium' | 'Hard';
  }>;
  adaptivePaths: Array<{
    subject: string;
    currentMasteryPct: number;
    recommendedDifficulty: 'Easy' | 'Medium' | 'Hard';
    nextAction: string;
  }>;
}

export interface StudentAssignmentItem {
  id: number;
  course_id: number;
  course_code: string;
  course_title: string;
  subject: string;
  title: string;
  description: string;
  due_date: string;
  max_score: number;
  submission_id: number | null;
  submission_text: string | null;
  score: number | null;
  teacher_feedback: string | null;
  submitted_at: string | null;
}
