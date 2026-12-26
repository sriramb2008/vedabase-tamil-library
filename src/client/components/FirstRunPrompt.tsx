import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatBytes } from '../../shared/format';
import { useLibrary } from '../state/LibraryContext';
import { useSettings } from '../state/SettingsContext';
import { useToast } from '../state/ToastContext';

/**
 * First-run download prompt. Shown only when the user has not yet decided, no books are stored
 * locally and the catalogue has published books. Choices are saved; "download all" starts real
 * checksum-verified downloads of every published book.
 */
export function FirstRunPrompt() {
  const { settings, updateSettings } = useSettings();
  const { catalogue, localBooks, downloadMany } = useLibrary();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  const visible =
    settings.firstRunPolicy === 'ask' &&
    !settings.firstRunPromptDone &&
    localBooks.length === 0 &&
    Boolean(catalogue && catalogue.books.length > 0);

  if (!visible || !catalogue) return null;

  const totalBytes = catalogue.books.reduce((sum, b) => sum + (b.fileSize || 0), 0);
  const count = catalogue.books.length;

  const handleAll = async () => {
    setBusy(true);
    await updateSettings({ firstRunPolicy: 'all', firstRunPromptDone: true });
    try {
      const result = await downloadMany(catalogue.books, { mode: 'manual' });
      if (result.failed > 0) {
        showToast(
          `${result.succeeded} நூல்கள் பதிவிறக்கப்பட்டன; ${result.failed} தோல்வியடைந்தன. பதிவிறக்கங்கள் பக்கத்தில் மீண்டும் முயலவும்.`,
          { tone: 'error' },
        );
      } else {
        showToast(`அனைத்து ${result.succeeded} நூல்களும் ஆஃப்லைனுக்குப் பதிவிறக்கப்பட்டன.`, { tone: 'success' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleChoose = async () => {
    await updateSettings({ firstRunPolicy: 'none', firstRunPromptDone: true });
    navigate('/downloads');
  };

  const handleNone = async () => {
    await updateSettings({ firstRunPolicy: 'none', firstRunPromptDone: true });
  };

  return (
    <aside className="first-run" aria-labelledby="first-run-title">
      <div className="first-run__text">
        <h2 id="first-run-title" className="first-run__title">
          நூல்களை ஆஃப்லைனுக்குப் பதிவிறக்கவா?
        </h2>
        <p className="first-run__desc">
          வெளியிடப்பட்ட {count} நூல்களின் ஆஃப்லைன் நகல்கள் சுமார் {formatBytes(totalBytes)} இடத்தை எடுக்கும். பதிவிறக்கிய பிறகு
          இணையம் இல்லாமலும் வாசிக்கலாம்; உங்கள் வாசிப்பு முன்னேற்றமும் பதிவிறக்கமும் இந்தச் சாதனத்திலேயே இருக்கும்.
        </p>
      </div>
      <div className="first-run__actions">
        <button type="button" className="btn btn--primary" onClick={() => void handleAll()} disabled={busy}>
          {busy ? 'பதிவிறக்குகிறது…' : `அனைத்தையும் பதிவிறக்கு (${formatBytes(totalBytes)})`}
        </button>
        <button type="button" className="btn btn--ghost" onClick={() => void handleChoose()} disabled={busy}>
          தேர்ந்தெடுத்துப் பதிவிறக்க
        </button>
        <button type="button" className="btn btn--quiet" onClick={() => void handleNone()} disabled={busy}>
          இப்போது வேண்டாம்
        </button>
      </div>
    </aside>
  );
}
