import React, { useEffect, useRef, useState } from 'react';
import {
  Brain,
  Download,
  Eye,
  FileText,
  GitCompare,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { WorkspaceNavContext, WorkspaceTab } from '../../components/WorkspaceLayout.tsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { UNIVERSAL_SUBJECTS } from '../../constants/subjects.ts';
import type { DocumentComparisonResult, DocumentItem } from '../../types/index.ts';

const ALLOWED_EXTENSIONS = ['pdf', 'docx', 'pptx', 'txt', 'md', 'png', 'jpg', 'jpeg', 'webp'];

export function DocumentsPage({
  onNavigate,
  navContext,
}: {
  onNavigate?: (tab: WorkspaceTab, ctx?: WorkspaceNavContext) => void;
  navContext?: WorkspaceNavContext | null;
}) {
  const { apiFetch, token, user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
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
  const [uploadSubject, setUploadSubject] = useState('General');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const [previewDoc, setPreviewDoc] = useState<(DocumentItem & { chunkCount?: number }) | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [busyDocId, setBusyDocId] = useState<number | null>(null);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<DocumentItem | null>(null);

  // Document Comparison Panel State
  const [showCompare, setShowCompare] = useState(false);
  const [compareDocA, setCompareDocA] = useState('');
  const [compareDocB, setCompareDocB] = useState('');
  const [compareTopic, setCompareTopic] = useState('');
  const [comparing, setComparing] = useState(false);
  const [compareResult, setCompareResult] = useState<DocumentComparisonResult | null>(null);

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
      const completed = data.documents.filter((d) => d.processing_status === 'completed');
      if (completed.length >= 2) {
        if (!compareDocA) setCompareDocA(String(completed[0].id));
        if (!compareDocB) setCompareDocB(String(completed[1].id));
      }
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

  useEffect(() => {
    if (navContext?.subject) {
      setSubjectFilter(navContext.subject);
      setUploadSubject(navContext.subject);
    }
  }, [navContext]);

  useEffect(() => {
    if (!previewDoc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewDoc(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewDoc]);

  const validateAndSelectFile = (file: File | null) => {
    if (!file) return;
    setError('');
    setSuccess('');
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      setError(
        'Unsupported file format. Please choose a PDF, DOCX, PPTX, TXT, MD, PNG, JPG, or WEBP file.'
      );
      return;
    }
    if (file.size > maxUploadMb * 1024 * 1024) {
      setError(`File exceeds the ${maxUploadMb} MB limit.`);
      return;
    }
    setSelectedFile(file);
    if (!uploadTitle.trim()) {
      setUploadTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Please choose or drop a PDF, DOCX, PPTX, TXT, MD, or Image file to upload.');
      fileInputRef.current?.click();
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
      if (fileInputRef.current) fileInputRef.current.value = '';
      setSuccess('Document uploaded. Background text/OCR extraction and vector indexing started.');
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
    const file = e.dataTransfer.files?.[0] || null;
    validateAndSelectFile(file);
  };

  const handleRename = async (id: number) => {
    if (!editTitle.trim() || busyDocId === id) return;
    setBusyDocId(id);
    try {
      await apiFetch(`/api/documents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: editTitle.trim() }),
      });
      setEditingId(null);
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rename failed.');
    } finally {
      setBusyDocId(null);
    }
  };

  const confirmAndDelete = async () => {
    if (!confirmDeleteDoc || busyDocId === confirmDeleteDoc.id) return;
    const id = confirmDeleteDoc.id;
    setBusyDocId(id);
    try {
      await apiFetch(`/api/documents/${id}`, { method: 'DELETE' });
      if (previewDoc?.id === id) setPreviewDoc(null);
      setConfirmDeleteDoc(null);
      setSuccess('Document removed.');
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusyDocId(null);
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
    if (busyDocId === id) return;
    setError('');
    setSuccess('');
    setBusyDocId(id);
    try {
      await apiFetch(`/api/documents/${id}/reprocess`, { method: 'POST' });
      setSuccess('Re-extracting text and regenerating Gemini vector embeddings...');
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-indexing failed.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDownload = async (doc: DocumentItem) => {
    setError('');
    try {
      const res = await fetch(`/api/documents/${doc.id}/download`, {
        credentials: 'same-origin',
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

  const handleCompare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!compareDocA || !compareDocB || compareDocA === compareDocB) {
      setError('Select two different completed documents to compare.');
      return;
    }
    setError('');
    setComparing(true);
    setCompareResult(null);
    try {
      const res = await apiFetch<{ comparison: DocumentComparisonResult }>('/api/documents/compare', {
        method: 'POST',
        body: JSON.stringify({
          docIdA: Number(compareDocA),
          docIdB: Number(compareDocB),
          focusTopic: compareTopic.trim() || undefined,
        }),
      });
      setCompareResult(res.comparison);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document comparison failed.');
    } finally {
      setComparing(false);
    }
  };

  const subjects = ['All Subjects', ...Array.from(new Set(documents.map((d) => d.subject)))];
  const completedDocs = documents.filter((d) => d.processing_status === 'completed');
  const completedCount = completedDocs.length;
  const processingCount = documents.filter(
    (d) => d.processing_status === 'uploading' || d.processing_status === 'processing'
  ).length;
  const totalBytes = documents.reduce((acc, d) => acc + (d.file_size_bytes || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Smart Document Management</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Upload PDFs, DOCX, PPTX, text files, or lecture images (PNG/JPG/WEBP OCR) for extraction and RAG indexing.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {completedDocs.length >= 2 && (
            <button
              type="button"
              onClick={() => setShowCompare((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg border border-violet-300 dark:border-violet-700 text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/40"
            >
              <GitCompare className="w-4 h-4" />
              {showCompare ? 'Hide Comparison' : 'Compare Documents'}
            </button>
          )}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="sp-gradient-btn inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg"
          >
            <Upload className="w-4 h-4" />
            Upload Study File
          </button>
        </div>
      </div>

      {/* 4-Metric Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Documents', value: String(documents.length) },
          { label: 'Ready for RAG', value: String(completedCount) },
          { label: 'In Processing', value: String(processingCount) },
          { label: 'Storage Used', value: `${Math.max(1, Math.round(totalBytes / 1024))} KB` },
        ].map((stat) => (
          <div key={stat.label} className="p-4 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">{stat.value}</div>
          </div>
        ))}
      </div>

      {/* Document Comparison Panel */}
      {showCompare && completedDocs.length >= 2 && (
        <div className="p-6 rounded-2xl bg-gradient-to-br from-violet-50/80 via-white to-blue-50/70 dark:from-[#0E162B] dark:via-[#0B1224] dark:to-violet-950/20 border border-violet-200 dark:border-violet-800/60 space-y-4 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Sparkles className="w-4 h-4 text-violet-600" />
            AI Document Comparison &amp; Gap Synthesis
          </div>
          <form onSubmit={handleCompare} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">First Document</label>
              <select
                value={compareDocA}
                onChange={(e) => setCompareDocA(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {completedDocs.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.subject} · {d.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Second Document</label>
              <select
                value={compareDocB}
                onChange={(e) => setCompareDocB(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {completedDocs.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.subject} · {d.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Focus Topic (Optional)</label>
              <input
                type="text"
                value={compareTopic}
                onChange={(e) => setCompareTopic(e.target.value)}
                placeholder="e.g. Exam definitions, proofs"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              disabled={comparing}
              className="sp-gradient-btn px-4 py-2 text-xs font-semibold rounded-lg disabled:opacity-50"
            >
              {comparing ? 'Comparing...' : 'Run Comparison'}
            </button>
          </form>

          {compareResult && (
            <div className="space-y-3 pt-2 border-t border-violet-200/70 dark:border-slate-800 text-xs">
              <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">{compareResult.summary}</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="font-bold text-emerald-700 dark:text-emerald-400">Similarities</div>
                  <ul className="list-disc ps-4 space-y-1 text-slate-700 dark:text-slate-300">
                    {compareResult.similarities.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
                <div className="p-3.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="font-bold text-blue-700 dark:text-blue-400">Key Differences</div>
                  <ul className="list-disc ps-4 space-y-1 text-slate-700 dark:text-slate-300">
                    {compareResult.differences.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
                <div className="p-3.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="font-bold text-violet-700 dark:text-violet-400">Overlapping Concepts</div>
                  <ul className="list-disc ps-4 space-y-1 text-slate-700 dark:text-slate-300">
                    {compareResult.overlappingConcepts.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
                <div className="p-3.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="font-bold text-amber-700 dark:text-amber-400">Synthesis &amp; Study Gaps</div>
                  <ul className="list-disc ps-4 space-y-1 text-slate-700 dark:text-slate-300">
                    {compareResult.synthesisGaps.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
              </div>
              <div className="p-3 rounded-lg bg-white/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="font-bold text-slate-900 dark:text-white">Recommended Study Strategy: </span>
                <span className="text-slate-700 dark:text-slate-300">{compareResult.studyRecommendation}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Upload Form with Drag-and-Drop */}
      <form
        onSubmit={handleUpload}
        className="p-6 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Title / Topic (Optional)</label>
            <input
              type="text"
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              placeholder="e.g. Chapter 4: Cell Respiration or Whiteboard Snapshot"
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Subject</label>
            <input
              type="text"
              list="docs-universal-subjects"
              required
              value={uploadSubject}
              onChange={(e) => setUploadSubject(e.target.value)}
              placeholder="Choose or type any academic subject"
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
            <datalist id="docs-universal-subjects">
              {UNIVERSAL_SUBJECTS.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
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
              ? 'border-violet-500 bg-violet-50/70 dark:bg-violet-950/30'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-500 dark:hover:border-violet-500'
          }`}
        >
          <Upload className="w-6 h-6 text-blue-600 dark:text-violet-400 mb-2" />
          <span className="text-sm font-semibold text-slate-800 dark:text-slate-200 text-center">
            {selectedFile ? selectedFile.name : 'Drag & drop PDF, DOCX, PPTX, TXT, MD, or Image (OCR) here, or click to browse'}
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400 mt-1 text-center">
            Supported: .pdf, .docx, .pptx, .txt, .md, .png, .jpg, .webp (Vision OCR) · Max {maxUploadMb} MB
          </span>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.pptx,.txt,.md,.png,.jpg,.jpeg,.webp"
            onChange={(e) => validateAndSelectFile(e.target.files?.[0] || null)}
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
          className="sp-gradient-btn inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg disabled:opacity-60"
        >
          <Upload className="w-4 h-4" />
          {uploading ? 'Uploading...' : 'Upload & Process Document'}
        </button>
      </form>

      {/* Search & Subject Filter */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search documents by title, filename, or subject..."
            className="w-full ps-9 pe-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0E162B] text-slate-900 dark:text-white"
          />
        </div>
        <select
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0E162B] text-slate-900 dark:text-white"
        >
          {subjects.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      {/* Documents Table */}
      <div className="rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 overflow-x-auto shadow-xs">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : documents.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No documents match your filter. Upload a PDF, DOCX, PPTX, TXT, MD, or Image file above to begin.
          </div>
        ) : (
          <table className="w-full text-start text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#0B1224]">
              <tr>
                <th className="py-3 px-4 font-semibold">Document</th>
                <th className="py-3 px-4 font-semibold">Subject</th>
                <th className="py-3 px-4 font-semibold">Format</th>
                <th className="py-3 px-4 font-semibold text-end">Pages / Slides</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-end">Actions</th>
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
                      <button
                        type="button"
                        onClick={() => void handlePreview(doc.id)}
                        className="text-start group"
                      >
                        <div className="font-medium text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-violet-400 flex items-center gap-2">
                          <FileText className="w-4 h-4 text-blue-600 dark:text-violet-400 shrink-0" />
                          <span className="underline-offset-2 group-hover:underline">{doc.title}</span>
                          {!isOwner && (
                            <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                              · Course Material
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {doc.original_filename} · {Math.max(1, Math.round(doc.file_size_bytes / 1024))} KB · {doc.created_at.slice(0, 10)}
                        </div>
                      </button>
                    )}
                  </td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{doc.subject}</td>
                  <td className="py-3 px-4 font-mono text-xs uppercase text-slate-600 dark:text-slate-400">{doc.file_type}</td>
                  <td className="py-3 px-4 text-end font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {doc.page_count} {doc.file_type === 'pptx' ? 'slides' : 'pages'}
                  </td>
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
                  <td className="py-3 px-4 text-end">
                    <div className="inline-flex items-center gap-1.5">
                      {onNavigate && doc.processing_status === 'completed' && (
                        <button
                          type="button"
                          onClick={() => onNavigate('student_assistant', { docId: doc.id, subject: doc.subject })}
                          title="Ask AI Assistant about this lecture"
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-blue-600 dark:text-violet-400 hover:bg-blue-50 dark:hover:bg-violet-950/40 rounded-lg"
                        >
                          <Brain className="w-3.5 h-3.5" />
                          <span className="hidden xl:inline">Ask AI</span>
                        </button>
                      )}
                      {isOwner && Boolean(doc.has_file) && (
                        <button
                          type="button"
                          disabled={busyDocId === doc.id}
                          onClick={() => void handleReprocess(doc.id)}
                          title="Re-extract text & rebuild RAG vectors"
                          className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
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
                            disabled={busyDocId === doc.id}
                            onClick={() => {
                              setEditingId(doc.id);
                              setEditTitle(doc.title);
                            }}
                            title="Rename"
                            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={busyDocId === doc.id}
                            onClick={() => setConfirmDeleteDoc(doc)}
                            title="Delete"
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40"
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

      <ConfirmDialog
        open={Boolean(confirmDeleteDoc)}
        title="Delete Study Document?"
        message={
          confirmDeleteDoc
            ? `Permanently delete "${confirmDeleteDoc.title}" and all indexed RAG chunks? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Document"
        busy={busyDocId !== null}
        onConfirm={() => void confirmAndDelete()}
        onCancel={() => setConfirmDeleteDoc(null)}
      />

      {/* Document Preview Modal */}
      {previewDoc && (
        <div
          onClick={() => setPreviewDoc(null)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col shadow-2xl"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">{previewDoc.title}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {previewDoc.subject} · {previewDoc.page_count} {previewDoc.file_type === 'pptx' ? 'slides' : 'pages'} · {previewDoc.chunkCount ?? 0} RAG vector chunks
                </p>
              </div>
              <div className="flex items-center gap-2">
                {Boolean(previewDoc.has_file) && (
                  <button
                    type="button"
                    onClick={() => void handleDownload(previewDoc)}
                    className="sp-gradient-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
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
