import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDateTime } from '../../shared/format';
import {
  buildDaySeries,
  computePeriodTotals,
  computeStreaks,
  dayKeyInTimeZone,
  formatReadingTime,
  goalProgress,
} from '../../shared/readingStats';
import { LoadingState } from '../components/States';
import { useLibrary } from '../state/LibraryContext';
import { useReadingData } from '../state/ReadingDataContext';
import { useSettings } from '../state/SettingsContext';

function formatDayLabel(dayKey: string): string {
  const date = new Date(`${dayKey}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return dayKey;
  try {
    return new Intl.DateTimeFormat('ta-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(date);
  } catch {
    return dayKey;
  }
}

function formatInTimeZone(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('ta-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
    }).format(date);
  } catch {
    return formatDateTime(iso);
  }
}

/** Reading statistics computed only from measured active reading time on this device. */
export function StatsPage() {
  const { daily, sessions, loaded } = useReadingData();
  const { settings } = useSettings();
  const { catalogue, localBooks } = useLibrary();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const todayKey = dayKeyInTimeZone(now, settings.timeZone);
  const today = daily[todayKey];
  const todayMs = today?.activeMs ?? 0;
  const goalMinutes = settings.dailyGoalMinutes;
  const goalMs = goalMinutes * 60_000;
  const goalMetToday = Boolean(today?.goalMet) || todayMs >= goalMs;
  const progress = Math.round(goalProgress(todayMs, goalMinutes) * 100);
  const remainingMinutes = Math.max(0, Math.ceil((goalMs - todayMs) / 60_000));

  const streaks = useMemo(() => {
    const forStreaks: Record<string, { goalMet: boolean }> = {};
    for (const [key, value] of Object.entries(daily)) forStreaks[key] = { goalMet: value.goalMet };
    forStreaks[todayKey] = { goalMet: goalMetToday };
    return computeStreaks(forStreaks, todayKey);
  }, [daily, todayKey, goalMetToday]);

  const totals = useMemo(() => computePeriodTotals(daily, sessions, todayKey), [daily, sessions, todayKey]);
  const series = useMemo(() => buildDaySeries(daily, todayKey, 14), [daily, todayKey]);
  const maxSeriesMs = Math.max(goalMs, ...series.map((p) => p.activeMs), 1);

  const titleForBook = (bookId: string): string => {
    const manifest = catalogue?.books.find((b) => b.bookId === bookId);
    if (manifest) return manifest.title;
    const local = localBooks.find((l) => l.bookId === bookId);
    return local?.title ?? bookId;
  };

  const recentSessions = useMemo(
    () => sessions.filter((s) => s.activeMs > 0).slice(0, 15),
    [sessions],
  );

  if (!loaded) {
    return (
      <div className="container page">
        <LoadingState label="வாசிப்புத் தரவு ஏற்றப்படுகிறது…" />
      </div>
    );
  }

  return (
    <div className="container page stats-page">
      <header className="page-head">
        <h1 className="page-title">வாசிப்பு நிலை</h1>
        <p className="page-sub">
          நாள் எல்லை: {settings.timeZone} · தினசரி இலக்கு: {goalMinutes} நிமிடங்கள் ·{' '}
          <Link to="/settings" className="text-link">
            இலக்கை மாற்ற
          </Link>
        </p>
      </header>

      <section className="stats-today" aria-labelledby="stats-today-title">
        <div className="stats-today__head">
          <h2 id="stats-today-title" className="section-title">
            இன்று
          </h2>
          <p className="stats-today__value">{formatReadingTime(todayMs)}</p>
        </div>
        <div
          className="goal-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={goalMinutes}
          aria-valuenow={Math.min(goalMinutes, Math.floor(todayMs / 60_000))}
          aria-label="இன்றைய வாசிப்பு இலக்கு முன்னேற்றம்"
        >
          <div className="goal-bar__fill" style={{ width: `${progress}%` }} />
        </div>
        <p className="goal-bar__text" role="status">
          {goalMetToday
            ? `✓ இன்றைய இலக்கு (${goalMinutes} நிமிடங்கள்) நிறைவடைந்தது.`
            : `இலக்கை அடைய இன்னும் ${remainingMinutes} நிமிடங்கள் வாசிக்க வேண்டும்.`}
          {todayMs === 0 ? ' இன்று இன்னும் வாசிப்பு நேரம் பதிவாகவில்லை.' : ''}
        </p>
      </section>

      <dl className="stats-grid">
        <div className="stat">
          <dt>தற்போதைய தொடர்</dt>
          <dd>{streaks.current} நாட்கள்</dd>
        </div>
        <div className="stat">
          <dt>நீளமான தொடர்</dt>
          <dd>{streaks.longest} நாட்கள்</dd>
        </div>
        <div className="stat">
          <dt>இலக்கு நிறைவடைந்த நாட்கள்</dt>
          <dd>{streaks.completedDays}</dd>
        </div>
        <div className="stat">
          <dt>மொத்த வாசிப்பு நேரம்</dt>
          <dd>{formatReadingTime(totals.totalMs)}</dd>
        </div>
        <div className="stat">
          <dt>இந்த வாரம் (திங்கள் முதல்)</dt>
          <dd>{formatReadingTime(totals.weekMs)}</dd>
        </div>
        <div className="stat">
          <dt>இந்த மாதம்</dt>
          <dd>{formatReadingTime(totals.monthMs)}</dd>
        </div>
        <div className="stat">
          <dt>மொத்த அமர்வுகள்</dt>
          <dd>{totals.totalSessions}</dd>
        </div>
        <div className="stat">
          <dt>வாசித்த நூல்கள்</dt>
          <dd>{totals.booksRead}</dd>
        </div>
      </dl>

      <p className="stats-note">
        தொடர் (streak) என்பது தினசரி இலக்கத்தை நிறைவு செய்த தொடர்ச்சியான நாட்கள் மட்டுமே. இன்று இலக்கு இன்னும் முடியாவிட்டாலும்,
        நாள் முடியும் வரை நேற்றுவரை உள்ள தொடர் அப்படியே காட்டப்படும்.
      </p>

      <section className="stats-chart" aria-labelledby="stats-chart-title">
        <h2 id="stats-chart-title" className="section-title section-title--small">
          கடந்த 14 நாட்கள்
        </h2>
        <div className="chart" role="img" aria-label="கடந்த 14 நாட்களின் வாசிப்பு நேரம் (நிமிடங்களில்)">
          {series.map((point) => {
            const percent = Math.round((point.activeMs / maxSeriesMs) * 100);
            const label = formatDayLabel(point.dayKey);
            const description = `${label}: ${formatReadingTime(point.activeMs)}${point.goalMet ? ' · இலக்கு நிறைவு' : ''}`;
            return (
              <div key={point.dayKey} className="chart__col" title={description} aria-label={description}>
                <div className="chart__track">
                  <div
                    className={`chart__bar${point.goalMet ? ' chart__bar--met' : ''}${point.dayKey === todayKey ? ' chart__bar--today' : ''}`}
                    style={{ height: point.activeMs > 0 ? `${Math.max(4, percent)}%` : '0%' }}
                  />
                </div>
                <span className="chart__label">{label}</span>
              </div>
            );
          })}
        </div>
        <p className="chart__legend">
          <span className="chart__key chart__key--met" aria-hidden="true" /> இலக்கு நிறைவடைந்த நாள் · அதிகபட்ச அளவு: {formatReadingTime(maxSeriesMs)} (இலக்கு உட்பட)
        </p>
      </section>

      <section className="stats-sessions" aria-labelledby="stats-sessions-title">
        <h2 id="stats-sessions-title" className="section-title section-title--small">
          சமீபத்திய வாசிப்பு அமர்வுகள்
        </h2>
        {recentSessions.length === 0 ? (
          <p className="muted">
            இன்னும் வாசிப்பு அமர்வுகள் எதுவும் பதிவாகவில்லை. ஒரு நூலைத் திறந்து வாசிக்கத் தொடங்கினால், தாவல் தெரியும் நிலையிலும்
            சாளரம் கவனத்திலும் இருக்கும்போது மட்டும் நேரம் இங்கே பதிவாகும்.
          </p>
        ) : (
          <ul className="session-list" role="list">
            {recentSessions.map((session) => (
              <li key={session.id} className="session-row">
                <span className="session-row__book">{titleForBook(session.bookId)}</span>
                <span className="session-row__duration">{formatReadingTime(session.activeMs)}</span>
                <span className="session-row__time">{formatInTimeZone(session.startedAt, settings.timeZone)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="stats-privacy">
        இந்தப் புள்ளிவிவரங்கள் அனைத்தும் உங்கள் சாதனத்தில் (IndexedDB) மட்டுமே சேமிக்கப்படுகின்றன; எங்கும் அனுப்பப்படுவதில்லை.
        தெரியாத/பின்னணித் தாவல்களில் நேரம் கணக்கிடப்படாது; ஒரே நேரத்தில் ஒரு தாவல் மட்டுமே கணக்கிடும்.
      </p>
    </div>
  );
}
