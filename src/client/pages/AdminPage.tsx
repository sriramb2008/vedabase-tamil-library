import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CATEGORY_KEYS, CATEGORY_LABELS } from '../../shared/constants';
import { formatBytes, formatDateTime } from '../../shared/format';
import type {
  AdminBook,
  AdminBookListResponse,
  AdminSessionResponse,
  AdminUser,
  AuditEvent,
  BookStatus,
} from '../../shared/types';
import { Notice } from '../components/States';
import {
  ApiError,
  adminAudit,
  adminDeleteBook,
  adminListBooks,
  adminLogin,
  adminLogout,
  adminMe,
  adminPatchBook,
  adminPublishBook,
  adminReplaceBook,
  adminUnpublishBook,
  adminUploadBooks,
  adminUploadCover,
  type MetadataPatch,
  type UploadResponse,
} from '../lib/api';
import { formatNumber } from '../lib/catalogue';
import { useLibrary } from '../state/LibraryContext';
import { useToast } from '../state/ToastContext';

type SessionState =
  | { status: 'checking' }
  | { status: 'anon'; reason?: string }
  | { status: 'authed'; user: AdminUser; csrf: string };

const STATUS_LABELS: Record<BookStatus, string> = {
  draft: 'வரைவு',
  published: 'வெளியிடப்பட்டது',
  unpublished: 'வெளியிடப்படவில்லை',
  deleted: 'நீக்கப்பட்டது (soft delete)',
};

const OUTCOME_LABELS: Record<string, string> = {
  imported: 'இறக்குமதியானது (வரைவு)',
  unchanged: 'ஏற்கனவே உள்ளது — மாற்றமில்லை',
  duplicate: 'நகல் (ஏற்கனவே வேறு bookId-இல் உள்ளது)',
  rejected: 'நிராகரிக்கப்பட்டது',
};

function isUnauthorized(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/* ------------------------------ book card ------------------------------ */

interface AdminBookCardProps {
  book: AdminBook;
  csrf: string;
  onChanged: (message: string) => void;
  onAuthLost: () => void;
}

function AdminBookCard({ book, csrf, onChanged, onAuthLost }: AdminBookCardProps) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    title: book.currentVersion?.title ?? '',
    subtitle: book.currentVersion?.subtitle ?? '',
    author: book.currentVersion?.author ?? '',
    translator: book.currentVersion?.translator ?? '',
    publisher: book.currentVersion?.publisher ?? '',
    description: book.currentVersion?.description ?? '',
    language: book.currentVersion?.language ?? '',
    category: book.category,
  });
  const [coverName, setCoverName] = useState('');
  const [replaceName, setReplaceName] = useState('');
  const coverInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  // Keep the metadata form in sync when the server returns an updated book.
  useEffect(() => {
    setForm({
      title: book.currentVersion?.title ?? '',
      subtitle: book.currentVersion?.subtitle ?? '',
      author: book.currentVersion?.author ?? '',
      translator: book.currentVersion?.translator ?? '',
      publisher: book.currentVersion?.publisher ?? '',
      description: book.currentVersion?.description ?? '',
      language: book.currentVersion?.language ?? '',
      category: book.category,
    });
  }, [book]);

  const run = async (label: string, action: () => Promise<string>): Promise<void> => {
    if (busy) return;
    setBusy(label);
    setError(null);
    try {
      const message = await action();
      showToast(message, { tone: 'success' });
      onChanged(message);
    } catch (err) {
      if (isUnauthorized(err)) {
        onAuthLost();
        return;
      }
      const message = errorText(err, 'செயல் தோல்வியடைந்தது.');
      setError(message);
      showToast(message, { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const handlePublish = () =>
    void run('publish', async () => {
      await adminPublishBook(book.bookId, csrf);
      return `“${book.currentVersion?.title ?? book.bookId}” வெளியிடப்பட்டது.`;
    });

  const handleUnpublish = () =>
    void run('unpublish', async () => {
      await adminUnpublishBook(book.bookId, csrf);
      return `“${book.currentVersion?.title ?? book.bookId}” வெளியிடப்படவில்லை (பட்டியலிலிருந்து மறைக்கப்பட்டது).`;
    });

  const handleDelete = () =>
    void run('delete', async () => {
      await adminDeleteBook(book.bookId, csrf);
      setConfirmDelete(false);
      return 'நூல் soft delete செய்யப்பட்டது — மூல நகல்கள் அழிக்கப்படவில்லை.';
    });

  const handleSaveMetadata = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run('patch', async () => {
      const patch: MetadataPatch = {
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || null,
        author: form.author.trim() || null,
        translator: form.translator.trim() || null,
        publisher: form.publisher.trim() || null,
        description: form.description.trim() || null,
        language: form.language.trim(),
        category: form.category,
      };
      await adminPatchBook(book.bookId, patch, csrf);
      setEditing(false);
      return 'விளக்கம்/மேனிலைத் தகவல் சேமிக்கப்பட்டது.';
    });
  };

  const handleReplace = () => {
    const file = replaceInputRef.current?.files?.[0];
    if (!file) {
      setError('மாற்றுவதற்கு ஒரு .epub கோப்பைத் தேர்ந்தெடுக்கவும்.');
      return;
    }
    void run('replace', async () => {
      const response = await adminReplaceBook(book.bookId, file, csrf);
      setReplaceName('');
      if (replaceInputRef.current) replaceInputRef.current.value = '';
      const outcome = response.result;
      if (outcome.status === 'rejected') throw new Error(outcome.message ?? 'மாற்றீடு நிராகரிக்கப்பட்டது.');
      if (outcome.status === 'duplicate') {
        return `இந்த EPUB ஏற்கனவே “${outcome.existingBookId ?? 'வேறு நூல்'}” என்பதன் நகலாக உள்ளது — மாற்றீடு செய்யப்படவில்லை.`;
      }
      if (outcome.status === 'unchanged') return 'அதே EPUB உள்ளடக்கம் — மாற்றமில்லை.';
      return `புதிய பதிப்பு v${outcome.version ?? '?'} உருவாக்கப்பட்டது; bookId அப்படியே பாதுகாக்கப்பட்டது. நிலை: ${STATUS_LABELS[response.book?.status ?? 'draft']} — முன்னோட்டத்தைச் சரிபார்த்து வெளியிடவும்.`;
    });
  };

  const handleCover = () => {
    const file = coverInputRef.current?.files?.[0];
    if (!file) {
      setError('அட்டைப் படத்திற்கு PNG, JPEG அல்லது WebP கோப்பைத் தேர்ந்தெடுக்கவும்.');
      return;
    }
    void run('cover', async () => {
      await adminUploadCover(book.bookId, file, csrf);
      setCoverName('');
      if (coverInputRef.current) coverInputRef.current.value = '';
      return 'அட்டைப் படம் புதுப்பிக்கப்பட்டது.';
    });
  };

  const version = book.currentVersion;
  const warnings = version?.warnings ?? [];
  const canPublish = book.status === 'draft' || book.status === 'unpublished';
  const canUnpublish = book.status === 'published';
  const canDelete = book.status !== 'deleted';

  return (
    <li className={`admin-book admin-book--${book.status}`}>
      <div className="admin-book__head">
        <div className="admin-book__title-wrap">
          <h3 className="admin-book__title">
            {version?.title ?? version?.originalFilename ?? book.bookId}
          </h3>
          <p className="admin-book__ids">
            <code>{book.bookId}</code> · {CATEGORY_LABELS[book.category] ?? book.category} ·{' '}
            <span className={`status-pill status-pill--${book.status}`}>{STATUS_LABELS[book.status]}</span>
          </p>
        </div>
        <div className="admin-book__actions">
          <Link to={`/admin/preview/${encodeURIComponent(book.bookId)}`} className="btn btn--ghost btn--small">
            முன்னோட்டம்
          </Link>
          {canPublish ? (
            <button type="button" className="btn btn--primary btn--small" onClick={handlePublish} disabled={busy !== null}>
              {busy === 'publish' ? 'வெளியிடுகிறது…' : 'வெளியிடு'}
            </button>
          ) : null}
          {canUnpublish ? (
            <button type="button" className="btn btn--ghost btn--small" onClick={handleUnpublish} disabled={busy !== null}>
              {busy === 'unpublish' ? 'மறைக்கிறது…' : 'வெளியீட்டை நிறுத்து'}
            </button>
          ) : null}
          {canDelete ? (
            confirmDelete ? (
              <span className="confirm-inline confirm-inline--small" role="group" aria-label="நீக்குதலை உறுதிப்படுத்து">
                <span>soft delete செய்யவா?</span>
                <button type="button" className="btn btn--danger btn--small" onClick={handleDelete} disabled={busy !== null}>
                  ஆம், நீக்கு
                </button>
                <button type="button" className="btn btn--quiet btn--small" onClick={() => setConfirmDelete(false)}>
                  ரத்து
                </button>
              </span>
            ) : (
              <button type="button" className="btn btn--quiet btn--small" onClick={() => setConfirmDelete(true)} disabled={busy !== null}>
                நீக்கு
              </button>
            )
          ) : null}
        </div>
      </div>

      <dl className="admin-book__facts">
        <div>
          <dt>தற்போதைய பதிப்பு</dt>
          <dd>
            v{version?.version ?? '—'} · {version ? formatNumber(version.stats.sectionCount) : '—'} பகுதிகள் ·{' '}
            {version ? formatBytes(version.bundleSize ?? 0) : '—'}
          </dd>
        </div>
        <div>
          <dt>மூல EPUB</dt>
          <dd>
            {version?.originalFilename ?? '—'} · {version ? formatBytes(version.epubSize) : '—'}
            {book.sourceFolder ? ` · மூலக் கோப்புறை: ${book.sourceFolder}` : ''}
          </dd>
        </div>
        <div>
          <dt>checksum (SHA‑256)</dt>
          <dd>
            <code className="mono-break">{version?.bundleSha256 ?? '—'}</code>
          </dd>
        </div>
        <div>
          <dt>உருவாக்கம் / புதுப்பிப்பு</dt>
          <dd>
            {formatDateTime(book.createdAt)} · {formatDateTime(book.updatedAt)}
            {book.publishedAt ? ` · வெளியீடு: ${formatDateTime(book.publishedAt)}` : ''}
          </dd>
        </div>
        {book.status === 'deleted' ? (
          <div>
            <dt>soft delete</dt>
            <dd>{formatDateTime(book.deletedAt)} — மூல மாஸ்டர் நகல்களும் பதிப்புகளும் அழியாமல் சேமிக்கப்பட்டுள்ளன.</dd>
          </div>
        ) : null}
      </dl>

      {warnings.length > 0 ? (
        <details className="admin-book__details">
          <summary>
            பாகுபடுத்துதல் எச்சரிக்கைகள் ({warnings.length}) — உரை மாற்றப்படவில்லை; கவனிக்க வேண்டியவை
          </summary>
          <ul className="admin-warning-list">
            {warnings.map((w, i) => (
              <li key={`${w.code}-${i}`}>
                <code>{w.code}</code>
                {w.sectionId ? ` · ${w.sectionId}` : ''} — {w.message}
                {w.detail ? <span className="muted"> ({w.detail})</span> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {error ? (
        <p className="notice notice--error admin-book__error" role="alert">
          {error}
        </p>
      ) : null}

      <details className="admin-book__details">
        <summary>மேனிலைத் தகவலைத் திருத்து, EPUB மாற்று, அட்டை மாற்று</summary>
        <div className="admin-book__panels">
          {!editing ? (
            <div>
              <button type="button" className="btn btn--ghost btn--small" onClick={() => setEditing(true)}>
                மேனிலைத் தகவலைத் திருத்து
              </button>
            </div>
          ) : (
            <form className="admin-form" onSubmit={handleSaveMetadata}>
              <div className="admin-form__grid">
                <label className="field">
                  <span className="field-label">தலைப்பு</span>
                  <input
                    className="input"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    required
                    maxLength={300}
                  />
                </label>
                <label className="field">
                  <span className="field-label">துணைத் தலைப்பு</span>
                  <input
                    className="input"
                    value={form.subtitle}
                    onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                    maxLength={300}
                  />
                </label>
                <label className="field">
                  <span className="field-label">ஆசிரியர் / ஆசிரியர் குழு</span>
                  <input
                    className="input"
                    value={form.author}
                    onChange={(e) => setForm({ ...form, author: e.target.value })}
                    maxLength={300}
                  />
                </label>
                <label className="field">
                  <span className="field-label">மொழிபெயர்ப்பாளர்</span>
                  <input
                    className="input"
                    value={form.translator}
                    onChange={(e) => setForm({ ...form, translator: e.target.value })}
                    maxLength={300}
                  />
                </label>
                <label className="field">
                  <span className="field-label">வெளியீட்டாளர்</span>
                  <input
                    className="input"
                    value={form.publisher}
                    onChange={(e) => setForm({ ...form, publisher: e.target.value })}
                    maxLength={200}
                  />
                </label>
                <label className="field">
                  <span className="field-label">மொழிக் குறியீடு</span>
                  <input
                    className="input"
                    value={form.language}
                    onChange={(e) => setForm({ ...form, language: e.target.value })}
                    maxLength={12}
                  />
                </label>
                <label className="field">
                  <span className="field-label">பிரிவு</span>
                  <select
                    className="select"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                  >
                    {CATEGORY_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {CATEGORY_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="field">
                <span className="field-label">விளக்கம்</span>
                <textarea
                  className="input textarea"
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  maxLength={6000}
                />
              </label>
              <div className="admin-form__actions">
                <button type="submit" className="btn btn--primary btn--small" disabled={busy !== null}>
                  {busy === 'patch' ? 'சேமிக்கிறது…' : 'மாற்றங்களைச் சேமி'}
                </button>
                <button type="button" className="btn btn--quiet btn--small" onClick={() => setEditing(false)} disabled={busy !== null}>
                  ரத்து
                </button>
                <span className="field-hint">இங்குள்ள மதிப்புகள் மட்டுமே பயனர் பக்கங்களில் காட்டப்படும் விளக்கத்தை மாற்றும்; மூல உரை/அத்தியாய labels மாற்றப்படா.</span>
              </div>
            </form>
          )}

          <div className="admin-book__replace">
            <h4 className="admin-book__subhead">EPUB-ஐப் புதிய பதிப்பாக மாற்று</h4>
            <p className="field-hint">
              அதே bookId-இல் புதிய பதிப்பு (v{(version?.version ?? 1) + 1}) உருவாக்கப்படும்; பழைய பதிப்புகள் மாஸ்டர் நகலாக வைக்கப்படும்.
              புதிய பதிப்பு எப்போதும் <strong>வரைவு (draft)</strong> நிலையில் தொடங்கும் — வெளியிடப்பட்ட நூலாக இருந்தால் முன்னோட்டம்
              சரிபார்க்கும் வரை பொது நூலகத்திலிருந்து தற்காலிகமாக மறையும்; பின்னர் மீண்டும் வெளியிடவும். வாசிப்பாளர்கள் checksum
              சரிபார்த்த பிறகே புதிய பதிப்பிற்கு புதுப்பிக்க முடியும்.
            </p>
            <div className="file-row">
              <input
                ref={replaceInputRef}
                type="file"
                accept=".epub,application/epub+zip"
                aria-label="மாற்றீடு EPUB கோப்பு"
                onChange={(e) => setReplaceName(e.target.files?.[0]?.name ?? '')}
              />
              <button type="button" className="btn btn--ghost btn--small" onClick={handleReplace} disabled={busy !== null || !replaceName}>
                {busy === 'replace' ? 'மாற்றுகிறது…' : 'EPUB மாற்று'}
              </button>
            </div>
          </div>

          <div className="admin-book__replace">
            <h4 className="admin-book__subhead">அட்டைப் படத்தை மாற்று</h4>
            <p className="field-hint">PNG, JPEG அல்லது WebP மட்டுமே (சேவையகத்தில் MIME sniffing செய்யப்படும்).</p>
            <div className="file-row">
              <input
                ref={coverInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label="அட்டைப் படக் கோப்பு"
                onChange={(e) => setCoverName(e.target.files?.[0]?.name ?? '')}
              />
              <button type="button" className="btn btn--ghost btn--small" onClick={handleCover} disabled={busy !== null || !coverName}>
                {busy === 'cover' ? 'பதிவேற்றுகிறது…' : 'அட்டை மாற்று'}
              </button>
            </div>
          </div>
        </div>
      </details>

      {book.versions.length > 1 ? (
        <details className="admin-book__details">
          <summary>பதிப்புகளின் வரலாறு ({book.versions.length})</summary>
          <ul className="admin-version-list">
            {book.versions.map((v) => (
              <li key={v.versionId}>
                v{v.version} · {v.originalFilename} · {formatBytes(v.epubSize)} · {formatDateTime(v.createdAt)} · {v.importedBy}
                {v.isCurrent ? ' · தற்போதையது' : ''}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  );
}

/* ------------------------------ admin page ------------------------------ */

/** Private single-owner admin: login, upload EPUB drafts, preview, publish/unpublish, edit, replace, soft delete, audit trail. */
export function AdminPage() {
  const { showToast } = useToast();
  const { refreshCatalogue } = useLibrary();
  const [session, setSession] = useState<SessionState>({ status: 'checking' });
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [data, setData] = useState<AdminBookListResponse | null>(null);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [category, setCategory] = useState('bg');
  const [files, setFiles] = useState<File[]>([]);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadResponse, setUploadResponse] = useState<UploadResponse | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const csrf = session.status === 'authed' ? session.csrf : null;

  const handleAuthLost = useCallback(() => {
    setSession({ status: 'anon', reason: 'அமர்வு காலாவதியானது அல்லது அனுமதி இல்லை. மீண்டும் உள்நுழையவும்.' });
    setData(null);
    setEvents([]);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const me = await adminMe();
        if (!cancelled) setSession({ status: 'authed', user: me.user, csrf: me.csrfToken });
      } catch (err) {
        if (!cancelled) {
          setSession({
            status: 'anon',
            reason: err instanceof ApiError && err.status === 401 ? undefined : 'நிர்வாக அமர்வைச் சரிபார்க்க முடியவில்லை.',
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadAll = useCallback(
    async (token: string) => {
      setLoading(true);
      setListError(null);
      try {
        const [books, audit] = await Promise.all([adminListBooks(), adminAudit(80)]);
        setData(books);
        setEvents(audit.events);
      } catch (err) {
        if (isUnauthorized(err)) {
          handleAuthLost();
          return;
        }
        setListError(errorText(err, 'நிர்வாகத் தரவை ஏற்ற முடியவில்லை.'));
      } finally {
        setLoading(false);
      }
      void token;
    },
    [handleAuthLost],
  );

  useEffect(() => {
    if (session.status !== 'authed') return;
    void loadAll(session.csrf);
  }, [session, loadAll]);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loginBusy) return;
    setLoginError(null);
    setLoginBusy(true);
    try {
      const res: AdminSessionResponse = await adminLogin(username.trim(), password);
      setPassword('');
      setSession({ status: 'authed', user: res.user, csrf: res.csrfToken });
    } catch (err) {
      setLoginError(errorText(err, 'உள்நுழைவு தோல்வியடைந்தது.'));
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    if (!csrf) return;
    try {
      await adminLogout(csrf);
    } catch {
      // Even if the server session already expired, clear local state.
    }
    setSession({ status: 'anon' });
    setData(null);
    setEvents([]);
  };

  const handleUpload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!csrf || uploadBusy) return;
    if (files.length === 0) {
      setUploadError('குறைந்தது ஒரு .epub கோப்பையாவது தேர்ந்தெடுக்கவும்.');
      return;
    }
    const nonEpub = files.filter((f) => !/\.epub$/i.test(f.name));
    if (nonEpub.length > 0) {
      setUploadError(`EPUB கோப்புகள் மட்டுமே ஏற்கப்படும் (.epub): ${nonEpub.map((f) => f.name).join(', ')}`);
      return;
    }
    setUploadError(null);
    setUploadResponse(null);
    setUploadBusy(true);
    try {
      const res = await adminUploadBooks(files, category, csrf);
      setUploadResponse(res);
      setFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = '';
      const imported = res.results.filter((r) => r.outcome.status === 'imported').length;
      showToast(
        imported > 0 ? `${imported} நூல்(கள்) வரைவாக இறக்குமதி செய்யப்பட்டன.` : 'புதிய நூல்கள் எதுவும் இறக்குமதியாகவில்லை — முடிவுகளைப் பார்க்கவும்.',
        { tone: imported > 0 ? 'success' : 'info' },
      );
      await loadAll(csrf);
    } catch (err) {
      if (isUnauthorized(err)) {
        handleAuthLost();
        return;
      }
      setUploadError(errorText(err, 'பதிவேற்றம் தோல்வியடைந்தது.'));
    } finally {
      setUploadBusy(false);
    }
  };

  const handleChanged = (): void => {
    if (csrf) {
      void loadAll(csrf);
      void refreshCatalogue({ silent: true });
    }
  };

  /* ------------------------------ checking ------------------------------ */

  if (session.status === 'checking') {
    return (
      <div className="container page admin-page">
        <div className="state-block" role="status" aria-live="polite" aria-busy="true">
          <p className="state-block__title">நிர்வாக அமர்வு சரிபார்க்கப்படுகிறது…</p>
        </div>
      </div>
    );
  }

  /* ------------------------------ login ------------------------------ */

  if (session.status === 'anon') {
    return (
      <div className="container page admin-page admin-page--login">
        <header className="page-head">
          <p className="eyebrow">தனியுரிமை · ஒரே உரிமையாளர்</p>
          <h1 className="page-title">நிர்வாக உள்நுழைவு</h1>
          <p className="page-sub">
            இது ஒரு தனிப்பட்ட, உள்ளூர் நிர்வாகப் பகுதி. கடவுச்சொல் scrypt hash ஆகச் சேமிக்கப்பட்டுள்ளது; அமர்வுகள் HttpOnly
            குக்கீயிலும், மாற்றங்களுக்கு CSRF பாதுகாப்பும் உள்ளது.
          </p>
        </header>
        {session.reason ? <Notice tone="warning">{session.reason}</Notice> : null}
        {loginError ? (
          <Notice tone="error">
            <span role="alert">{loginError}</span>
          </Notice>
        ) : null}
        <form className="admin-login" onSubmit={handleLogin} autoComplete="off">
          <label className="field">
            <span className="field-label">பயனர் பெயர்</span>
            <input
              className="input"
              name="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
              maxLength={80}
              autoFocus
            />
          </label>
          <label className="field">
            <span className="field-label">கடவுச்சொல்</span>
            <input
              className="input"
              type="password"
              name="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              maxLength={300}
            />
          </label>
          <button type="submit" className="btn btn--primary" disabled={loginBusy}>
            {loginBusy ? 'உள்நுழைகிறது…' : 'உள்நுழைக'}
          </button>
          <p className="field-hint">
            கடவுச்சொல் <code>.env</code> கோப்பில் மட்டுமே உள்ளது (இந்தக் காட்சியில் காட்டப்படாது). பல தோல்வியான முயற்சிகளுக்குப் பிறகு
            கணக்கு தற்காலிகமாகப் பூட்டப்படும். <code>npm run admin:setup</code> மூலம் கடவுச்சொல்லை மாற்றலாம்.
          </p>
        </form>
      </div>
    );
  }

  /* ------------------------------ dashboard ------------------------------ */

  const books = data?.books ?? [];
  const counts = data?.counts ?? {};
  const sorted = [...books].sort((a, b) => {
    const order = (s: BookStatus) => (s === 'draft' ? 0 : s === 'published' ? 1 : s === 'unpublished' ? 2 : 3);
    const diff = order(a.status) - order(b.status);
    return diff !== 0 ? diff : a.sortOrder - b.sortOrder || a.bookId.localeCompare(b.bookId);
  });

  return (
    <div className="container page admin-page">
      <header className="page-head admin-head">
        <div>
          <p className="eyebrow">தனிப்பட்ட நிர்வாகம்</p>
          <h1 className="page-title">நிர்வாகப் பலகை</h1>
          <p className="page-sub">
            உள்நுழைந்தவர்: <strong>{session.user.username}</strong> ({session.user.role}) · வெளியிடப்பட்ட நூல்கள் மட்டுமே பொது
            நூலகத்திலும் ஒத்திசைவிலும் தோன்றும்.
          </p>
        </div>
        <div className="admin-head__actions">
          <button type="button" className="btn btn--ghost btn--small" onClick={() => void loadAll(session.csrf)} disabled={loading}>
            {loading ? 'ஏற்றுகிறது…' : 'புதுப்பி'}
          </button>
          <button type="button" className="btn btn--quiet btn--small" onClick={() => void handleLogout()}>
            வெளியேறு
          </button>
        </div>
      </header>

      {listError ? (
        <Notice tone="error">
          {listError}{' '}
          <button type="button" className="btn btn--quiet btn--inline" onClick={() => void loadAll(session.csrf)}>
            மீண்டும் முயலவும்
          </button>
        </Notice>
      ) : null}

      <dl className="admin-counts" aria-label="நூல் நிலை கணக்கு">
        <div>
          <dt>வரைவு</dt>
          <dd>{counts.draft ?? 0}</dd>
        </div>
        <div>
          <dt>வெளியிடப்பட்டது</dt>
          <dd>{counts.published ?? 0}</dd>
        </div>
        <div>
          <dt>வெளியீடு நிறுத்தப்பட்டது</dt>
          <dd>{counts.unpublished ?? 0}</dd>
        </div>
        <div>
          <dt>நீக்கப்பட்டது</dt>
          <dd>{counts.deleted ?? 0}</dd>
        </div>
      </dl>

      {/* Upload drafts */}
      <section className="admin-section" aria-labelledby="admin-upload-title">
        <h2 id="admin-upload-title" className="section-title section-title--small">
          புதிய EPUB-களை வரைவாகப் பதிவேற்று
        </h2>
        <p className="section-lead">
          EPUB கோப்புகள் மட்டுமே (ZIP அடிப்படையிலானது; MIME sniffing சேவையகத்தில்). ஒவ்வொரு கோப்பும் சேவையகத்தில் பாகுபடுத்தப்பட்டு,
          சுத்திகரிக்கப்பட்ட HTML ஆகச் சேமிக்கப்பட்டு, <strong>வரைவு</strong> நிலையில் உருவாக்கப்படும். வெளியிடும் வரை பொது நூலகத்தில்
          தோன்றாது. முன்னோட்டத்தைப் பார்த்து, எச்சரிக்கைகளைச் சரிபார்த்த பிறகே வெளியிடவும்.
        </p>
        {uploadError ? (
          <Notice tone="error">
            <span role="alert">{uploadError}</span>
          </Notice>
        ) : null}
        <form className="admin-upload" onSubmit={handleUpload}>
          <label className="field">
            <span className="field-label">பிரிவு</span>
            <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORY_KEYS.map((key) => (
                <option key={key} value={key}>
                  {CATEGORY_LABELS[key]} ({key})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">EPUB கோப்புகள் (.epub; ஒன்று அல்லது பல)</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".epub,application/epub+zip"
              multiple
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            />
          </label>
          <button type="submit" className="btn btn--primary" disabled={uploadBusy || files.length === 0}>
            {uploadBusy ? 'பதிவேற்றி பாகுபடுத்துகிறது…' : `வரைவாகப் பதிவேற்று (${files.length})`}
          </button>
        </form>

        {uploadResponse ? (
          <div className="admin-upload-results" role="status" aria-live="polite">
            <h3 className="admin-book__subhead">பதிவேற்ற முடிவுகள்</h3>
            <ul className="admin-upload-results__list">
              {uploadResponse.results.map((r, i) => (
                <li key={`${r.originalFilename}-${i}`} className={`upload-result upload-result--${r.outcome.status}`}>
                  <strong>{r.originalFilename}</strong> — {OUTCOME_LABELS[r.outcome.status] ?? r.outcome.status}
                  {r.outcome.status === 'imported' || r.outcome.status === 'unchanged' ? (
                    <span>
                      {' '}
                      · {r.outcome.bookId ? `${r.outcome.title ?? r.outcome.bookId} [${r.outcome.bookId}]` : ''}
                      {r.outcome.version ? ` · v${r.outcome.version}` : ''}
                      {r.outcome.warnings?.length ? ` · ${r.outcome.warnings.length} எச்சரிக்கை(கள்)` : ''}
                    </span>
                  ) : null}
                  {r.outcome.message ? <span> — {r.outcome.message}</span> : null}
                  {r.outcome.existingBookId ? <span> (ஏற்கனவே: {r.outcome.existingBookId})</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      {/* Books */}
      <section className="admin-section" aria-labelledby="admin-books-title">
        <h2 id="admin-books-title" className="section-title section-title--small">
          நூல்கள் ({books.length})
        </h2>
        {loading && !data ? (
          <div className="state-block" role="status" aria-busy="true">
            <p className="state-block__title">நூல் பட்டியல் ஏற்றப்படுகிறது…</p>
          </div>
        ) : sorted.length === 0 ? (
          <p className="muted">இன்னும் எந்த நூலும் இறக்குமதி செய்யப்படவில்லை. மேலே ஒரு EPUB-ஐப் பதிவேற்றவும் அல்லது npm run import இயக்கவும்.</p>
        ) : (
          <ul className="admin-books" role="list">
            {sorted.map((book) => (
              <AdminBookCard key={book.bookId} book={book} csrf={session.csrf} onChanged={handleChanged} onAuthLost={handleAuthLost} />
            ))}
          </ul>
        )}
      </section>

      {/* Audit log */}
      <section className="admin-section" aria-labelledby="admin-audit-title">
        <h2 id="admin-audit-title" className="section-title section-title--small">
          தணிக்கைப் பதிவு (சமீபத்திய {events.length})
        </h2>
        <p className="section-lead">உள்நுழைவு, பதிவேற்றம், வெளியீடு, மாற்றீடு, நீக்கம் — அனைத்தும் நேர முத்திரையுடன் பதிவாகின்றன.</p>
        {events.length === 0 ? (
          <p className="muted">இன்னும் தணிக்கை நிகழ்வுகள் இல்லை.</p>
        ) : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="தணிக்கைப் பதிவு அட்டவணை">
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">நேரம்</th>
                  <th scope="col">செயலாளர்</th>
                  <th scope="col">செயல்</th>
                  <th scope="col">நூல்</th>
                  <th scope="col">விவரம்</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id}>
                    <td>{formatDateTime(event.at)}</td>
                    <td>{event.actor}</td>
                    <td>
                      <code>{event.action}</code>
                    </td>
                    <td>{event.bookId ?? '—'}</td>
                    <td>
                      {event.detail === null || event.detail === undefined ? '—' : <code className="audit-detail">{JSON.stringify(event.detail)}</code>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
