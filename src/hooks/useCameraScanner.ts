import { useCallback, useEffect, useRef, useState } from 'react';
import { deviceService } from '../services/platform/deviceService';
import type { CameraAvailability, ScannerStatus } from '../types/service.types';
import { captureVideoFrameToCanvas, decodeCanvasQr } from '../utils/qrDecoder';

const SCAN_INTERVAL_MS = 150;
const NO_CODE_HINT_DELAY_MS = 3500;

interface UseCameraScannerOptions {
  onQrDetected?: (rawValue: string) => void;
  disabled?: boolean;
}

function mapAvailabilityToScannerStatus(availability: CameraAvailability): ScannerStatus {
  switch (availability) {
    case 'permission_denied':
      return 'permission_denied';
    case 'no_device':
      return 'no_device';
    case 'unsupported':
      return 'unsupported';
    default:
      return 'idle';
  }
}

async function requestRearCameraStream(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
  } catch (err) {
    const domErr = err as DOMException | undefined;
    if (domErr?.name === 'OverconstrainedError' || domErr?.name === 'ConstraintNotSatisfiedError') {
      return navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
    }
    throw err;
  }
}

export function useCameraScanner(options: UseCameraScannerOptions = {}) {
  const { onQrDetected, disabled = false } = options;

  const [availability, setAvailability] = useState<CameraAvailability>('checking');
  const [scannerStatus, setScannerStatus] = useState<ScannerStatus>('idle');
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const noCodeTimerRef = useRef<number | null>(null);
  const lastScanAtRef = useRef<number>(0);
  const scanLockedRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const onQrDetectedRef = useRef(onQrDetected);

  onQrDetectedRef.current = onQrDetected;

  const clearScannerTimers = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (noCodeTimerRef.current !== null) {
      window.clearTimeout(noCodeTimerRef.current);
      noCodeTimerRef.current = null;
    }
  }, []);

  const stopCamera = useCallback(
    (nextStatus: ScannerStatus = 'idle') => {
      clearScannerTimers();

      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }

      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.srcObject = null;
      }

      canvasCtxRef.current = null;
      canvasRef.current = null;

      if (mountedRef.current) {
        setIsStreaming(false);
        setScannerStatus((prev) => {
          if (
            nextStatus === 'idle' &&
            (prev === 'permission_denied' || prev === 'no_device' || prev === 'unsupported')
          ) {
            return prev;
          }
          return nextStatus;
        });
      }
    },
    [clearScannerTimers]
  );

  const startDecodeLoop = useCallback(() => {
    clearScannerTimers();
    scanLockedRef.current = false;
    lastScanAtRef.current = 0;

    if (!canvasRef.current) {
      const canvas = document.createElement('canvas');
      canvasRef.current = canvas;
      canvasCtxRef.current = canvas.getContext('2d', { willReadFrequently: true });
    }

    noCodeTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current && streamRef.current && !scanLockedRef.current) {
        setScannerStatus((prev) => (prev === 'scanning' ? 'no_code_yet' : prev));
      }
    }, NO_CODE_HINT_DELAY_MS);

    const tick = (timestamp: number) => {
      if (!mountedRef.current || !streamRef.current || scanLockedRef.current) {
        return;
      }

      if (timestamp - lastScanAtRef.current >= SCAN_INTERVAL_MS) {
        lastScanAtRef.current = timestamp;
        const video = videoRef.current;
        const canvas = canvasRef.current;
        const ctx = canvasCtxRef.current;

        if (video && canvas && ctx) {
          const frame = captureVideoFrameToCanvas(video, canvas, ctx);
          if (frame) {
            const decoded = decodeCanvasQr(ctx, frame.width, frame.height);
            if (decoded) {
              scanLockedRef.current = true;
              deviceService.triggerLightImpact();
              stopCamera('detected');
              onQrDetectedRef.current?.(decoded);
              return;
            }
          }
        }
      }

      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
  }, [clearScannerTimers, stopCamera]);

  const startCamera = useCallback(async () => {
    if (disabled) {
      return;
    }

    stopCamera('requesting_permission');
    setErrorMessage(null);
    setScannerStatus('requesting_permission');

    const support = await deviceService.checkCameraSupport();
    if (!mountedRef.current) return;

    setAvailability(support);
    if (support !== 'available') {
      setScannerStatus(mapAvailabilityToScannerStatus(support));
      if (support === 'permission_denied') {
        setErrorMessage(
          'تم رفض إذن الكاميرا. يرجى السماح للتطبيق باستخدام الكاميرا من إعدادات الجهاز.'
        );
      } else if (support === 'no_device') {
        setErrorMessage('لم يتم العثور على كاميرا متصلة بهذا الجهاز.');
      } else {
        setErrorMessage('الكاميرا غير مدعومة أو غير متاحة في هذه البيئة.');
      }
      return;
    }

    try {
      const stream = await requestRearCameraStream();
      if (!mountedRef.current) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      setAvailability('available');
      setIsStreaming(true);
      setScannerStatus('scanning');
      startDecodeLoop();
    } catch (err) {
      stopCamera('error');
      if (!mountedRef.current) return;

      const domError = err as DOMException | undefined;
      if (domError?.name === 'NotAllowedError' || domError?.name === 'PermissionDeniedError') {
        setAvailability('permission_denied');
        setScannerStatus('permission_denied');
        setErrorMessage(
          'تم رفض إذن الكاميرا. يرجى السماح بالوصول إلى الكاميرا من إعدادات الهاتف أو المتصفح.'
        );
      } else if (domError?.name === 'NotFoundError' || domError?.name === 'DevicesNotFoundError') {
        setAvailability('no_device');
        setScannerStatus('no_device');
        setErrorMessage('لم يتم العثور على كاميرا متصلة بهذا الجهاز.');
      } else if (domError?.name === 'NotReadableError' || domError?.name === 'AbortError') {
        setAvailability('available');
        setScannerStatus('error');
        setErrorMessage('تعذر تشغيل الكاميرا حاليًا لأنها قد تكون قيد الاستخدام من تطبيق آخر.');
      } else {
        setAvailability('unsupported');
        setScannerStatus('unsupported');
        setErrorMessage(
          'تعذر تشغيل الكاميرا في البيئة الحالية. يمكنك استخدام الإدخال اليدوي لرمز QR.'
        );
      }
    }
  }, [disabled, startDecodeLoop, stopCamera]);

  useEffect(() => {
    mountedRef.current = true;
    deviceService.checkCameraSupport().then((status) => {
      if (mountedRef.current) {
        setAvailability(status);
        setScannerStatus(mapAvailabilityToScannerStatus(status));
      }
    });
    return () => {
      mountedRef.current = false;
      stopCamera('idle');
    };
  }, [stopCamera]);

  return {
    videoRef,
    availability,
    scannerStatus,
    isStreaming,
    errorMessage,
    startCamera,
    stopCamera,
  };
}
