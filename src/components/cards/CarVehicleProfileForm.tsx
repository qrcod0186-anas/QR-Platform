import React, { useRef, useState } from 'react';
import { CarFront, ShieldCheck } from 'lucide-react';
import type { CarVehicleProfileInput, VehicleProfile } from '../../types/card.types';
import { Button } from '../ui/Button';
import { TextInput } from '../ui/TextInput';
import { ToggleSwitch } from '../ui/ToggleSwitch';

interface CarVehicleProfileFormProps {
  mode: 'activate' | 'edit';
  initialProfile?: VehicleProfile | null;
  isSubmitting: boolean;
  submitLabel?: string;
  cancelLabel?: string;
  onSubmit: (input: CarVehicleProfileInput) => Promise<void> | void;
  onCancel?: () => void;
}

export const CarVehicleProfileForm: React.FC<CarVehicleProfileFormProps> = ({
  mode,
  initialProfile,
  isSubmitting,
  submitLabel,
  cancelLabel,
  onSubmit,
  onCancel,
}) => {
  const [vehicleLabel, setVehicleLabel] = useState(initialProfile?.vehicleLabel ?? '');
  const [vehicleColor, setVehicleColor] = useState(initialProfile?.vehicleColor ?? '');
  const [plateHint, setPlateHint] = useState(initialProfile?.plateHint ?? '');
  const [showOwnerName, setShowOwnerName] = useState(initialProfile?.showOwnerName ?? true);
  const [showVehicleLabel, setShowVehicleLabel] = useState(
    initialProfile?.showVehicleLabel ?? true
  );
  const [showVehicleColor, setShowVehicleColor] = useState(
    initialProfile?.showVehicleColor ?? true
  );
  const [showPlateHint, setShowPlateHint] = useState(initialProfile?.showPlateHint ?? true);
  const [showPhone, setShowPhone] = useState(initialProfile?.showPhone ?? true);

  const [errors, setErrors] = useState<{
    vehicleLabel?: string;
    vehicleColor?: string;
    plateHint?: string;
  }>({});
  const lockRef = useRef(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || lockRef.current) {
      return;
    }

    const nextErrors: typeof errors = {};
    const cleanLabel = vehicleLabel.trim();
    const cleanColor = vehicleColor.trim();
    const cleanPlate = plateHint.trim();

    if (cleanLabel.length < 2) {
      nextErrors.vehicleLabel = 'أدخل اسم أو وصف المركبة (حرفان على الأقل).';
    } else if (cleanLabel.length > 80) {
      nextErrors.vehicleLabel = 'اسم أو وصف المركبة يجب ألا يتجاوز 80 حرفًا.';
    }

    if (cleanColor.length > 40) {
      nextErrors.vehicleColor = 'لون المركبة يجب ألا يتجاوز 40 حرفًا.';
    }

    if (cleanPlate.length > 24) {
      nextErrors.plateHint = 'تلميح اللوحة يجب ألا يتجاوز 24 حرفًا.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    lockRef.current = true;
    try {
      await onSubmit({
        vehicleLabel: cleanLabel,
        vehicleColor: cleanColor,
        plateHint: cleanPlate,
        showOwnerName,
        showVehicleLabel,
        showVehicleColor,
        showPlateHint,
        showPhone,
      });
    } finally {
      lockRef.current = false;
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-xs font-bold text-[#E5C76B]">
          <CarFront className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
          <span>بيانات المركبة الأساسية</span>
        </div>

        <TextInput
          id="car-vehicle-label"
          label="اسم / وصف المركبة *"
          placeholder="مثال: تويوتا كامري 2024"
          value={vehicleLabel}
          onChange={(e) => {
            setVehicleLabel(e.target.value);
            if (errors.vehicleLabel) setErrors((prev) => ({ ...prev, vehicleLabel: undefined }));
          }}
          error={errors.vehicleLabel}
          disabled={isSubmitting}
          maxLength={80}
          hint="يُستخدم لتمييز المركبة داخل كروتك وفي صفحة الزائر عند تفعيله."
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            id="car-vehicle-color"
            label="لون المركبة (اختياري)"
            placeholder="مثال: أبيض لؤلؤي"
            value={vehicleColor}
            onChange={(e) => {
              setVehicleColor(e.target.value);
              if (errors.vehicleColor) setErrors((prev) => ({ ...prev, vehicleColor: undefined }));
            }}
            error={errors.vehicleColor}
            disabled={isSubmitting}
            maxLength={40}
          />

          <TextInput
            id="car-plate-hint"
            label="تلميح رقم اللوحة (اختياري)"
            dir="ltr"
            placeholder="مثال: أ ب ج · **42"
            value={plateHint}
            onChange={(e) => {
              setPlateHint(e.target.value);
              if (errors.plateHint) setErrors((prev) => ({ ...prev, plateHint: undefined }));
            }}
            error={errors.plateHint}
            disabled={isSubmitting}
            maxLength={24}
          />
        </div>
      </div>

      <div className="space-y-2 border-t border-[#D4AF37]/15 pt-4">
        <div className="flex items-center gap-2 text-xs font-bold text-[#E5C76B]">
          <ShieldCheck className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
          <span>إعدادات الظهور للزائر عند المسح</span>
        </div>

        <div className="divide-y divide-[#D4AF37]/15">
          <ToggleSwitch
            label="إظهار اسم المالك"
            description="عرض اسمك في صفحة الكارت العامة."
            checked={showOwnerName}
            onChange={setShowOwnerName}
            disabled={isSubmitting}
          />
          <ToggleSwitch
            label="إظهار وصف المركبة"
            description="عرض اسم أو نوع المركبة للزائر."
            checked={showVehicleLabel}
            onChange={setShowVehicleLabel}
            disabled={isSubmitting}
          />
          <ToggleSwitch
            label="إظهار لون المركبة"
            description="عرض لون المركبة لتسهيل التعرف عليها."
            checked={showVehicleColor}
            onChange={setShowVehicleColor}
            disabled={isSubmitting}
          />
          <ToggleSwitch
            label="إظهار تلميح اللوحة"
            description="عرض التلميح الجزئي للوحة لتأكيد المركبة الصحيحة."
            checked={showPlateHint}
            onChange={setShowPlateHint}
            disabled={isSubmitting}
          />
          <ToggleSwitch
            label="إتاحة خيار التواصل الهاتفي"
            description="السماح للزائر بطلب التواصل معك وفق سياسات الحماية."
            checked={showPhone}
            onChange={setShowPhone}
            disabled={isSubmitting}
          />
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2.5 border-t border-[#D4AF37]/15 pt-4 sm:flex-row sm:justify-end">
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            {cancelLabel ?? (mode === 'activate' ? 'إلغاء وتغيير الكارت' : 'إلغاء')}
          </Button>
        )}
        <Button type="submit" isLoading={isSubmitting}>
          {submitLabel ?? (mode === 'activate' ? 'حفظ البيانات وتفعيل الكارت' : 'حفظ التعديلات')}
        </Button>
      </div>
    </form>
  );
};
