export type AsyncViewState = 'ready' | 'loading' | 'empty' | 'error';

export type ThemePreference = 'light' | 'dark' | 'system';

export interface AppSettings {
  theme: ThemePreference;
  pushNotificationsEnabled: boolean;
  scanAlertsEnabled: boolean;
  hideSensitivePreviewInList: boolean;
  cameraAutoFocusEnabled: boolean;
}
