import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Clock,
  Copy,
  Eraser,
  FileText,
  Globe,
  Layers,
  Loader2,
  Menu,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { ApiRequestError, useAuth } from '../../context/AuthContext.tsx';
import type { WorkspaceNavContext } from '../../components/WorkspaceLayout.tsx';
import { MarkdownRenderer } from '../../components/MarkdownRenderer.tsx';
import { ASSISTANT_STARTERS, UNIVERSAL_SUBJECTS } from '../../constants/subjects.ts';
import type {
  AnswerSource,
  AssistantMode,
  AssistantScopeMode,
  ChatMessage,
  Citation,
  DocumentItem,
} from '../../types/index.ts';

interface ConversationItem {
  id: number;
  title: string;
  document_id: number | null;
  subject: string;
  updated_at: string;
}

interface ResponseMeta {
  modelUsed: string;
  latencyMs: number;
  fallbackUsed: boolean;
  retries?: number;
  answerSource?: AnswerSource;
}

interface AssistantErrorState {
  message: string;
  code?: string;
  limitType?: string;
  modelTried?: string;
  quotaMetric?: string;
  quotaLimit?: string;
}

const MODES: Array<{ id: AssistantMode; label: string }> = [
  { id: 'standard', label: 'Standard' },
  { id: 'simple', label: 'Simple English' },
  { id: 'beginner', label: 'Beginner' },
  { id: 'step_by_step', label: 'Step-by-Step' },
  { id: 'examples', label: 'With Examples' },
  { id: 'detailed', label: 'Detailed' },
  { id: 'short', label: 'Short Answer' },
  { id: 'summarize', label: 'Summarize' },
  { id: 'urdu', label: 'Urdu' },
  { id: 'english', label: 'Academic English' },
  { id: 'exam_prep', label: 'Exam Prep' },
];

function formatLimitBadge(limitType?: string): string | null {
  switch (limitType) {
    case 'RPM_LIMIT':
      return 'RPM Rate Limit';
    case 'TPM_LIMIT':
      return 'TPM Token Limit';
    case 'RPD_QUOTA_EXHAUSTED':
      return 'Daily Quota Exhausted (RPD)';
    case 'FREE_TIER_QUOTA_ZERO':
      return 'Free-Tier Quota Unavailable';
    case 'SERVER_OVERLOAD':
      return 'Temporary 503 Overload';
    case 'RATE_LIMITED':
      return 'Rate Limited (429)';
    case 'INVALID_KEY':
    case 'MISSING_KEY':
      return 'API Key Configuration';
    default:
      return null;
  }
}

function formatAnswerSourceLabel(source?: string): { text: string; tone: string } | null {
  if (source === 'general_ai') {
    return {
      text: 'Universal Academic AI',
      tone: 'text-violet-700 dark:text-violet-300',
    };
  }
  if (source === 'mixed') {
    return {
      text: 'Document RAG + General AI',
      tone: 'text-indigo-700 dark:text-indigo-300',
    };
  }
  if (source === 'document_rag') {
    return {
      text: 'Document RAG (Verified)',
      tone: 'text-blue-700 dark:text-blue-300',
    };
  }
  return null;
}

export function AssistantPage({ navContext }: { navContext?: WorkspaceNavContext | null }) {
  const { apiFetch } = useAuth();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [lastMeta, setLastMeta] = useState<ResponseMeta | null>(null);

  // Scope filter encodes: 'auto' | 'general' | 'documents' | 'doc:<id>'
  const [scopeFilter, setScopeFilter] = useState<string>('auto');
  const [subjectFocus, setSubjectFocus] = useState<string>('All Subjects');
  const [mode, setMode] = useState<AssistantMode>('standard');
  const [question, setQuestion] = useState('');
  const [lastFailedQuestion, setLastFailedQuestion] = useState('');
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [sending, setSending] = useState(false);
  const [sendingSeconds, setSendingSeconds] = useState(0);
  const [retryCooldownSec, setRetryCooldownSec] = useState(0);
  const [errorState, setErrorState] = useState<AssistantErrorState | null>(null);

  const [mobileSessionsOpen, setMobileSessionsOpen] = useState(false);
  const [renamingConvId, setRenamingConvId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState<number | null>(null);
  const [clearingChat, setClearingChat] = useState(false);

  const navContextRef = useRef(navContext);
  navContextRef.current = navContext;
  const sendingRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    void apiFetch<{ documents?: DocumentItem[] }>('/api/documents?includeEnrolled=true')
      .then((d) =>
        setDocuments(Array.isArray(d?.documents) ? d.documents.filter((doc) => doc.processing_status === 'completed') : [])
      )
      .catch((err) => {
        setErrorState({
          message: err instanceof Error ? err.message : 'Unable to load your indexed lecture documents.',
        });
      });
    const hasInitialNavTarget = Boolean(navContextRef.current?.docId || navContextRef.current?.prompt);
    void loadConversations(null, !hasInitialNavTarget);
  }, []);

  useEffect(() => {
    if (!navContext) return;
    if (navContext.docId) {
      setScopeFilter(`doc:${navContext.docId}`);
    }
    if (navContext.subject) {
      setSubjectFocus(navContext.subject);
    }
    if (navContext.prompt) {
      setActiveConvId(null);
      setMessages([]);
      setQuestion(navContext.prompt);
    }
  }, [navContext]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [question]);

  useEffect(() => {
    if (!sending) {
      setSendingSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setSendingSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [sending]);

  useEffect(() => {
    if (retryCooldownSec <= 0) return;
    const timer = setInterval(() => {
      setRetryCooldownSec((s) => (s > 1 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [retryCooldownSec]);

  const loadConversations = async (preserveActiveId?: number | null, autoSelectFirst = false) => {
    try {
      const data = await apiFetch<{ conversations?: ConversationItem[] }>('/api/assistant/conversations');
      const list = Array.isArray(data?.conversations) ? data.conversations : [];
      setConversations(list);
      if (autoSelectFirst && list.length > 0 && !preserveActiveId) {
        await selectConversation(list[0].id, list[0]);
      }
    } catch (err) {
      setErrorState({
        message: err instanceof Error ? err.message : 'Failed to load study sessions.',
      });
    } finally {
      setLoadingSessions(false);
    }
  };

  const selectConversation = async (convId: number, convObj?: ConversationItem) => {
    setActiveConvId(convId);
    setLastMeta(null);
    setErrorState(null);
    setMobileSessionsOpen(false);
    const targetConv = convObj || conversations.find((c) => c.id === convId);
    if (targetConv) {
      setScopeFilter(targetConv.document_id ? `doc:${targetConv.document_id}` : 'auto');
      setSubjectFocus(targetConv.subject || 'All Subjects');
    }
    try {
      const data = await apiFetch<{ messages?: ChatMessage[] }>(`/api/assistant/conversations/${convId}/messages`);
      setMessages(Array.isArray(data?.messages) ? data.messages : []);
    } catch (err) {
      setMessages([]);
      setErrorState({
        message: err instanceof Error ? err.message : 'Failed to load conversation messages.',
      });
    }
  };

  const startNewChat = () => {
    setActiveConvId(null);
    setMessages([]);
    setLastMeta(null);
    setErrorState(null);
    setLastFailedQuestion('');
    setRetryCooldownSec(0);
    setMobileSessionsOpen(false);
  };

  const handleRenameSubmit = async (convId: number) => {
    const clean = renameValue.trim();
    if (!clean) {
      setRenamingConvId(null);
      return;
    }
    try {
      const res = await apiFetch<{ conversation: ConversationItem }>(`/api/assistant/conversations/${convId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: clean }),
      });
      setConversations((prev) => prev.map((c) => (c.id === convId ? res.conversation : c)));
      setRenamingConvId(null);
    } catch (err) {
      setErrorState({ message: err instanceof Error ? err.message : 'Rename failed.' });
    }
  };

  const handleDeleteConversation = async (convId: number) => {
    try {
      await apiFetch(`/api/assistant/conversations/${convId}`, { method: 'DELETE' });
      const remaining = conversations.filter((c) => c.id !== convId);
      setConversations(remaining);
      if (activeConvId === convId) {
        if (remaining.length > 0) {
          await selectConversation(remaining[0].id, remaining[0]);
        } else {
          startNewChat();
        }
      }
    } catch (err) {
      setErrorState({ message: err instanceof Error ? err.message : 'Could not delete conversation.' });
    }
  };

  const handleClearMessages = async () => {
    if (!activeConvId || clearingChat || (Array.isArray(messages) ? messages.length : 0) === 0) return;
    setClearingChat(true);
    try {
      await apiFetch(`/api/assistant/conversations/${activeConvId}/messages`, { method: 'DELETE' });
      setMessages([]);
      setLastMeta(null);
    } catch (err) {
      setErrorState({ message: err instanceof Error ? err.message : 'Could not clear messages.' });
    } finally {
      setClearingChat(false);
    }
  };

  const resolveScopePayload = (): { scopeMode: AssistantScopeMode; documentId: number | null } => {
    if (scopeFilter === 'general') {
      return { scopeMode: 'general', documentId: null };
    }
    if (scopeFilter === 'documents') {
      return { scopeMode: 'documents', documentId: null };
    }
    if (scopeFilter.startsWith('doc:')) {
      const id = Number(scopeFilter.slice(4));
      return { scopeMode: 'documents', documentId: Number.isFinite(id) && id > 0 ? id : null };
    }
    return { scopeMode: 'auto', documentId: null };
  };

  const submitQuestion = async (promptText: string, options?: { regenerate?: boolean }) => {
    const trimmed = promptText.trim();
    if (!trimmed || sendingRef.current || retryCooldownSec > 0) return;
    sendingRef.current = true;
    setErrorState(null);
    setLastFailedQuestion('');
    setSending(true);
    const { scopeMode, documentId } = resolveScopePayload();
    try {
      const res = await apiFetch<{
        conversationId: number;
        messages?: ChatMessage[];
        meta?: ResponseMeta;
      }>('/api/assistant/ask', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: activeConvId || undefined,
          question: trimmed,
          mode,
          scopeMode,
          documentId,
          subject: subjectFocus,
          regenerate: Boolean(options?.regenerate),
        }),
      });
      setActiveConvId(res.conversationId);
      setMessages(Array.isArray(res?.messages) ? res.messages : []);
      setLastMeta(res.meta || null);
      if (!options?.regenerate) {
        setQuestion('');
      }
      setRetryCooldownSec(0);
      await loadConversations(res.conversationId, false);
    } catch (err) {
      setLastFailedQuestion(trimmed);
      if (err instanceof ApiRequestError) {
        const details = err.details || {};
        setErrorState({
          message: err.message,
          code: err.code,
          limitType: err.limitType,
          modelTried: typeof details.modelTried === 'string' ? details.modelTried : undefined,
          quotaMetric: typeof details.quotaMetric === 'string' ? details.quotaMetric : undefined,
          quotaLimit: typeof details.quotaLimit === 'string' ? details.quotaLimit : undefined,
        });
        if (err.retryAfterSeconds && err.retryAfterSeconds > 0) {
          const cooldownCap =
            err.code === 'QUOTA_EXHAUSTED' ? Math.min(err.retryAfterSeconds, 60) : err.retryAfterSeconds;
          setRetryCooldownSec(cooldownCap);
        }
      } else {
        setErrorState({
          message: err instanceof Error ? err.message : 'Assistant request failed.',
        });
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitQuestion(question);
  };

  const handleRegenerateLast = () => {
    const list = Array.isArray(messages) ? messages : [];
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].role === 'user') {
        void submitQuestion(list[i].content, { regenerate: true });
        return;
      }
    }
  };

  const handleCopyMessage = async (msgId: number, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(msgId);
      setTimeout(() => setCopiedMsgId(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const applyStarter = (starter: (typeof ASSISTANT_STARTERS)[number]) => {
    setQuestion(starter.prompt);
    setSubjectFocus(starter.subject);
    setMode(starter.mode);
    if (starter.mode === 'summarize' && documents.length > 0) {
      setScopeFilter(`doc:${documents[0].id}`);
    } else if (starter.mode === 'summarize') {
      setScopeFilter('documents');
    } else {
      setScopeFilter('auto');
    }
    textareaRef.current?.focus();
  };

  const safeDocuments = Array.isArray(documents) ? documents : [];
  const safeConversations = Array.isArray(conversations) ? conversations : [];
  const safeMessages = Array.isArray(messages) ? messages : [];

  const limitBadge = formatLimitBadge(errorState?.limitType);
  const isQuotaExhausted = errorState?.code === 'QUOTA_EXHAUSTED';

  const SessionsPanel = (
    <div className="flex flex-col h-full bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-[#0B1224]">
        <span className="text-sm font-bold text-slate-900 dark:text-white">Study Sessions</span>
        <button
          type="button"
          onClick={startNewChat}
          className="sp-gradient-btn inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg"
        >
          <Plus className="w-3.5 h-3.5" />
          New Chat
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {loadingSessions ? (
          <div className="p-2 space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-11 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : safeConversations.length === 0 ? (
          <p className="p-3 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Ask any academic question or query your uploaded lectures to start a saved study session.
          </p>
        ) : (
          safeConversations.map((c) => {
            const isRenaming = renamingConvId === c.id;
            const isActive = activeConvId === c.id;
            return (
              <div
                key={c.id}
                className={`group rounded-lg transition-colors ${
                  isActive
                    ? 'bg-gradient-to-r from-blue-50 to-violet-50 dark:from-blue-950/60 dark:to-violet-950/40 border border-blue-200/80 dark:border-violet-800/60'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800/70 border border-transparent'
                }`}
              >
                {isRenaming ? (
                  <div className="p-2 flex items-center gap-1.5">
                    <input
                      type="text"
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleRenameSubmit(c.id);
                        if (e.key === 'Escape') setRenamingConvId(null);
                      }}
                      autoFocus
                      className="flex-1 min-w-0 px-2 py-1 text-xs rounded border border-blue-400 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRenameSubmit(c.id)}
                      className="p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded"
                      title="Save title"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingConvId(null)}
                      className="p-1 text-slate-400 hover:text-slate-600 rounded"
                      title="Cancel"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-1 p-2.5">
                    <button
                      type="button"
                      onClick={() => void selectConversation(c.id, c)}
                      className="flex-1 min-w-0 text-start"
                    >
                      <div
                        className={`text-xs truncate ${
                          isActive
                            ? 'text-blue-700 dark:text-violet-200 font-semibold'
                            : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {c.title}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                        {c.subject && c.subject !== 'All Subjects' ? `${c.subject} · ` : ''}
                        {c.updated_at.slice(0, 10)}
                      </div>
                    </button>
                    <div className="flex items-center gap-0.5 opacity-80 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingConvId(c.id);
                          setRenameValue(c.title);
                        }}
                        title="Rename chat"
                        className="p-1 rounded text-slate-400 hover:text-blue-600 dark:hover:text-violet-300"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteConversation(c.id)}
                        title="Delete chat"
                        className="p-1 rounded text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-[calc(100vh-8.5rem)] min-h-[580px] relative">
      {/* Mobile Sessions Drawer */}
      {mobileSessionsOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs lg:hidden flex"
          onClick={() => setMobileSessionsOpen(false)}
        >
          <div className="w-80 max-w-[85vw] h-full p-3 bg-[#0B1224]" onClick={(e) => e.stopPropagation()}>
            {SessionsPanel}
          </div>
        </div>
      )}

      {/* Desktop Conversation Sidebar */}
      <div className="hidden lg:block lg:col-span-3 h-full overflow-hidden">{SessionsPanel}</div>

      {/* Main Chat Pane */}
      <div className="lg:col-span-9 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden shadow-sm">
        {/* Controls Toolbar */}
        <div className="p-3.5 sm:p-4 border-b border-slate-200 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-[#0B1224]">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileSessionsOpen(true)}
                className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              >
                <Menu className="w-3.5 h-3.5" />
                Sessions ({safeConversations.length})
              </button>

              <div className="flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-violet-400 shrink-0" />
                <select
                  aria-label="Knowledge scope"
                  value={scopeFilter}
                  onChange={(e) => setScopeFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white max-w-[240px]"
                >
                  <option value="auto">Auto (Smart AI + Docs)</option>
                  <option value="general">General AI Tutor (No PDF Needed)</option>
                  <option value="documents">Uploaded Documents Only ({safeDocuments.length})</option>
                  {safeDocuments.map((doc) => (
                    <option key={doc.id} value={`doc:${doc.id}`}>
                      Doc: {doc.subject} · {doc.original_filename || doc.title} ({doc.page_count}p)
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                <select
                  aria-label="Academic subject focus"
                  value={subjectFocus}
                  onChange={(e) => setSubjectFocus(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white max-w-[200px]"
                >
                  <option value="All Subjects">All Subjects</option>
                  {UNIVERSAL_SUBJECTS.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {activeConvId && safeMessages.length > 0 && (
              <button
                type="button"
                disabled={clearingChat}
                onClick={() => void handleClearMessages()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <Eraser className="w-3.5 h-3.5" />
                {clearingChat ? 'Clearing...' : 'Clear Chat'}
              </button>
            )}
          </div>

          {/* 11 Learning Modes Strip */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 me-1">Mode:</span>
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-all whitespace-nowrap ${
                  mode === m.id
                    ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-violet-500'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Messages Stream */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {safeMessages.length === 0 ? (
            <div className="max-w-2xl mx-auto py-8 text-center space-y-5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center mx-auto shadow-md shadow-blue-600/20">
                <Sparkles className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">Universal AI Study Assistant</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl mx-auto">
                  Ask questions across Science, Mathematics, English Grammar, History, Programming, Pakistan Studies, General Knowledge, or Urdu—or switch scope to inspect your uploaded PDF, DOCX, and PPTX lecture files with page citations.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 text-start">
                {ASSISTANT_STARTERS.map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    onClick={() => applyStarter(starter)}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 hover:border-blue-500 dark:hover:border-violet-500 hover:bg-violet-50/40 dark:hover:bg-violet-950/20 transition-colors"
                  >
                    <div className="text-[11px] font-semibold text-blue-600 dark:text-violet-400 mb-0.5 flex items-center gap-1.5">
                      <BookOpen className="w-3 h-3" />
                      {starter.label} · {starter.subject}
                    </div>
                    <div className="text-xs text-slate-700 dark:text-slate-300 line-clamp-2">{starter.prompt}</div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            safeMessages.map((msg, msgIdx) => {
              let citations: Citation[] = [];
              if (msg.citations_json) {
                try {
                  const parsed = JSON.parse(msg.citations_json);
                  citations = Array.isArray(parsed) ? (parsed as Citation[]) : [];
                } catch {
                  citations = [];
                }
              }
              const isLastAssistant = msg.role === 'assistant' && msgIdx === safeMessages.length - 1;
              const sourceInfo = msg.role === 'assistant' ? formatAnswerSourceLabel(msg.answer_source) : null;

              return (
                <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                  {msg.role === 'user' ? (
                    <div className="max-w-2xl rounded-2xl rounded-br-sm px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-xs">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="max-w-3xl w-full rounded-2xl rounded-bl-sm px-5 py-4 bg-slate-50 dark:bg-[#0B1224] border border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-slate-800/80">
                        <div className="flex items-center gap-2 text-[11px] font-semibold">
                          <span className={sourceInfo?.tone || 'text-blue-700 dark:text-violet-300'}>
                            {sourceInfo?.text || 'AI Study Tutor'}
                          </span>
                          {msg.mode && (
                            <span className="text-slate-400 dark:text-slate-500 capitalize">
                              · {msg.mode.replace(/_/g, ' ')}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleCopyMessage(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                          >
                            {copiedMsgId === msg.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                Copy
                              </>
                            )}
                          </button>
                          {isLastAssistant && !sending && (
                            <button
                              type="button"
                              onClick={handleRegenerateLast}
                              disabled={retryCooldownSec > 0}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-50"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Regenerate
                            </button>
                          )}
                        </div>
                      </div>

                      <MarkdownRenderer content={msg.content} />
                    </div>
                  )}

                  {citations.length > 0 && (
                    <div className="mt-2.5 max-w-3xl w-full space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Verified Source Citations ({citations.length})
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {citations.map((cit, i) => (
                          <div
                            key={i}
                            className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className="font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1 truncate"
                                title={cit.originalFilename ? `${cit.originalFilename} — ${cit.documentTitle}` : cit.documentTitle}
                              >
                                <FileText className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{cit.originalFilename || cit.documentTitle}</span>
                              </span>
                              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 shrink-0">
                                p. {cit.pageNumber}
                                {typeof cit.relevanceScore === 'number' ? ` · ${cit.relevanceScore}%` : ''}
                              </span>
                            </div>
                            {cit.originalFilename && cit.originalFilename !== cit.documentTitle && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {cit.documentTitle}
                              </div>
                            )}
                            <div className="text-slate-600 dark:text-slate-400 line-clamp-2">{cit.excerpt}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {isLastAssistant && lastMeta && lastMeta.modelUsed !== 'none' && (
                    <div className="mt-1.5 text-[11px] text-slate-400 tabular-nums">
                      Model: {lastMeta.modelUsed} · {(lastMeta.latencyMs / 1000).toFixed(2)}s
                      {lastMeta.fallbackUsed ? ' · Auto-recovered' : ''}
                      {typeof lastMeta.retries === 'number' && lastMeta.retries > 0
                        ? ` (${lastMeta.retries} ${lastMeta.retries === 1 ? 'retry' : 'retries'})`
                        : ''}
                    </div>
                  )}
                </div>
              );
            })
          )}
          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-600 dark:text-violet-400" />
              <span>
                {sendingSeconds >= 4
                  ? `Retrying with exponential backoff / fallback model if busy... (${sendingSeconds}s)`
                  : 'Thinking and preparing your formatted study explanation...'}
              </span>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Composer */}
        <form onSubmit={handleAsk} className="p-3.5 sm:p-4 border-t border-slate-200 dark:border-slate-800 space-y-2 bg-white dark:bg-[#0E162B]">
          {errorState && (
            <div
              className={`p-3 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                isQuotaExhausted
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200'
                  : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{limitBadge || 'AI Request Error'}</span>
                  {errorState.modelTried && (
                    <span className="font-mono text-[11px] opacity-80">({errorState.modelTried})</span>
                  )}
                  {errorState.quotaLimit && (
                    <span className="font-mono text-[11px] opacity-80">limit: {errorState.quotaLimit}</span>
                  )}
                </div>
                <p className="leading-relaxed">{errorState.message}</p>
              </div>
              {lastFailedQuestion && !sending && (
                <button
                  type="button"
                  disabled={retryCooldownSec > 0}
                  onClick={() => void submitQuestion(lastFailedQuestion)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-current/20 hover:bg-white dark:hover:bg-slate-900 font-semibold shrink-0 disabled:opacity-60"
                >
                  {retryCooldownSec > 0 ? <Clock className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
                  {retryCooldownSec > 0 ? `Retry in ${retryCooldownSec}s` : 'Retry'}
                </button>
              )}
            </div>
          )}
          <div className="flex items-end gap-2.5">
            <textarea
              ref={textareaRef}
              rows={1}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void submitQuestion(question);
                }
              }}
              disabled={sending}
              placeholder="Ask any study question (Science, English, Coding, Math, Urdu, or uploaded files)... Enter to send, Shift+Enter for new line"
              className="flex-1 px-4 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600 resize-none max-h-40 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={sending || retryCooldownSec > 0 || !question.trim()}
              className="sp-gradient-btn inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {sending ? `Asking (${sendingSeconds}s)` : retryCooldownSec > 0 ? `Wait ${retryCooldownSec}s` : 'Send'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
