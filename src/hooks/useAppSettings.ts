import { useCallback, useEffect, useState } from 'react';
import type { AppSettings, ThemePreference } from '../types/ui.types';

const SETTINGS_STORAGE_KEY = 'qrcod_phase0_settings';

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  pushNotificationsEnabled: true,
  scanAlertsEnabled: true,
  hideSensitivePreviewInList: false,
  cameraAutoFocusEnabled: true,
};

function readInitialSettings(): AppSettings {
  if (typeof window === 'undefined') {
    return DEFAULT_SETTINGS;
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_SETTINGS;
    }
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function applyThemeToDocument(theme: ThemePreference): void {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const shouldUseDark = theme === 'dark' || (theme === 'system' && prefersDark);
  root.classList.toggle('dark', shouldUseDark);
}

export function useAppSettings() {
  const [settings, setSettings] = useState<AppSettings>(readInitialSettings);

  useEffect(() => {
    applyThemeToDocument(settings.theme);
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, [settings]);

  const updateSetting = useCallback(
    <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
  }, []);

  return {
    settings,
    updateSetting,
    resetSettings,
  };
}
