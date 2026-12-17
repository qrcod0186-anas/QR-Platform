import React from 'react';
import { cn } from '../../utils/cn';

interface ToggleSwitchProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (nextValue: boolean) => void;
  disabled?: boolean;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  label,
  description,
  checked,
  onChange,
  disabled = false,
}) => {
  return (
    <div className="flex min-h-[56px] items-center justify-between gap-4 py-3">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-sm font-semibold text-[#F5F0E1]">{label}</p>
        {description && (
          <p className="text-xs leading-relaxed text-[#A69E88]">
            {description}
          </p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] disabled:opacity-50 cursor-pointer',
          checked ? 'bg-[#D4AF37]' : 'bg-white/15'
        )}
      >
        <span
          className={cn(
            'inline-block h-6 w-6 rounded-full bg-[#09090B] shadow-xs transition-transform duration-150',
            checked ? '-translate-x-5' : 'translate-x-0'
          )}
        />
      </button>
    </div>
  );
};
