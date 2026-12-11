import { useCallback, useEffect, useRef, useState } from 'react';
import { deviceService } from '../services/platform/deviceService';
import type { CameraAvailability } from '../types/service.types';

export function useCameraScanner() {
  const [availability, setAvailability] = useState<CameraAvailability>('checking');
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsStreaming(false);
  }, []);

  const startCamera = useCallback(async () => {
    setErrorMessage(null);
    const support = await deviceService.checkCameraSupport();
    setAvailability(support);

    if (support !== 'available') {
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setIsStreaming(true);
    } catch (err) {
      const domError = err as DOMException | undefined;
      if (domError?.name === 'NotAllowedError' || domError?.name === 'PermissionDeniedError') {
        setAvailability('permission_denied');
        setErrorMessage('تم رفض إذن الكاميرا. يرجى السماح بالوصول إلى الكاميرا من إعدادات المتصفح أو الهاتف.');
      } else if (domError?.name === 'NotFoundError' || domError?.name === 'DevicesNotFoundError') {
        setAvailability('no_device');
        setErrorMessage('لم يتم العثور على كاميرا متصلة بهذا الجهاز.');
      } else {
        setAvailability('unsupported');
        setErrorMessage('تعذر تشغيل الكاميرا في البيئة الحالية. يمكنك استخدام الإدخال اليدوي لرمز الكارت.');
      }
      setIsStreaming(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    deviceService.checkCameraSupport().then((status) => {
      if (mounted) {
        setAvailability(status);
      }
    });
    return () => {
      mounted = false;
      stopCamera();
    };
  }, [stopCamera]);

  return {
    videoRef,
    availability,
    isStreaming,
    errorMessage,
    startCamera,
    stopCamera,
  };
}
