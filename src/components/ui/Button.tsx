import React from 'react';
import { cn } from '../../utils/cn';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type ButtonSize = 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  isLoading?: boolean;
  leadingIcon?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-gradient-to-l from-[#D4AF37] to-[#F3D578] text-[#09090B] font-bold hover:brightness-110 shadow-lg shadow-[#D4AF37]/15',
  secondary:
    'border border-[#D4AF37]/30 bg-[#16161C] text-[#F5F0E1] hover:bg-[#1B1B22] hover:border-[#D4AF37]/55',
  outline:
    'border border-[#D4AF37]/45 bg-[#121216] text-[#F3D578] hover:bg-[#D4AF37]/10 hover:border-[#D4AF37]',
  ghost:
    'bg-transparent text-[#C8C0AA] hover:text-[#F3D578] hover:bg-white/5',
  danger:
    'border border-rose-500/40 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: 'min-h-[44px] px-5 py-2.5 text-sm',
  lg: 'min-h-[48px] px-6 py-3 text-base',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  isLoading = false,
  leadingIcon,
  className,
  disabled,
  children,
  type = 'button',
  ...rest
}) => {
  return (
    <button
      type={type}
      disabled={disabled || isLoading}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-xl font-medium whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        fullWidth && 'w-full',
        className
      )}
      {...rest}
    >
      {isLoading ? (
        <span
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
          aria-hidden="true"
        />
      ) : (
        leadingIcon
      )}
      <span>{children}</span>
    </button>
  );
};
