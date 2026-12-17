import React from 'react';
import {
  Ban,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Gift,
  PauseCircle,
  ShieldOff,
} from 'lucide-react';
import { cardServiceRegistry } from '../../services/cards/cardServiceRegistry';
import type { CardStatus, QrCard } from '../../types/card.types';
import { cn } from '../../utils/cn';
import { formatArabicDate, getCardStatusMeta } from '../../utils/formatters';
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
    case 'unactivated':
    case 'inactive':
      return <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'paused':
      return <PauseCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'suspended':
      return <ShieldOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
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
  const statusMeta = getCardStatusMeta(card.status);

  return (
    <button
      type="button"
      onClick={() => onSelect(card.id)}
      className="group flex min-h-[76px] w-full items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 text-start transition-colors hover:border-slate-300 hover:bg-slate-50/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 dark:hover:bg-slate-800/60 cursor-pointer"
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
            <h3 className="truncate text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100">
              {card.title}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
            <span>{serviceTitle}</span>
            <span aria-hidden="true">·</span>
            <span className={cn('inline-flex items-center gap-1 font-medium', statusMeta.textClass)}>
              <StatusGlyph status={card.status} />
              <span>{statusMeta.labelAr}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums" dir="ltr">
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
        className="h-5 w-5 shrink-0 text-slate-400 transition-transform duration-150 group-hover:-translate-x-0.5 dark:text-slate-500"
        aria-hidden="true"
      />
    </button>
  );
};
