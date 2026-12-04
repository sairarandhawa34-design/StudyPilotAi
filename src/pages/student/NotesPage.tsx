import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Eye, Pencil, Printer, Save, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { WorkspaceNavContext, WorkspaceTab } from '../../components/WorkspaceLayout.tsx';
import { MarkdownRenderer } from '../../components/MarkdownRenderer.tsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import type { DocumentItem, NoteItem } from '../../types/index.ts';

export function NotesPage({
  onNavigate,
  navContext,
}: {
  onNavigate?: (tab: WorkspaceTab, ctx?: WorkspaceNavContext) => void;
  navContext?: WorkspaceNavContext | null;
}) {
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
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [noteToDelete, setNoteToDelete] = useState<NoteItem | null>(null);
  const [deleting, setDeleting] = useState(false);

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

  useEffect(() => {
    if (navContext?.docId && documents.some((d) => d.id === navContext.docId)) {
      setSelectedDocId(String(navContext.docId));
    }
  }, [navContext, documents]);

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
    if (!editorTitle.trim() || !editorContent.trim()) {
      setError('Note title and markdown content cannot be empty.');
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch<{ note: NoteItem }>(`/api/notes/${activeNote.id}`, {
        method: 'PUT',
        body: JSON.stringify({ title: editorTitle.trim(), contentMarkdown: editorContent }),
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

  const confirmDeleteNote = async () => {
    if (!noteToDelete || deleting) return;
    const id = noteToDelete.id;
    setDeleting(true);
    setError('');
    setSuccess('');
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
      setNoteToDelete(null);
      setSuccess('Note deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyMarkdown = () => {
    if (!activeNote) return;
    void navigator.clipboard?.writeText(`# ${editorTitle}\n\n${editorContent}`).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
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
          Generate Short Summaries, Detailed Notes, or Exam Revision Guides from any PDF, DOCX, PPTX, or TXT file—then preview, edit, print, and download.
        </p>
      </div>

      {/* Generator Bar */}
      <form
        onSubmit={handleGenerate}
        className="p-5 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-4 shadow-sm"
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
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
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
                    ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-xs'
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
          className="sp-gradient-btn px-5 py-2 text-sm font-semibold rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {generating ? 'Generating Notes...' : 'Generate Notes'}
        </button>
        {documents.length === 0 && onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('student_documents')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-blue-600 dark:text-violet-400 border border-blue-200 dark:border-violet-800 hover:bg-blue-50 dark:hover:bg-violet-950/40 rounded-lg whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4" />
            Upload Study File
          </button>
        )}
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
          <div className="lg:col-span-4 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 p-4 space-y-2 max-h-[580px] overflow-y-auto shadow-xs">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Saved Notes ({notes.length})</div>
            {notes.length === 0 ? (
              <p className="text-xs text-slate-500 p-2">No notes generated yet.</p>
            ) : (
              notes.map((n) => (
                <div
                  key={n.id}
                  className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                    activeNote?.id === n.id
                      ? 'bg-gradient-to-r from-blue-50 to-violet-50 dark:from-blue-950/50 dark:to-violet-950/40 border-blue-200 dark:border-violet-800'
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
                        setNoteToDelete(n);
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

          <div className="lg:col-span-8 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-xs">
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
                          viewMode === 'preview' ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('edit')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md ${
                          viewMode === 'edit' ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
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
                      className="sp-gradient-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? 'Saving...' : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyMarkdown}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? 'Copied' : 'Copy'}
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
                  <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 min-h-[420px] max-h-[520px] overflow-y-auto">
                    <MarkdownRenderer content={editorContent} />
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
                Select a saved note on the left or generate new notes from your lecture files.
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(noteToDelete)}
        title="Delete Study Note?"
        message={noteToDelete ? `Permanently delete "${noteToDelete.title}"? This action cannot be undone.` : ''}
        confirmLabel="Delete Note"
        busy={deleting}
        onConfirm={() => void confirmDeleteNote()}
        onCancel={() => setNoteToDelete(null)}
      />
    </div>
  );
}
