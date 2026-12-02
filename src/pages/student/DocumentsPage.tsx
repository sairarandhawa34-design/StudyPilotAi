import React, { useEffect, useState } from 'react';
import { Brain, Download, Eye, FileText, Pencil, RefreshCw, Search, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { WorkspaceTab } from '../../components/WorkspaceLayout.tsx';
import type { DocumentItem } from '../../types/index.ts';

export function DocumentsPage({ onNavigate }: { onNavigate?: (tab: WorkspaceTab) => void }) {
  const { apiFetch, token, user } = useAuth();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [maxUploadMb, setMaxUploadMb] = useState(15);
  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('All Subjects');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadSubject, setUploadSubject] = useState('Database Systems');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const [previewDoc, setPreviewDoc] = useState<(DocumentItem & { chunkCount?: number }) | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');

  useEffect(() => {
    void fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { maxUploadMb?: number } | null) => {
        if (data?.maxUploadMb && Number.isFinite(data.maxUploadMb)) {
          setMaxUploadMb(data.maxUploadMb);
        }
      })
      .catch(() => {});
  }, []);

  const loadDocuments = async () => {
    try {
      const params = new URLSearchParams();
      params.set('includeEnrolled', 'true');
      if (search.trim()) params.set('search', search.trim());
      if (subjectFilter !== 'All Subjects') params.set('subject', subjectFilter);
      const data = await apiFetch<{ documents: DocumentItem[] }>(`/api/documents?${params.toString()}`);
      setDocuments(data.documents);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load documents.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDocuments();
  }, [search, subjectFilter]);

  useEffect(() => {
    const hasPending = documents.some(
      (d) => d.processing_status === 'uploading' || d.processing_status === 'processing'
    );
    if (!hasPending) return;
    const timer = setInterval(() => {
      void loadDocuments();
    }, 2000);
    return () => clearInterval(timer);
  }, [documents]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Please choose or drop a PDF, DOCX, TXT, or MD file to upload.');
      return;
    }
    setError('');
    setSuccess('');
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('title', uploadTitle.trim() || selectedFile.name);
      formData.append('subject', uploadSubject.trim() || 'General');

      await apiFetch('/api/documents/upload', {
        method: 'POST',
        body: formData,
      });

      setSelectedFile(null);
      setUploadTitle('');
      setSuccess('Document uploaded. Background text extraction and vector indexing started.');
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setSelectedFile(file);
      if (!uploadTitle) setUploadTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleRename = async (id: number) => {
    if (!editTitle.trim()) return;
    try {
      await apiFetch(`/api/documents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: editTitle.trim() }),
      });
      setEditingId(null);
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rename failed.');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/documents/${id}`, { method: 'DELETE' });
      if (previewDoc?.id === id) setPreviewDoc(null);
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handlePreview = async (id: number) => {
    try {
      const data = await apiFetch<{ document: DocumentItem; chunkCount: number }>(`/api/documents/${id}`);
      setPreviewDoc({ ...data.document, chunkCount: data.chunkCount });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load document preview.');
    }
  };

  const handleReprocess = async (id: number) => {
    setError('');
    setSuccess('');
    try {
      await apiFetch(`/api/documents/${id}/reprocess`, { method: 'POST' });
      setSuccess('Re-extracting text and regenerating Gemini vector embeddings...');
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-indexing failed.');
    }
  };

  const handleDownload = async (doc: DocumentItem) => {
    setError('');
    try {
      const res = await fetch(`/api/documents/${doc.id}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.original_filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download original file.');
    }
  };

  const subjects = ['All Subjects', ...Array.from(new Set(documents.map((d) => d.subject)))];
  const completedCount = documents.filter((d) => d.processing_status === 'completed').length;
  const processingCount = documents.filter(
    (d) => d.processing_status === 'uploading' || d.processing_status === 'processing'
  ).length;
  const totalBytes = documents.reduce((acc, d) => acc + (d.file_size_bytes || 0), 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Smart Document Management</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Upload lecture PDFs and DOCX slides for page-level text extraction and RAG vector indexing.
        </p>
      </div>

      {/* 4-Metric Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Documents', value: String(documents.length) },
          { label: 'Ready for RAG', value: String(completedCount) },
          { label: 'In Processing', value: String(processingCount) },
          { label: 'Storage Used', value: `${Math.max(1, Math.round(totalBytes / 1024))} KB` },
        ].map((stat) => (
          <div key={stat.label} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">{stat.value}</div>
          </div>
        ))}
      </div>

      {/* Upload Form with Drag-and-Drop */}
      <form
        onSubmit={handleUpload}
        className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Lecture Title (Optional)</label>
            <input
              type="text"
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              placeholder="e.g. Week 5: Relational Algebra"
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Subject</label>
            <input
              type="text"
              required
              value={uploadSubject}
              onChange={(e) => setUploadSubject(e.target.value)}
              placeholder="Database Systems"
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center p-6 rounded-xl border-2 border-dashed cursor-pointer transition-colors ${
            dragActive
              ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-500'
          }`}
        >
          <Upload className="w-6 h-6 text-blue-600 dark:text-blue-400 mb-2" />
          <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {selectedFile ? selectedFile.name : 'Drag & drop your PDF or DOCX here, or click to browse'}
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Supported: .pdf, .docx, .txt, .md · Maximum size {maxUploadMb} MB
          </span>
          <input
            type="file"
            accept=".pdf,.docx,.txt,.md"
            onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
            className="sr-only"
          />
        </label>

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

        <button
          type="submit"
          disabled={uploading}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg"
        >
          <Upload className="w-4 h-4" />
          {uploading ? 'Uploading...' : 'Upload & Process Document'}
        </button>
      </form>

      {/* Search & Subject Filter */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search documents by title, filename, or subject..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
          />
        </div>
        <select
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
        >
          {subjects.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      {/* Documents Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : documents.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No documents match your filter. Upload a PDF or DOCX above to begin.
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950">
              <tr>
                <th className="py-3 px-4 font-semibold">Document</th>
                <th className="py-3 px-4 font-semibold">Subject</th>
                <th className="py-3 px-4 font-semibold">Format</th>
                <th className="py-3 px-4 font-semibold text-right">Pages</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {documents.map((doc) => {
                const isOwner = !user || doc.user_id === undefined || doc.user_id === user.id;
                return (
                <tr key={doc.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="py-3 px-4">
                    {editingId === doc.id ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRename(doc.id)}
                          className="text-xs font-semibold text-blue-600"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <div>
                        <div className="font-medium text-slate-900 dark:text-white flex items-center gap-2">
                          <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span>{doc.title}</span>
                          {!isOwner && (
                            <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                              · Course Material
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {doc.original_filename} · {Math.max(1, Math.round(doc.file_size_bytes / 1024))} KB · {doc.created_at.slice(0, 10)}
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{doc.subject}</td>
                  <td className="py-3 px-4 font-mono text-xs uppercase text-slate-600 dark:text-slate-400">{doc.file_type}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{doc.page_count}</td>
                  <td className="py-3 px-4">
                    <span
                      className={`text-xs font-semibold capitalize ${
                        doc.processing_status === 'completed'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : doc.processing_status === 'failed'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {doc.processing_status}
                    </span>
                    {doc.error_message && (
                      <div className="text-[11px] text-red-500">{doc.error_message}</div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {onNavigate && doc.processing_status === 'completed' && (
                        <button
                          type="button"
                          onClick={() => onNavigate('student_assistant')}
                          title="Ask AI Assistant about this lecture"
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg"
                        >
                          <Brain className="w-3.5 h-3.5" />
                          <span className="hidden xl:inline">Ask AI</span>
                        </button>
                      )}
                      {isOwner && Boolean(doc.has_file) && (
                        <button
                          type="button"
                          onClick={() => void handleReprocess(doc.id)}
                          title="Re-extract text & rebuild RAG vectors"
                          className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <RefreshCw className="w-4 h-4" />
                        </button>
                      )}
                      {Boolean(doc.has_file) && (
                        <button
                          type="button"
                          onClick={() => void handleDownload(doc)}
                          title="Download original file"
                          className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handlePreview(doc.id)}
                        title="Preview extracted text"
                        className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      {isOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(doc.id);
                              setEditTitle(doc.title);
                            }}
                            title="Rename"
                            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(doc.id)}
                            title="Delete"
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Document Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full max-h-[85vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">{previewDoc.title}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {previewDoc.subject} · {previewDoc.page_count} pages · {previewDoc.chunkCount ?? 0} RAG vector chunks
                </p>
              </div>
              <div className="flex items-center gap-2">
                {Boolean(previewDoc.has_file) && (
                  <button
                    type="button"
                    onClick={() => void handleDownload(previewDoc)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="p-6 overflow-y-auto text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap font-mono leading-relaxed">
              {previewDoc.extracted_text || 'No extracted text available yet.'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
