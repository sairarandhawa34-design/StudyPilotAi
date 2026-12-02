import React, { useEffect, useState } from 'react';
import { Plus, RotateCw, Star, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { DocumentItem, FlashcardItem } from '../../types/index.ts';

export function FlashcardsPage() {
  const { apiFetch } = useAuth();
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [selectedDocId, setSelectedDocId] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('All Subjects');
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  const [revisionMode, setRevisionMode] = useState(false);
  const [revIndex, setRevIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const [newSubject, setNewSubject] = useState('Database Systems');
  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');

  const loadAll = async () => {
    try {
      const [cardsRes, docsRes] = await Promise.all([
        apiFetch<{ flashcards: FlashcardItem[] }>('/api/flashcards'),
        apiFetch<{ documents: DocumentItem[] }>('/api/documents?includeEnrolled=true'),
      ]);
      setCards(cardsRes.flashcards);
      const completed = docsRes.documents.filter((d) => d.processing_status === 'completed');
      setDocuments(completed);
      if (completed.length > 0 && !selectedDocId) setSelectedDocId(String(completed[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load flashcards.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  // Space-to-flip keyboard shortcut during Revision Mode
  useEffect(() => {
    if (!revisionMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        e.preventDefault();
        setFlipped((f) => !f);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [revisionMode]);

  const handleGenerate = async () => {
    if (!selectedDocId) return;
    setError('');
    setGenerating(true);
    try {
      const res = await apiFetch<{ flashcards: FlashcardItem[] }>('/api/flashcards/generate', {
        method: 'POST',
        body: JSON.stringify({ documentId: Number(selectedDocId), count: 6 }),
      });
      setCards(res.flashcards);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Flashcard generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuestion.trim() || !newAnswer.trim()) return;
    try {
      await apiFetch('/api/flashcards', {
        method: 'POST',
        body: JSON.stringify({ subject: newSubject, question: newQuestion, answer: newAnswer }),
      });
      setNewQuestion('');
      setNewAnswer('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add card.');
    }
  };

  const toggleFavorite = async (id: number) => {
    setError('');
    try {
      const res = await apiFetch<{ flashcard: FlashcardItem }>(`/api/flashcards/${id}/favorite`, { method: 'PATCH' });
      setCards((prev) => prev.map((c) => (c.id === id ? res.flashcard : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update favorite status.');
    }
  };

  const submitReview = async (id: number, quality: number) => {
    setError('');
    try {
      const res = await apiFetch<{ flashcard: FlashcardItem }>(`/api/flashcards/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ quality }),
      });
      setCards((prev) => prev.map((c) => (c.id === id ? res.flashcard : c)));
      setFlipped(false);
      setRevIndex((idx) => (idx + 1 < filteredCards.length ? idx + 1 : 0));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save flashcard review.');
    }
  };

  const deleteCard = async (id: number) => {
    setError('');
    try {
      await apiFetch(`/api/flashcards/${id}`, { method: 'DELETE' });
      setCards((prev) => prev.filter((c) => c.id !== id));
      setRevIndex((idx) => Math.max(0, Math.min(idx, Math.max(0, filteredCards.length - 2))));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete flashcard.');
    }
  };

  const subjects = ['All Subjects', ...Array.from(new Set(cards.map((c) => c.subject)))];
  const filteredCards = cards.filter((c) => {
    if (subjectFilter !== 'All Subjects' && c.subject !== subjectFilter) return false;
    if (onlyFavorites && !c.is_favorite) return false;
    return true;
  });

  const activeCard = filteredCards[revIndex] || filteredCards[0];

  const nowIso = new Date().toISOString();
  const dueTodayCount = cards.filter((c) => !c.next_review_at || c.next_review_at <= nowIso).length;
  const favCount = cards.filter((c) => c.is_favorite).length;
  const totalCorrect = cards.reduce((s, c) => s + (c.correct_count || 0), 0);
  const totalAttempts = cards.reduce((s, c) => s + (c.correct_count || 0) + (c.incorrect_count || 0), 0);
  const recallPct = totalAttempts > 0 ? `${Math.round((totalCorrect / totalAttempts) * 100)}%` : '—';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Smart Flashcards</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Active recall cards with flip animation and SM-2 spaced repetition scheduling.
          </p>
        </div>
        <button
          type="button"
          disabled={filteredCards.length === 0}
          onClick={() => {
            setRevisionMode((v) => !v);
            setRevIndex(0);
            setFlipped(false);
          }}
          className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
        >
          {revisionMode ? 'Exit Revision Mode' : `Start Revision Mode (${filteredCards.length})`}
        </button>
      </div>

      {/* Deck Mastery Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Cards', value: String(cards.length) },
          { label: 'Due for Review', value: String(dueTodayCount) },
          { label: 'Favorites', value: String(favCount) },
          { label: 'Recall Accuracy', value: recallPct },
        ].map((stat) => (
          <div key={stat.label} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">{stat.value}</div>
          </div>
        ))}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {revisionMode && activeCard ? (
        <div className="max-w-2xl mx-auto space-y-6 py-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>Card {revIndex + 1} of {filteredCards.length} · {activeCard.subject}</span>
            <span>Next interval: {activeCard.interval_days}d · Press Space to Flip</span>
          </div>

          <div
            className="perspective-1000 cursor-pointer"
            onClick={() => setFlipped((f) => !f)}
          >
            <div
              className={`relative h-72 w-full transition-transform duration-500 preserve-3d ${
                flipped ? 'rotate-y-180' : ''
              }`}
            >
              {/* Front */}
              <div className="absolute inset-0 backface-hidden p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center text-center gap-4">
                <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">QUESTION (Click or press Space)</span>
                <p className="text-xl font-bold text-slate-900 dark:text-white">{activeCard.question}</p>
              </div>

              {/* Back */}
              <div className="absolute inset-0 backface-hidden rotate-y-180 p-8 rounded-2xl bg-slate-900 dark:bg-slate-800 text-white border border-slate-800 flex flex-col items-center justify-center text-center gap-4">
                <span className="text-xs font-semibold text-blue-300">ANSWER</span>
                <p className="text-base leading-relaxed">{activeCard.answer}</p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setFlipped((f) => !f)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700"
            >
              <RotateCw className="w-3.5 h-3.5" />
              Flip Card
            </button>
            <button
              type="button"
              onClick={() => void submitReview(activeCard.id, 1)}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white"
            >
              Incorrect (1d)
            </button>
            <button
              type="button"
              onClick={() => void submitReview(activeCard.id, 3)}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white"
            >
              Hard
            </button>
            <button
              type="button"
              onClick={() => void submitReview(activeCard.id, 4)}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
            >
              Correct (Good)
            </button>
            <button
              type="button"
              onClick={() => void submitReview(activeCard.id, 5)}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              Easy
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* AI Generator + Manual Creation */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Auto-Generate from Lecture Document</h2>
              <div className="flex flex-wrap gap-3">
                <select
                  value={selectedDocId}
                  onChange={(e) => setSelectedDocId(e.target.value)}
                  className="flex-1 min-w-[200px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {documents.map((d) => (
                    <option key={d.id} value={String(d.id)}>
                      {d.subject} · {d.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={generating || !selectedDocId}
                  onClick={() => void handleGenerate()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg"
                >
                  {generating ? 'Generating...' : 'Generate 6 Cards'}
                </button>
              </div>
            </div>

            <form
              onSubmit={handleCreateManual}
              className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Add Custom Flashcard</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  placeholder="Subject"
                  className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="text"
                  required
                  value={newQuestion}
                  onChange={(e) => setNewQuestion(e.target.value)}
                  placeholder="Question"
                  className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={newAnswer}
                    onChange={(e) => setNewAnswer(e.target.value)}
                    placeholder="Answer"
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </form>
          </div>

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {subjects.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setOnlyFavorites((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                onlyFavorites
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 text-amber-700 dark:text-amber-300'
                  : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
              }`}
            >
              <Star className="w-3.5 h-3.5" />
              Favorites Only
            </button>
          </div>

          {/* Cards Grid */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="h-44 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : filteredCards.length === 0 ? (
            <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500 dark:text-slate-400">
              No flashcards match your current filter. Generate a deck from your lecture PDFs above.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredCards.map((card) => (
                <div key={card.id} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{card.subject}</span>
                      <div className="flex items-center gap-2">
                        <button type="button" onClick={() => void toggleFavorite(card.id)} aria-label="Favorite">
                          <Star className={`w-4 h-4 ${card.is_favorite ? 'fill-amber-400 text-amber-400' : 'text-slate-400'}`} />
                        </button>
                        <button type="button" onClick={() => void deleteCard(card.id)} aria-label="Delete card">
                          <Trash2 className="w-4 h-4 text-slate-400 hover:text-red-600" />
                        </button>
                      </div>
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white">{card.question}</div>
                    <div className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed pt-2 border-t border-slate-100 dark:border-slate-800">
                      {card.answer}
                    </div>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    Interval: {card.interval_days}d · Correct {card.correct_count} · Missed {card.incorrect_count}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
