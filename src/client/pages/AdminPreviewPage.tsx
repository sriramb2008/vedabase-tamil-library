import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatBytes, formatDateTime } from '../../shared/format';
import type { AdminPreviewResponse } from '../../shared/types';
import { ScriptureView } from '../components/ScriptureView';
import { LoadingState, Notice } from '../components/States';
import { ApiError, adminPreview } from '../lib/api';
import { formatNumber } from '../lib/catalogue';
import { tocPathForUnit, unitLabel } from '../lib/navigation';

type PreviewState =
  | { status: 'loading' }
  | { status: 'error'; message: string; unauthorized: boolean }
  | { status: 'ready'; data: AdminPreviewResponse };

/**
 * Private admin preview of an imported book (any status except hard-deleted). Shows source
 * warnings, metadata and the sanitised section HTML exactly as it will render in the reader.
 */
export function AdminPreviewPage() {
  const { bookId = '' } = useParams();
  const [state, setState] = useState<PreviewState>({ status: 'loading' });
  const [sectionIndex, setSectionIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    setSectionIndex(0);
    void (async () => {
      try {
        const data = await adminPreview(bookId);
        if (!cancelled) setState({ status: 'ready', data });
      } catch (err) {
        if (cancelled) return;
        const unauthorized = err instanceof ApiError && err.status === 401;
        setState({
          status: 'error',
          unauthorized,
          message: err instanceof Error ? err.message : 'முன்னோட்டத்தை ஏற்ற முடியவில்லை.',
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bookId]);

  if (state.status === 'loading') {
    return (
      <div className="container page admin-preview-page">
        <LoadingState label="முன்னோட்டம் ஏற்றப்படுகிறது…" />
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="container page admin-preview-page">
        <nav className="breadcrumb" aria-label="வழிகாட்டி">
          <Link to="/admin">← நிர்வாகம்</Link>
        </nav>
        <Notice tone={state.unauthorized ? 'warning' : 'error'}>
          {state.message}{' '}
          {state.unauthorized ? (
            <Link to="/admin" className="text-link">
              மீண்டும் உள்நுழையவும்
            </Link>
          ) : null}
        </Notice>
      </div>
    );
  }

  const { book, bundle } = state.data;
  const version = book.currentVersion;
  const units = bundle.units;
  const safeIndex = Math.min(Math.max(0, sectionIndex), Math.max(0, units.length - 1));
  const unit = units[safeIndex];
  const unitPath = unit ? tocPathForUnit(bundle.toc, unit.id) : [];
  const unitTitle = unitLabel(unit, unitPath);
  const optionText = (candidate: (typeof units)[number]): string => {
    const path = tocPathForUnit(bundle.toc, candidate.id);
    if (path.length > 0) return path.map((node) => node.label).join(' › ');
    return candidate.label ?? candidate.sectionId;
  };

  return (
    <div className="container page admin-preview-page">
      <nav className="breadcrumb" aria-label="வழிகாட்டி">
        <Link to="/admin">← நிர்வாகம்</Link>
      </nav>

      <header className="page-head">
        <p className="eyebrow">
          முன்னோட்டம் · <code>{book.bookId}</code> · நிலை: {book.status}
        </p>
        <h1 className="page-title">{bundle.metadata.title}</h1>
        <p className="page-sub">
          {bundle.metadata.author ?? 'ஆசிரியர் தகவல் இல்லை'}
          {bundle.metadata.translator ? ` · மொழிபெயர்ப்பு: ${bundle.metadata.translator}` : ''}
          {bundle.metadata.publisher ? ` · ${bundle.metadata.publisher}` : ''}
        </p>
        <p className="page-sub">
          பதிப்பு v{bundle.version} · {formatNumber(units.length)} வாசிப்புப் பிரிவுகள் · ஆஃப்லைன் பேக்கேஜ்{' '}
          {version?.bundleSize != null ? formatBytes(version.bundleSize) : '—'} · மூல EPUB {version ? formatBytes(version.epubSize) : '—'} ·
          இறக்குமதி {formatDateTime(version?.createdAt)}
        </p>
      </header>

      {version && version.warnings.length > 0 ? (
        <Notice tone="warning">
          <strong>பாகுபடுத்துதல் எச்சரிக்கைகள் ({version.warnings.length}):</strong> உரை தானாக மாற்றப்படவில்லை; இவற்றைச் சரிபார்த்த பிறகே
          வெளியிடவும்.
          <ul className="admin-warning-list">
            {version.warnings.map((w, i) => (
              <li key={`${w.code}-${i}`}>
                <code>{w.code}</code>
                {w.sectionId ? ` · ${w.sectionId}` : ''} — {w.message}
                {w.detail ? <span className="muted"> ({w.detail})</span> : null}
              </li>
            ))}
          </ul>
        </Notice>
      ) : (
        <Notice tone="info">பாகுபடுத்துதலில் எச்சரிக்கைகள் எதுவும் இல்லை.</Notice>
      )}

      {book.status !== 'published' ? (
        <Notice tone="info">இந்த நூல் இன்னும் பொது நூலகத்தில் வெளியிடப்படவில்லை — இது தனிப்பட்ட முன்னோட்டம் மட்டுமே.</Notice>
      ) : null}

      <div className="admin-preview-controls">
        <label className="field">
          <span className="field-label">
            பிரிவு {safeIndex + 1} / {units.length}
          </span>
          <select
            className="select"
            value={safeIndex}
            onChange={(event) => setSectionIndex(Number(event.target.value))}
            disabled={units.length === 0}
          >
            {units.map((u, i) => (
              <option key={u.id} value={i}>
                {i + 1}. {optionText(u)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {unit ? (
        <section className="admin-preview-sheet" aria-label="உரை முன்னோட்டம்">
          <header className="reader-ref">
            <h2 className="reader-ref__book">{bundle.metadata.title}</h2>
            <nav className="reader-crumbs" aria-label="வழிகாட்டி">
              {unitPath.map((crumb, index) => (
                <span key={crumb.id} className="reader-crumbs__item">
                  {index > 0 ? (
                    <span className="reader-crumbs__sep" aria-hidden="true">
                      ›
                    </span>
                  ) : null}
                  <span
                    className={`reader-crumbs__current${index === unitPath.length - 1 ? ' reader-crumbs__current--active' : ''}`}
                  >
                    {crumb.label}
                  </span>
                </span>
              ))}
            </nav>
            <p className="reader-ref__position">
              பிரிவு {safeIndex + 1} / {units.length}
              {unitTitle ? ` · ${unitTitle}` : ''}
            </p>
          </header>
          <ScriptureView key={unit.id} html={unit.html} />
        </section>
      ) : (
        <p className="muted">இந்த நூலில் வாசிப்புப் பிரிவுகள் எதுவும் இல்லை.</p>
      )}
    </div>
  );
}
