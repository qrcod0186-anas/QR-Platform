/**
 * Capacitor preparation configuration for future Android packaging phase.
 * Native plugins (@capacitor/core, @capacitor/camera, @capacitor/push-notifications)
 * will be bound during the Capacitor integration phase.
 */
export const CAPACITOR_PREP_CONFIG = {
  appId: 'com.manas.qreza',
  appName: 'QREZA',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    minWebViewVersion: 90,
  },
  plannedCapabilities: [
    'camera_qr_scanner',
    'push_notifications',
    'haptic_feedback',
    'deep_link_activation',
  ] as const,
} as const;
