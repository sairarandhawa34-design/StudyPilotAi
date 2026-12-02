import React, { useEffect, useState } from 'react';
import { BookOpen, FileText, Plus, RotateCcw, Send } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { ChatMessage, Citation, DocumentItem } from '../../types/index.ts';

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
}

const MODES = [
  { id: 'standard', label: 'Standard Answer' },
  { id: 'simple', label: 'Simple English' },
  { id: 'step_by_step', label: 'Step-by-Step' },
  { id: 'examples', label: 'With Examples' },
  { id: 'summarize', label: 'Summarize Chapter' },
  { id: 'urdu', label: 'Translate to Urdu' },
] as const;

export function AssistantPage() {
  const { apiFetch } = useAuth();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [lastMeta, setLastMeta] = useState<ResponseMeta | null>(null);

  const [selectedDocId, setSelectedDocId] = useState<string>('all');
  const [mode, setMode] = useState<(typeof MODES)[number]['id']>('standard');
  const [question, setQuestion] = useState('');
  const [lastFailedQuestion, setLastFailedQuestion] = useState('');
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void apiFetch<{ documents: DocumentItem[] }>('/api/documents?includeEnrolled=true')
      .then((d) => setDocuments(d.documents.filter((doc) => doc.processing_status === 'completed')))
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load your indexed lecture documents.');
      });
    void loadConversations();
  }, []);

  const loadConversations = async () => {
    try {
      const data = await apiFetch<{ conversations: ConversationItem[] }>('/api/assistant/conversations');
      setConversations(data.conversations);
      if (data.conversations.length > 0 && !activeConvId) {
        await selectConversation(data.conversations[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load study sessions.');
    } finally {
      setLoadingSessions(false);
    }
  };

  const selectConversation = async (convId: number) => {
    setActiveConvId(convId);
    setLastMeta(null);
    setError('');
    try {
      const data = await apiFetch<{ messages: ChatMessage[] }>(`/api/assistant/conversations/${convId}/messages`);
      setMessages(data.messages);
    } catch (err) {
      setMessages([]);
      setError(err instanceof Error ? err.message : 'Failed to load conversation messages.');
    }
  };

  const startNewChat = () => {
    setActiveConvId(null);
    setMessages([]);
    setLastMeta(null);
    setError('');
    setLastFailedQuestion('');
  };

  const submitQuestion = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;
    setError('');
    setLastFailedQuestion('');
    setSending(true);
    try {
      const res = await apiFetch<{
        conversationId: number;
        messages: ChatMessage[];
        meta?: ResponseMeta;
      }>('/api/assistant/ask', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: activeConvId || undefined,
          question: trimmed,
          mode,
          documentId: selectedDocId === 'all' ? null : Number(selectedDocId),
        }),
      });
      setActiveConvId(res.conversationId);
      setMessages(res.messages);
      setLastMeta(res.meta || null);
      setQuestion('');
      await loadConversations();
    } catch (err) {
      setLastFailedQuestion(trimmed);
      setError(err instanceof Error ? err.message : 'Assistant request failed.');
    } finally {
      setSending(false);
    }
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitQuestion(question);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[calc(100vh-8.5rem)] min-h-[540px]">
      {/* Conversation History Sidebar */}
      <div className="lg:col-span-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-sm font-bold text-slate-900 dark:text-white">Study Sessions</span>
          <button
            type="button"
            onClick={startNewChat}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {loadingSessions ? (
            <div className="p-2 space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : conversations.length === 0 ? (
            <p className="p-3 text-xs text-slate-500 dark:text-slate-400">
              Ask your first lecture question to begin a cited study session.
            </p>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => void selectConversation(c.id)}
                className={`w-full text-left p-2.5 rounded-lg text-xs transition-colors ${
                  activeConvId === c.id
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <div className="truncate">{c.title}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{c.updated_at.slice(0, 10)}</div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Main Chat Pane */}
      <div className="lg:col-span-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
        {/* Controls Toolbar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">Source Scope:</label>
            <select
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white max-w-xs"
            >
              <option value="all">All Lectures &amp; Course PDFs ({documents.length})</option>
              {documents.map((doc) => (
                <option key={doc.id} value={String(doc.id)}>
                  {doc.subject} · {doc.title} ({doc.page_count}p)
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === m.id
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Messages Stream */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {messages.length === 0 ? (
            <div className="max-w-lg mx-auto py-12 text-center space-y-4">
              <BookOpen className="w-8 h-8 text-blue-600 dark:text-blue-400 mx-auto" />
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">RAG Lecture Study Assistant</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Ask questions grounded strictly in your uploaded lecture PDFs and DOCX notes. Every answer uses Gemini vector search and cites the exact document and page number.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {[
                  'Explain 2NF vs 3NF with an example from my notes',
                  'How do B+ Trees speed up range queries?',
                  'Summarize Dynamic Programming properties in Urdu',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => setQuestion(prompt)}
                    className="px-3 py-1.5 text-xs text-left rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, msgIdx) => {
              let citations: Citation[] = [];
              if (msg.citations_json) {
                try {
                  citations = JSON.parse(msg.citations_json) as Citation[];
                } catch {
                  citations = [];
                }
              }
              const isLastAssistant = msg.role === 'assistant' && msgIdx === messages.length - 1;

              return (
                <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-3xl rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {msg.content}
                  </div>

                  {citations.length > 0 && (
                    <div className="mt-2 max-w-3xl w-full space-y-1.5">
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
                              <span className="font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1 truncate">
                                <FileText className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{cit.documentTitle}</span>
                              </span>
                              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 shrink-0">
                                p. {cit.pageNumber}
                                {typeof cit.relevanceScore === 'number' ? ` · ${cit.relevanceScore}%` : ''}
                              </span>
                            </div>
                            <div className="text-slate-600 dark:text-slate-400 line-clamp-2">{cit.excerpt}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {isLastAssistant && lastMeta && lastMeta.modelUsed !== 'none' && (
                    <div className="mt-1.5 text-[11px] text-slate-400">
                      Model: {lastMeta.modelUsed} · {(lastMeta.latencyMs / 1000).toFixed(2)}s
                      {lastMeta.fallbackUsed ? ' · Auto-recovered' : ''}
                    </div>
                  )}
                </div>
              );
            })
          )}
          {sending && (
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Embedding query, searching lecture vectors, and generating cited explanation...
            </div>
          )}
        </div>

        {/* Input Form */}
        <form onSubmit={handleAsk} className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          {error && (
            <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
              <span>{error}</span>
              {lastFailedQuestion && !sending && (
                <button
                  type="button"
                  onClick={() => void submitQuestion(lastFailedQuestion)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-100 dark:bg-red-900/60 hover:bg-red-200 dark:hover:bg-red-900 font-semibold shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  Retry
                </button>
              )}
            </div>
          )}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a question about your uploaded lectures..."
              className="flex-1 px-4 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
            />
            <button
              type="submit"
              disabled={sending || !question.trim()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              Ask
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
