import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { DEFAULT_SETTINGS } from '../../shared/constants';
import type { AppSettings } from '../../shared/types';
import { applyTheme, loadSettings, mergeSettings, persistSettings } from '../lib/settings';

interface SettingsContextValue {
  settings: AppSettings;
  /** True once IndexedDB settings have been loaded (defaults are used meanwhile). */
  loaded: boolean;
  /** The latest settings synchronously (useful inside async callbacks/intervals). */
  settingsRef: { current: AppSettings };
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  resetSettings: () => Promise<AppSettings>;
  saveState: 'idle' | 'saved';
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

function applyDocumentSettings(settings: AppSettings): void {
  if (typeof document === 'undefined') return;
  applyTheme(settings.theme);
  const root = document.documentElement;
  root.setAttribute('data-font', settings.fontFamily);
  root.style.setProperty('--reader-font-size', `${settings.fontSize}px`);
  root.style.setProperty('--reader-line-height', String(settings.lineHeight));
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>({ ...DEFAULT_SETTINGS });
  const [loaded, setLoaded] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saved'>('idle');
  const settingsRef = useRef<AppSettings>(settings);
  const writeChain = useRef<Promise<void>>(Promise.resolve());
  const savedTimer = useRef<number | null>(null);
  const saveSeq = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const loadedSettings = await loadSettings();
      if (cancelled) return;
      settingsRef.current = loadedSettings;
      setSettings(loadedSettings);
      applyDocumentSettings(loadedSettings);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    applyDocumentSettings(settings);
  }, [settings]);

  const commit = useCallback((next: AppSettings): Promise<AppSettings> => {
    settingsRef.current = next;
    setSettings(next);
    const seq = saveSeq.current + 1;
    saveSeq.current = seq;
    // Serialize writes so an older save can never overwrite a newer one.
    writeChain.current = writeChain.current
      .catch(() => undefined)
      .then(() => persistSettings(next))
      .catch(() => undefined);
    void writeChain.current.then(() => {
      if (saveSeq.current !== seq) return;
      setSaveState('saved');
      if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
      savedTimer.current = window.setTimeout(() => {
        setSaveState('idle');
        savedTimer.current = null;
      }, 1800);
    });
    return Promise.resolve(next);
  }, []);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const next = mergeSettings({ ...settingsRef.current, ...patch });
      return commit(next);
    },
    [commit],
  );

  const resetSettings = useCallback(() => commit({ ...DEFAULT_SETTINGS }), [commit]);

  useEffect(
    () => () => {
      if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
    },
    [],
  );

  const value = useMemo<SettingsContextValue>(
    () => ({ settings, loaded, settingsRef, updateSettings, resetSettings, saveState }),
    [settings, loaded, updateSettings, resetSettings, saveState],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}
