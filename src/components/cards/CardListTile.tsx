import React from 'react';
import {
  Ban,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Gift,
  PauseCircle,
  PowerOff,
  ShieldOff,
} from 'lucide-react';
import { cardServiceRegistry } from '../../services/cards/cardServiceRegistry';
import type { CardStatus, QrCard } from '../../types/card.types';
import { cn } from '../../utils/cn';
import {
  formatArabicDate,
  getCardStatusMeta,
  resolveEffectiveCardStatus,
} from '../../utils/formatters';
import { CardTypeIcon } from './CardTypeIcon';

interface CardListTileProps {
  card: QrCard;
  hideSensitiveSerial?: boolean;
  onSelect: (cardId: string) => void;
}

function StatusGlyph({ status }: { status: CardStatus }) {
  switch (status) {
    case 'active':
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'pending_activation':
    case 'unactivated':
    case 'inactive':
      return <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'user_paused':
    case 'paused':
      return <PauseCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'admin_suspended':
    case 'suspended':
      return <ShieldOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'deactivated':
      return <PowerOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'revoked':
      return <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'gifted':
      return <Gift className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    default:
      return <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export const CardListTile: React.FC<CardListTileProps> = ({
  card,
  hideSensitiveSerial = false,
  onSelect,
}) => {
  const serviceDef = cardServiceRegistry.getByType(card.type);
  const serviceTitle = card.serviceNameAr ?? serviceDef.titleAr;
  const effectiveStatus = resolveEffectiveCardStatus(card);
  const statusMeta = getCardStatusMeta(effectiveStatus, card.pauseReason);

  return (
    <button
      type="button"
      onClick={() => onSelect(card.id)}
      className="group flex min-h-[76px] w-full items-center justify-between gap-4 rounded-2xl border border-[#D4AF37]/25 bg-gradient-to-br from-[#16161C] to-[#0D0D11] p-4 text-start shadow-lg shadow-black/25 transition-all hover:border-[#D4AF37]/60 hover:from-[#1B1B22] hover:to-[#111116] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] cursor-pointer"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3.5">
        <div
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
            serviceDef.surfaceTintClass,
            serviceDef.accentClass
          )}
        >
          <CardTypeIcon iconName={serviceDef.iconName} />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-sm font-bold text-[#F5F0E1] sm:text-base">
              {card.title}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#A69E88]">
            <span className="text-[#C8C0AA]">{serviceTitle}</span>
            <span aria-hidden="true">·</span>
            <span className={cn('inline-flex items-center gap-1 font-semibold', statusMeta.textClass)}>
              <StatusGlyph status={effectiveStatus} />
              <span>{statusMeta.labelAr}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-[#C8C0AA]" dir="ltr">
              {hideSensitiveSerial ? '••••••' : card.serialNumber}
            </span>
            <span className="hidden sm:inline" aria-hidden="true">
              ·
            </span>
            <span className="hidden sm:inline">{formatArabicDate(card.createdAt)}</span>
          </div>
        </div>
      </div>

      <ChevronLeft
        className="h-5 w-5 shrink-0 text-[#D4AF37]/70 transition-transform duration-150 group-hover:-translate-x-0.5 group-hover:text-[#F3D578]"
        aria-hidden="true"
      />
    </button>
  );
};
