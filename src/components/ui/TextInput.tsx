import React from 'react';
import { cn } from '../../utils/cn';

interface TextInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
}

export const TextInput: React.FC<TextInputProps> = ({
  label,
  error,
  hint,
  id,
  className,
  ...rest
}) => {
  const inputId = id ?? label;

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="text-sm font-semibold text-[#E5C76B]"
      >
        {label}
      </label>
      <input
        id={inputId}
        className={cn(
          'min-h-[44px] w-full rounded-xl border bg-[#09090B] px-4 py-2.5 text-sm text-[#F5F0E1] placeholder:text-[#78715E] transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#D4AF37]',
          error
            ? 'border-rose-500/70'
            : 'border-[#D4AF37]/30 hover:border-[#D4AF37]/55 focus:border-[#D4AF37]',
          className
        )}
        aria-invalid={Boolean(error)}
        {...rest}
      />
      {error ? (
        <p className="text-xs font-medium text-rose-300">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#A69E88]">{hint}</p>
      ) : null}
    </div>
  );
};
