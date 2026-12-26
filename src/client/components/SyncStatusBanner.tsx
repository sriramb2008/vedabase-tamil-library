import { useLibrary } from '../state/LibraryContext';

/** Shows real progress while books are downloading (auto-update or manual batches). */
export function SyncStatusBanner() {
  const { syncStatus, catalogue } = useLibrary();
  if (!syncStatus) return null;
  const current = syncStatus.currentBookId
    ? catalogue?.books.find((b) => b.bookId === syncStatus.currentBookId)?.title ?? syncStatus.currentBookId
    : null;
  const percent = syncStatus.total > 0 ? Math.round((syncStatus.done / syncStatus.total) * 100) : 0;
  return (
    <div className="sync-banner" role="status" aria-live="polite">
      <div className="sync-banner__row">
        <span className="sync-banner__label">
          {syncStatus.mode === 'auto' ? 'ஆஃப்லைன் நகல்கள் புதுப்பிக்கப்படுகின்றன' : 'பதிவிறக்குகிறது'} — {syncStatus.done}/{syncStatus.total}
          {current ? ` · ${current}` : ''}
        </span>
        <span className="sync-banner__meta">
          {percent}%{syncStatus.failed > 0 ? ` · ${syncStatus.failed} தோல்வி` : ''}
        </span>
      </div>
      <progress className="sync-banner__progress" max={syncStatus.total} value={syncStatus.done} aria-label="பதிவிறக்க முன்னேற்றம்" />
    </div>
  );
}
