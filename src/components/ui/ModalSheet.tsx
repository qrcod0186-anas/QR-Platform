import React, { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../../utils/cn';

interface ModalSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

interface ViewportMetrics {
  height: number;
  offsetTop: number;
}

/**
 * Centered accessible modal rendered via React Portal into `document.body`.
 * - Always centered vertically and horizontally on mobile (Android/iOS) and desktop.
 * - Uses `z-[100]` above sticky headers (`z-30`) and mobile bottom navigation (`z-40`).
 * - Tracks `window.visualViewport` so modals stay centered above the mobile soft keyboard
 *   with internal scrolling and unclipped header/footer controls.
 * - Respects safe-area insets and locks background scrolling while open.
 */
export const ModalSheet: React.FC<ModalSheetProps> = ({
  isOpen,
  onClose,
  title,
  children,
  footer,
}) => {
  const titleId = useId();
  const [viewportMetrics, setViewportMetrics] = useState<ViewportMetrics | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const syncViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        setViewportMetrics({
          height: Math.round(vv.height),
          offsetTop: Math.round(vv.offsetTop),
        });
      } else {
        setViewportMetrics(null);
      }
    };

    syncViewport();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
      setViewportMetrics(null);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const overlayStyle: React.CSSProperties | undefined = viewportMetrics
    ? {
        top: `${viewportMetrics.offsetTop}px`,
        height: `${viewportMetrics.height}px`,
      }
    : undefined;

  const modalNode = (
    <div
      className={cn(
        'fixed inset-x-0 z-[100] flex items-center justify-center',
        'bg-black/75 backdrop-blur-xs',
        'p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]',
        !viewportMetrics && 'top-0 h-[100dvh]'
      )}
      style={overlayStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
    >
      <div
        className={cn(
          'flex w-full max-w-lg max-h-full flex-col overflow-hidden rounded-3xl',
          'border border-[#D4AF37]/40 bg-[#121216] shadow-2xl'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#D4AF37]/20 px-5 py-4">
          <h2 id={titleId} className="text-base font-bold text-[#F3D578]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-[#A69E88] transition-colors hover:bg-white/5 hover:text-[#F3D578] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 text-[#C8C0AA]">
          {children}
        </div>
        {footer && (
          <div className="shrink-0 border-t border-[#D4AF37]/20 px-5 py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }

  return modalNode;
};
