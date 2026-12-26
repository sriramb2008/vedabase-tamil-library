import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SETTINGS_LIMITS, TIMEZONE_OPTIONS } from '../../shared/constants';
import { useReadingData } from '../state/ReadingDataContext';
import { useSettings } from '../state/SettingsContext';
import { useToast } from '../state/ToastContext';

type PermissionState = 'unsupported' | 'insecure' | 'default' | 'granted' | 'denied';

function readNotificationState(): PermissionState {
  if (typeof window === 'undefined') return 'unsupported';
  if (!('Notification' in window)) return 'unsupported';
  if (window.isSecureContext === false) return 'insecure';
  try {
    const p = Notification.permission;
    if (p === 'granted' || p === 'denied') return p;
    return 'default';
  } catch {
    return 'unsupported';
  }
}

/**
 * Settings page: appearance (light cream / warm dark), reading typography, daily goal and
 * time zone, reminder (with an honest explanation of what a web app can and cannot do) and
 * offline download behaviour. All settings are stored on this device only.
 */
export function SettingsPage() {
  const { settings, loaded, updateSettings, resetSettings, saveState } = useSettings();
  const { reload: reloadReading } = useReadingData();
  const { showToast } = useToast();
  const [permission, setPermission] = useState<PermissionState>(() => readNotificationState());
  const [confirmReset, setConfirmReset] = useState(false);
  const [enablingReminder, setEnablingReminder] = useState(false);

  useEffect(() => {
    const refresh = (): void => setPermission(readNotificationState());
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  const handleReminderToggle = async (enable: boolean): Promise<void> => {
    if (!enable) {
      await updateSettings({ reminderEnabled: false });
      return;
    }
    setEnablingReminder(true);
    try {
      // Permission is requested only here, directly from the user's enabling action.
      let nextPermission = readNotificationState();
      if (nextPermission === 'default') {
        try {
          const result = await Notification.requestPermission();
          nextPermission = result === 'granted' ? 'granted' : result === 'denied' ? 'denied' : 'default';
        } catch {
          nextPermission = readNotificationState();
        }
        setPermission(nextPermission);
      }
      await updateSettings({ reminderEnabled: true });
      showToast('தினசரி நினைவூட்டல் இயக்கப்பட்டது (செயலி திறந்திருக்கும்போது மட்டும்).', { tone: 'success' });
    } finally {
      setEnablingReminder(false);
    }
  };

  const handleReset = async (): Promise<void> => {
    await resetSettings();
    setConfirmReset(false);
    await reloadReading();
    setPermission(readNotificationState());
    showToast('அமைப்புகள் இயல்புநிலைக்குத் திரும்பின. ஆஃப்லைன் நூல்களும் வாசிப்பு நேரமும் பாதிக்கப்படவில்லை.', {
      tone: 'info',
    });
  };

  if (!loaded) {
    return (
      <div className="container page settings-page">
        <div className="state-block" role="status" aria-live="polite" aria-busy="true">
          <p className="state-block__title">அமைப்புகள் ஏற்றப்படுகின்றன…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="container page settings-page">
      <header className="page-head">
        <h1 className="page-title">அமைப்புகள்</h1>
        <p className="page-sub">
          இந்த அமைப்புகள் அனைத்தும் உங்கள் சாதனத்திலேயே (IndexedDB) சேமிக்கப்படுகின்றன — எந்தச் சேவையகத்திற்கும் அனுப்பப்படுவதில்லை.
        </p>
        <p className="save-indicator" role="status" aria-live="polite">
          {saveState === 'saved' ? '✓ சேமிக்கப்பட்டது' : ''}
        </p>
      </header>

      {/* ------------------------------ Appearance ------------------------------ */}
      <section className="settings-section" aria-labelledby="set-appearance">
        <h2 id="set-appearance" className="section-title section-title--small">
          தோற்றம்
        </h2>
        <p className="section-lead">இயல்பாக வெதுவெதுப்பான கிரீம் நிற VedaBase தோற்றம்; விருப்பப்பட்டால் இருண்ட தோற்றம்.</p>

        <fieldset className="field-group">
          <legend className="field-label">தோற்றம் (Theme)</legend>
          <div className="segmented" role="radiogroup" aria-label="தோற்றம்">
            <button
              type="button"
              role="radio"
              aria-checked={settings.theme === 'light'}
              className={`segmented__option${settings.theme === 'light' ? ' is-active' : ''}`}
              onClick={() => void updateSettings({ theme: 'light' })}
            >
              <span className="swatch swatch--light" aria-hidden="true" />
              கிரீம் (இயல்பு)
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={settings.theme === 'dark'}
              className={`segmented__option${settings.theme === 'dark' ? ' is-active' : ''}`}
              onClick={() => void updateSettings({ theme: 'dark' })}
            >
              <span className="swatch swatch--dark" aria-hidden="true" />
              இருண்ட தோற்றம்
            </button>
          </div>
          <p className="field-hint">
            சாதனத்தின் இயக்க முறைமை இருண்ட தோற்றத்தில் இருந்தாலும், நீங்கள் தேர்ந்தெடுக்கும் வரை கிரீம் தோற்றமே இயல்பு.
          </p>
        </fieldset>

        <fieldset className="field-group">
          <legend className="field-label">எழுத்துரு</legend>
          <div className="segmented" role="radiogroup" aria-label="எழுத்துரு">
            <button
              type="button"
              role="radio"
              aria-checked={settings.fontFamily === 'serif'}
              className={`segmented__option${settings.fontFamily === 'serif' ? ' is-active' : ''}`}
              onClick={() => void updateSettings({ fontFamily: 'serif' })}
            >
              <span className="segmented__sample segmented__sample--serif">அ ஆ இ</span>
              செரிஃப் (Noto Serif Tamil)
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={settings.fontFamily === 'sans'}
              className={`segmented__option${settings.fontFamily === 'sans' ? ' is-active' : ''}`}
              onClick={() => void updateSettings({ fontFamily: 'sans' })}
            >
              <span className="segmented__sample segmented__sample--sans">அ ஆ இ</span>
              சான்ஸ்-செரிஃப் (Noto Sans Tamil)
            </button>
          </div>
        </fieldset>
      </section>

      {/* ------------------------------ Reading ------------------------------ */}
      <section className="settings-section" aria-labelledby="set-reading">
        <h2 id="set-reading" className="section-title section-title--small">
          வாசிப்பு
        </h2>

        <div className="field-group">
          <label className="field-label" htmlFor="set-font-size">
            எழுத்துரு அளவு: <strong>{settings.fontSize}px</strong>
          </label>
          <div className="range-row">
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={() => void updateSettings({ fontSize: settings.fontSize - SETTINGS_LIMITS.fontSize.step })}
              disabled={settings.fontSize <= SETTINGS_LIMITS.fontSize.min}
              aria-label="எழுத்துரு அளவைக் குறை"
            >
              அ−
            </button>
            <input
              id="set-font-size"
              type="range"
              min={SETTINGS_LIMITS.fontSize.min}
              max={SETTINGS_LIMITS.fontSize.max}
              step={SETTINGS_LIMITS.fontSize.step}
              value={settings.fontSize}
              onChange={(event) => void updateSettings({ fontSize: Number(event.target.value) })}
            />
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={() => void updateSettings({ fontSize: settings.fontSize + SETTINGS_LIMITS.fontSize.step })}
              disabled={settings.fontSize >= SETTINGS_LIMITS.fontSize.max}
              aria-label="எழுத்துரு அளவைக் கூட்டு"
            >
              அ+
            </button>
          </div>
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="set-line-height">
            வரி இடைவெளி: <strong>{settings.lineHeight.toFixed(2)}</strong>
          </label>
          <div className="range-row">
            <input
              id="set-line-height"
              type="range"
              min={SETTINGS_LIMITS.lineHeight.min}
              max={SETTINGS_LIMITS.lineHeight.max}
              step={SETTINGS_LIMITS.lineHeight.step}
              value={settings.lineHeight}
              onChange={(event) => void updateSettings({ lineHeight: Number(event.target.value) })}
            />
          </div>
        </div>

        <div className="reading-sample" aria-label="வாசிப்பு மாதிரி">
          <p className="reading-sample__label">மாதிரி</p>
          <p className="reading-sample__text">
            பரித்ராணாய சாதூநாம் விநாசாய ச துஷ்க்ருதாம் । தர்மஸம்ஸ்தாபனார்த்தாய ஸம்பவாமி யுகே யுகே ॥
          </p>
          <p className="reading-sample__note">எழுத்துரு அளவும் வரி இடைவெளியும் வாசிப்பாளர் பக்கத்திலும் இங்கேயும் உடனே பிரதிபலிக்கும்.</p>
        </div>
      </section>

      {/* --------------------------- Goal and time zone --------------------------- */}
      <section className="settings-section" aria-labelledby="set-goal">
        <h2 id="set-goal" className="section-title section-title--small">
          தினசரி இலக்கு மற்றும் நாள் எல்லை
        </h2>

        <div className="field-group">
          <label className="field-label" htmlFor="set-goal-minutes">
            தினசரி வாசிப்பு இலக்கு: <strong>{settings.dailyGoalMinutes} நிமிடங்கள்</strong>
          </label>
          <div className="range-row">
            <input
              id="set-goal-minutes"
              type="range"
              min={SETTINGS_LIMITS.dailyGoalMinutes.min}
              max={SETTINGS_LIMITS.dailyGoalMinutes.max}
              step={SETTINGS_LIMITS.dailyGoalMinutes.step}
              value={settings.dailyGoalMinutes}
              onChange={(event) => void updateSettings({ dailyGoalMinutes: Number(event.target.value) })}
            />
          </div>
          <p className="field-hint">
            ஏற்கனவே இலக்கை நிறைவு செய்த நாட்கள் பின்னர் இலக்கை மாற்றினாலும் நிறைவடைந்த நாட்களாகவே இருக்கும்.
          </p>
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="set-timezone">
            நாள் எல்லைக்கான நேர மண்டலம்
          </label>
          <select
            id="set-timezone"
            className="select"
            value={settings.timeZone}
            onChange={(event) => void updateSettings({ timeZone: event.target.value })}
          >
            {TIMEZONE_OPTIONS.map((tz) => (
              <option key={tz} value={tz}>
                {tz === 'Asia/Kolkata' ? 'Asia/Kolkata (இந்திய நேரம் — இயல்பு)' : tz}
              </option>
            ))}
          </select>
          <p className="field-hint">
            எந்த நேர மண்டலத்தில் நாள் மாறுகிறதோ அதன் அடிப்படையில் தினசரி வாசிப்பு நேரமும் தொடரும் (streak) கணக்கிடப்படும்.
          </p>
        </div>
      </section>

      {/* ------------------------------ Reminder ------------------------------ */}
      <section className="settings-section" aria-labelledby="set-reminder">
        <h2 id="set-reminder" className="section-title section-title--small">
          தினசரி வாசிப்பு நினைவூட்டல்
        </h2>

        <div className="toggle-row">
          <label className="toggle" htmlFor="set-reminder-enabled">
            <input
              id="set-reminder-enabled"
              type="checkbox"
              role="switch"
              checked={settings.reminderEnabled}
              disabled={enablingReminder}
              onChange={(event) => void handleReminderToggle(event.target.checked)}
            />
            <span className="toggle__track" aria-hidden="true" />
            <span className="toggle__label">{settings.reminderEnabled ? 'இயக்கத்தில் உள்ளது' : 'அணைக்கப்பட்டுள்ளது'}</span>
          </label>
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="set-reminder-time">
            நினைவூட்டல் நேரம் (தேர்ந்தெடுத்த நேர மண்டலத்தின்படி 24‑மணி)
          </label>
          <input
            id="set-reminder-time"
            type="time"
            className="input input--time"
            value={settings.reminderTime}
            onChange={(event) => {
              if (event.target.value) void updateSettings({ reminderTime: event.target.value });
            }}
            disabled={!settings.reminderEnabled}
          />
          <p className="field-hint">
            இயல்பு: மாலை 5:30 (17:30), Asia/Kolkata. இன்றைய இலக்கை ஏற்கனவே நிறைவு செய்திருந்தால் அன்று நினைவூட்டல் காட்டப்படாது.
          </p>
        </div>

        <div className="notice notice--info" role="note">
          <p>
            <strong>நேர்மையான விளக்கம்:</strong> இது ஒரு வலைச் செயலி (PWA) — தனியான புஷ் சேவையகம் இல்லை. எனவே நினைவூட்டல்
            <strong> இந்தச் செயலி திறந்திருக்கும்போது மட்டுமே</strong> (தாவல் திறந்திருக்கும்போது அல்லது பின்னணியில் இயங்கும்போது)
            காட்டப்படும். செயலி முழுவதுமாக மூடப்பட்டிருந்தால் நினைவூட்டல் வராது; அதற்கு புஷ் சேவையகமும் HTTPS வழங்கலும் தேவை
            (இன்னும் அமைக்கப்படவில்லை).
          </p>
          <p className="notice__sub">
            அனுமதி நிலை:{' '}
            {permission === 'granted'
              ? '✓ கணினி அறிவிப்புகள் அனுமதிக்கப்பட்டுள்ளன — செயலி திறந்திருக்கும்போது கணினி அறிவிப்பும், செயலிக்குள் செய்தியும் காட்டப்படும்.'
              : permission === 'denied'
                ? '✗ கணினி அறிவிப்புகள் மறுக்கப்பட்டுள்ளன — செயலிக்குள் செய்தி (toast) மட்டும் காட்டப்படும். உலாவி அமைப்புகளில் மாற்றலாம்.'
                : permission === 'insecure'
                  ? '⚠ இணையம் இல்லாத/பாதுகாப்பற்ற (HTTP) இணைப்பில் கணினி அறிவிப்புகள் கிடைக்காது — செயலிக்குள் செய்தி மட்டும் காட்டப்படும் (localhost அல்லது HTTPS தேவை).'
                  : permission === 'unsupported'
                    ? 'இந்த உலாவியில் கணினி அறிவிப்புகள் ஆதரிக்கப்படவில்லை — செயலிக்குள் செய்தி மட்டும் காட்டப்படும்.'
                    : 'இன்னும் கேட்கப்படவில்லை — நினைவூட்டலை இயக்கும்போது மட்டுமே அனுமதி கேட்கப்படும்.'}
          </p>
          <p className="notice__sub">
            அனுமதி வழங்கப்பட்டிருந்தாலும், இயங்குதளம் செயலியை முழுமையாக நிறுத்தியிருந்தால் (அல்லது iOS தாவல்களை உறக்கநிலைக்கு உள்ளாக்கினால்)
            கணினி அறிவிப்பு தாமதமாகவோ வராமலோ போகலாம்; இது இயங்குதளத்தின் கட்டுப்பாட்டில் உள்ளது.
          </p>
        </div>
      </section>

      {/* ------------------------------ Offline ------------------------------ */}
      <section className="settings-section" aria-labelledby="set-offline">
        <h2 id="set-offline" className="section-title section-title--small">
          ஆஃப்லைன் நூல்கள்
        </h2>

        <div className="field-group">
          <label className="field-label" htmlFor="set-first-run">
            புதிய சாதனத்தில் முதல் முறை (நூல்கள் எதுவும் சேமிக்கப்படாதபோது)
          </label>
          <select
            id="set-first-run"
            className="select"
            value={settings.firstRunPolicy}
            onChange={(event) =>
              void updateSettings({ firstRunPolicy: event.target.value as 'ask' | 'all' | 'none', firstRunPromptDone: false })
            }
          >
            <option value="ask">ஒவ்வொரு முறையும் கேட்கவும்</option>
            <option value="all">வெளியிடப்பட்ட அனைத்து நூல்களையும் தானாகப் பதிவிறக்கவும்</option>
            <option value="none">தானாக எதுவும் பதிவிறக்க வேண்டாம் (நானே தேர்ந்தெடுப்பேன்)</option>
          </select>
          <p className="field-hint">
            “ஒவ்வொரு முறையும் கேட்கவும்” தேர்ந்தெடுத்தால், நீங்கள் பதிலளிக்கும் வரை முதல் பக்கத்திலும் பதிவிறக்கங்கள் பக்கத்திலும் முன்னிலைப்படுத்தப்பட்ட கேள்வி
            காட்டப்படும். “அனைத்தும்” தேர்ந்தெடுத்தால் மட்டுமே முதல் முறை தானியங்குப் பதிவிறக்கம் தொடங்கும்.
          </p>
        </div>

        <div className="toggle-row">
          <label className="toggle" htmlFor="set-auto-update">
            <input
              id="set-auto-update"
              type="checkbox"
              role="switch"
              checked={settings.autoUpdate}
              onChange={(event) => void updateSettings({ autoUpdate: event.target.checked })}
            />
            <span className="toggle__track" aria-hidden="true" />
            <span className="toggle__label">
              ஏற்கனவே பதிவிறக்கிய நூல்களுக்கு வெளியிடப்பட்ட புதிய பதிப்புகளைத் தானாகப் பதிவிறக்கு
            </span>
          </label>
          <p className="field-hint">
            இது ஏற்கனவே உங்கள் சாதனத்தில் உள்ள நூல்களை மட்டுமே புதுப்பிக்கும்; புதிய நூல்களைத் தானாகப் பதிவிறக்காது. மாற்றப்பட்ட நூல்கள் மட்டும்
            (பதிப்பு அல்லது checksum மாறியவை) மீண்டும் பதிவிறக்கப்படும்; வாசிப்பு முன்னேற்றம் அப்படியே இருக்கும்.
          </p>
        </div>

        <div className="toggle-row">
          <label className="toggle" htmlFor="set-wifi-only">
            <input
              id="set-wifi-only"
              type="checkbox"
              role="switch"
              checked={settings.wifiOnlyAuto}
              onChange={(event) => void updateSettings({ wifiOnlyAuto: event.target.checked })}
            />
            <span className="toggle__track" aria-hidden="true" />
            <span className="toggle__label">தானியங்குப் பதிவிறக்கங்களை Wi‑Fi / மொபைல் டேட்டா இல்லாத இணைப்பில் மட்டும் செய்</span>
          </label>
          <p className="field-hint">
            உலாவி “மொபைல் டேட்டா” அல்லது “Data Saver” எனத் தெரிவித்தால் தானியங்குப் பதிவிறக்கம் தவிர்க்கப்படும். கைமுறைப் பதிவிறக்கம் எப்போதும்
            உங்கள் கட்டுப்பாட்டில்.
          </p>
        </div>

        <p className="field-hint">
          <Link to="/downloads" className="text-link">
            பதிவிறக்கங்கள் பக்கம்
          </Link>{' '}
          ·{' '}
          <Link to="/stats" className="text-link">
            வாசிப்பு நிலை
          </Link>
        </p>
      </section>

      {/* ------------------------------ Reset ------------------------------ */}
      <section className="settings-section settings-section--danger" aria-labelledby="set-reset">
        <h2 id="set-reset" className="section-title section-title--small">
          அமைப்புகளை மீட்டமை
        </h2>
        <p className="section-lead">
          அனைத்து அமைப்புகளையும் இயல்புநிலைக்குத் திரும்பச் செய்யும். பதிவிறக்கிய நூல்கள், வாசிப்பு நேரம், தொடர்கள் மற்றும் நூல் வரிசைகள்
          நீக்கப்படாது.
        </p>
        {!confirmReset ? (
          <button type="button" className="btn btn--ghost" onClick={() => setConfirmReset(true)}>
            இயல்புநிலைக்குத் திரும்பு
          </button>
        ) : (
          <div className="confirm-inline" role="group" aria-label="மீட்டமைப்பை உறுதிப்படுத்து">
            <span>நிச்சயமாக அனைத்து அமைப்புகளையும் மீட்டமைக்கவா?</span>
            <button type="button" className="btn btn--danger" onClick={() => void handleReset()}>
              ஆம், மீட்டமை
            </button>
            <button type="button" className="btn btn--quiet" onClick={() => setConfirmReset(false)}>
              ரத்து
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
