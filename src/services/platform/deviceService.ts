import type { CameraAvailability, DevicePlatformPort } from '../../types/service.types';

/**
 * Hardware & platform capability abstraction.
 * Uses standard Web APIs in Phase 0 and acts as the future bridge for Capacitor Android plugins.
 */
class WebCapacitorDeviceService implements DevicePlatformPort {
  readonly runtime = 'web' as const;

  async checkCameraSupport(): Promise<CameraAvailability> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return 'unsupported';
    }

    try {
      if (navigator.mediaDevices.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const hasVideoInput = devices.some((d) => d.kind === 'videoinput');
        if (!hasVideoInput) {
          return 'no_device';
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
      navigator.vibrate(12);
    }
  }
}

export const deviceService: DevicePlatformPort = new WebCapacitorDeviceService();
