import React, { useState } from 'react';
import { Camera, CameraOff, QrCode, ShieldAlert } from 'lucide-react';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { TextInput } from '../../components/ui/TextInput';
import { useCameraScanner } from '../../hooks/useCameraScanner';
import { databaseService } from '../../services/database/databaseService';
import { isValidQrIdentityInput } from '../../utils/validators';

export const AddCardPage: React.FC = () => {
  const {
    videoRef,
    availability,
    isStreaming,
    errorMessage,
    startCamera,
    stopCamera,
  } = useCameraScanner();

  const [manualCode, setManualCode] = useState('');
  const [manualError, setManualError] = useState<string | undefined>();
  const [manualFeedback, setManualFeedback] = useState<string | null>(null);
  const [isCheckingCode, setIsCheckingCode] = useState(false);

  const isCameraUnavailable =
    availability === 'unsupported' ||
    availability === 'no_device' ||
    availability === 'permission_denied';

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualFeedback(null);

    if (!isValidQrIdentityInput(manualCode)) {
      setManualError('يرجى إدخال رمز هوية QR صحيح (6 أحرف أو أرقام على الأقل، مثل QRC-VEH-8492).');
      return;
    }

    setManualError(undefined);
    setIsCheckingCode(true);
    const result = await databaseService.activateCardByQrIdentity(manualCode.trim());
    setIsCheckingCode(false);
    setManualFeedback(result.message);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Camera QR Scanner Panel */}
      <SurfaceCard padding="md" className="space-y-4 lg:col-span-7">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="space-y-0.5">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              مسح رمز QR المطبوع على الكارت
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              وجّه كاميرا الهاتف نحو الكود الموجود على الكارت لربطه وتفعيله على حسابك.
            </p>
          </div>
          <QrCode className="h-5 w-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
        </div>

        {/* Camera Viewport / Unavailable Fallback State */}
        <div className="relative flex aspect-[4/3] w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-950">
          <video
            ref={videoRef}
            playsInline
            muted
            className={isStreaming ? 'h-full w-full object-cover' : 'hidden'}
          />

          {isStreaming ? (
            <>
              {/* Clean Scanner Reticle Overlay */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
              >
                <div className="h-44 w-44 rounded-2xl border-2 border-white/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />
              </div>
              <div className="absolute right-4 bottom-4 left-4 flex justify-center">
                <Button variant="secondary" onClick={stopCamera}>
                  إيقاف الكاميرا
                </Button>
              </div>
            </>
          ) : isCameraUnavailable ? (
            <div className="flex max-w-sm flex-col items-center px-6 py-8 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400">
                {availability === 'permission_denied' ? (
                  <ShieldAlert className="h-6 w-6" aria-hidden="true" />
                ) : (
                  <CameraOff className="h-6 w-6" aria-hidden="true" />
                )}
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {availability === 'permission_denied'
                  ? 'إذن الكاميرا غير مفعّل'
                  : availability === 'no_device'
                    ? 'لا توجد كاميرا متصلة'
                    : 'الكاميرا غير متاحة في هذه البيئة'}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {errorMessage ??
                  'قد تكون الكاميرا محجوبة داخل نافذة المعاينة أو غير مدعومة في هذا المتصفح. عند تغليف التطبيق لنظام Android عبر Capacitor سيتوفر المسح المباشر بكاميرا الهاتف.'}
              </p>
              <div className="mt-4">
                <Button
                  variant="outline"
                  onClick={startCamera}
                  leadingIcon={<Camera className="h-4 w-4" aria-hidden="true" />}
                >
                  إعادة فحص الكاميرا
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex max-w-sm flex-col items-center px-6 py-8 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400">
                <Camera className="h-6 w-6" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                الكاميرا جاهزة للتشغيل
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                اضغط على زر تشغيل الكاميرا لفتح عدسة المسح وطلب صلاحية الوصول إلى الكاميرا.
              </p>
              <div className="mt-4">
                <Button
                  onClick={startCamera}
                  isLoading={availability === 'checking'}
                  leadingIcon={<Camera className="h-4 w-4" aria-hidden="true" />}
                >
                  تشغيل الكاميرا للمسح
                </Button>
              </div>
            </div>
          )}
        </div>

        <AlertBanner
          variant="info"
          message="التعرف التلقائي على رمز QR وتفعيل الكارت عبر الخادم سيعملان عند ربط طبقة قاعدة البيانات وإضافات Capacitor الأصلية."
        />
      </SurfaceCard>

      {/* Manual Activation Code Fallback */}
      <SurfaceCard padding="md" className="flex flex-col justify-between space-y-5 lg:col-span-5">
        <div className="space-y-4">
          <div className="space-y-1 border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              إدخال رمز الكارت يدويًا
            </h2>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              في حال تعذر استخدام الكاميرا، يمكنك إدخال رمز هوية الكارت المطبوع أسفل رمز QR.
            </p>
          </div>

          {manualFeedback && (
            <AlertBanner
              variant="info"
              title="حالة التفعيل"
              message={manualFeedback}
            />
          )}

          <form onSubmit={handleManualSubmit} className="space-y-4" noValidate>
            <TextInput
              id="manual-qr-code"
              label="رمز هوية الكارت"
              dir="ltr"
              placeholder="QRC-VEH-8492"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              error={manualError}
              hint="يُسمح بالأحرف الإنجليزية والأرقام والشرطة (-)."
            />

            <Button type="submit" fullWidth isLoading={isCheckingCode}>
              التحقق من الكارت
            </Button>
          </form>
        </div>

        <div className="border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
          تذكير: شراء الكارت لا يفعّله تلقائيًا، ويمكن إهداء أي كارت غير مفعّل لشخص آخر ليقوم بتفعيله
          على حسابه الخاص.
        </div>
      </SurfaceCard>
    </div>
  );
};
