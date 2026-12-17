import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../utils/cn';

interface ModalSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const ModalSheet: React.FC<ModalSheetProps> = ({
  isOpen,
  onClose,
  title,
  children,
  footer,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-sheet-title"
      onClick={onClose}
    >
      <div
        className={cn(
          'w-full max-w-lg rounded-t-3xl border border-[#D4AF37]/40 bg-[#121216] shadow-2xl sm:rounded-3xl',
          'max-h-[88dvh] flex flex-col overflow-hidden'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-[#D4AF37]/30 sm:hidden" />
        <div className="flex items-center justify-between border-b border-[#D4AF37]/20 px-5 py-4">
          <h2
            id="modal-sheet-title"
            className="text-base font-bold text-[#F3D578]"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#A69E88] transition-colors hover:bg-white/5 hover:text-[#F3D578] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-5 text-[#C8C0AA]">{children}</div>
        {footer && (
          <div className="border-t border-[#D4AF37]/20 px-5 py-4 pb-safe">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
