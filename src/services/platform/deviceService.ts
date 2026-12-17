import type { CameraAvailability, DevicePlatformPort } from '../../types/service.types';

function detectCapacitorAndroidRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  };
  return Boolean(
    win.Capacitor?.isNativePlatform?.() && win.Capacitor?.getPlatform?.() === 'android'
  );
}

/**
 * Hardware & platform capability abstraction for Web and Capacitor Android WebView.
 */
class WebCapacitorDeviceService implements DevicePlatformPort {
  get runtime(): 'web' | 'capacitor_android' {
    return detectCapacitorAndroidRuntime() ? 'capacitor_android' : 'web';
  }

  async checkCameraSupport(): Promise<CameraAvailability> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return 'unsupported';
    }

    try {
      if (navigator.permissions?.query) {
        try {
          const permStatus = await navigator.permissions.query({
            name: 'camera' as PermissionName,
          });
          if (permStatus.state === 'denied') {
            return 'permission_denied';
          }
        } catch {
          // Permissions API 'camera' query is not supported in all WebViews; continue safely.
        }
      }

      if (navigator.mediaDevices.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (devices.length > 0) {
          const hasVideoInput = devices.some((d) => d.kind === 'videoinput');
          if (!hasVideoInput) {
            return 'no_device';
          }
        }
      }
      return 'available';
    } catch {
      return 'unsupported';
    }
  }

  canTriggerHaptics(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  triggerLightImpact(): void {
    if (this.canTriggerHaptics()) {
      navigator.vibrate(18);
    }
  }
}

export const deviceService: DevicePlatformPort = new WebCapacitorDeviceService();
