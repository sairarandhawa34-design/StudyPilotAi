import React, { useEffect, useState } from 'react';
import { Download, Eye, Pencil, Printer, Save, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { DocumentItem, NoteItem } from '../../types/index.ts';

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-slate-900 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function SafeMarkdownView({ markdown }: { markdown: string }) {
  const lines = markdown.split(/\r?\n/);
  return (
    <div className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1.5" />;
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={idx} className="text-sm font-bold text-slate-900 dark:text-white pt-2">
              {renderInlineBold(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={idx} className="text-base font-bold text-slate-900 dark:text-white pt-3 border-b border-slate-200 dark:border-slate-800 pb-1">
              {renderInlineBold(trimmed.slice(3))}
            </h3>
          );
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h2 key={idx} className="text-lg font-extrabold text-slate-900 dark:text-white pt-2">
              {renderInlineBold(trimmed.slice(2))}
            </h2>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-2">
              <span className="text-blue-600 dark:text-blue-400 font-bold">·</span>
              <span>{renderInlineBold(trimmed.slice(2))}</span>
            </div>
          );
        }
        if (/^\d+\.\s+/.test(trimmed)) {
          const match = trimmed.match(/^(\d+\.)\s+(.*)$/);
          return (
            <div key={idx} className="flex items-start gap-2 pl-2">
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 mt-0.5">{match?.[1]}</span>
              <span>{renderInlineBold(match?.[2] || trimmed)}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineBold(trimmed)}</p>;
      })}
    </div>
  );
}

export function NotesPage() {
  const { apiFetch } = useAuth();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [summaryMode, setSummaryMode] = useState<'short' | 'detailed' | 'exam'>('exam');

  const [activeNote, setActiveNote] = useState<NoteItem | null>(null);
  const [editorTitle, setEditorTitle] = useState('');
  const [editorContent, setEditorContent] = useState('');
  const [viewMode, setViewMode] = useState<'preview' | 'edit'>('preview');

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const selectNote = (n: NoteItem) => {
    setActiveNote(n);
    setEditorTitle(n.title);
    setEditorContent(n.content_markdown);
    setSuccess('');
    setError('');
  };

  const loadAll = async () => {
    try {
      const [docsRes, notesRes] = await Promise.all([
        apiFetch<{ documents: DocumentItem[] }>('/api/documents?includeEnrolled=true'),
        apiFetch<{ notes: NoteItem[] }>('/api/notes'),
      ]);
      const completedDocs = docsRes.documents.filter((d) => d.processing_status === 'completed');
      setDocuments(completedDocs);
      if (completedDocs.length > 0 && !selectedDocId) setSelectedDocId(String(completedDocs[0].id));
      setNotes(notesRes.notes);
      if (notesRes.notes.length > 0 && !activeNote) {
        selectNote(notesRes.notes[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDocId) {
      setError('Upload and process a lecture document first.');
      return;
    }
    setError('');
    setSuccess('');
    setGenerating(true);
    try {
      const res = await apiFetch<{ note: NoteItem }>('/api/notes/generate', {
        method: 'POST',
        body: JSON.stringify({ documentId: Number(selectedDocId), summaryMode }),
      });
      await loadAll();
      selectNote(res.note);
      setViewMode('preview');
      setSuccess('AI study notes generated and saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate notes.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSave = async () => {
    if (!activeNote) return;
    setSaving(true);
    setError('');
    try {
      const res = await apiFetch<{ note: NoteItem }>(`/api/notes/${activeNote.id}`, {
        method: 'PUT',
        body: JSON.stringify({ title: editorTitle, contentMarkdown: editorContent }),
      });
      setNotes((prev) => prev.map((n) => (n.id === res.note.id ? res.note : n)));
      setActiveNote(res.note);
      setSuccess('Changes saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save note.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/notes/${id}`, { method: 'DELETE' });
      const remaining = notes.filter((n) => n.id !== id);
      setNotes(remaining);
      if (activeNote?.id === id) {
        if (remaining.length > 0) selectNote(remaining[0]);
        else {
          setActiveNote(null);
          setEditorTitle('');
          setEditorContent('');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleDownload = () => {
    if (!activeNote) return;
    const blob = new Blob([`# ${editorTitle}\n\n${editorContent}`], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${editorTitle.replace(/[^a-z0-9-_]+/gi, '_')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">AI Notes Generator</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Generate Short Summaries, Detailed Notes, or Exam Revision Guides—then preview, edit, print, and download.
        </p>
      </div>

      {/* Generator Bar */}
      <form
        onSubmit={handleGenerate}
        className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-4"
      >
        <div className="flex-1 min-w-[220px]">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Lecture Document</label>
          <select
            value={selectedDocId}
            onChange={(e) => setSelectedDocId(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
          >
            {documents.length === 0 ? (
              <option value="">No processed documents available</option>
            ) : (
              documents.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.subject} · {d.title}
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Summary Mode</label>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {[
              { id: 'short' as const, label: 'Short Summary' },
              { id: 'detailed' as const, label: 'Detailed Notes' },
              { id: 'exam' as const, label: 'Exam Revision' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSummaryMode(m.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  summaryMode === m.id
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={generating || !selectedDocId}
          className="px-5 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
        >
          {generating ? 'Generating Notes...' : 'Generate Notes'}
        </button>
      </form>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
          {success}
        </div>
      )}

      {/* Notes Library + Preview/Editor */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 h-96 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="lg:col-span-8 h-96 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2 max-h-[580px] overflow-y-auto">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Saved Notes ({notes.length})</div>
            {notes.length === 0 ? (
              <p className="text-xs text-slate-500 p-2">No notes generated yet.</p>
            ) : (
              notes.map((n) => (
                <div
                  key={n.id}
                  className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                    activeNote?.id === n.id
                      ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  onClick={() => selectNote(n)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white line-clamp-1">{n.title}</div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDelete(n.id);
                      }}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 capitalize">
                    {n.subject} · {n.summary_mode} mode
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            {activeNote ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <input
                    type="text"
                    value={editorTitle}
                    onChange={(e) => setEditorTitle(e.target.value)}
                    className="flex-1 min-w-[200px] px-3 py-1.5 text-base font-bold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setViewMode('preview')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md ${
                          viewMode === 'preview' ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('edit')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md ${
                          viewMode === 'edit' ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit Markdown
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSave()}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? 'Saving...' : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print
                    </button>
                    <button
                      type="button"
                      onClick={handleDownload}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export .md
                    </button>
                  </div>
                </div>

                {viewMode === 'preview' ? (
                  <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 min-h-[420px] max-h-[500px] overflow-y-auto">
                    <SafeMarkdownView markdown={editorContent} />
                  </div>
                ) : (
                  <textarea
                    rows={18}
                    value={editorContent}
                    onChange={(e) => setEditorContent(e.target.value)}
                    className="w-full p-4 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 leading-relaxed focus:outline-2 focus:outline-blue-600"
                  />
                )}
              </>
            ) : (
              <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
                Select a saved note on the left or generate new notes from your lecture PDFs.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
