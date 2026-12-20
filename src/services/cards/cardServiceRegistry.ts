import { SUPPORTED_CARD_TYPES } from '../../config/cardTypes.config';
import type { CardTypeId } from '../../types/card.types';
import type { CardServiceDefinition } from '../../types/service.types';

/**
 * Central extensible registry for card service types.
 * Keeps individual service schemas and business rules decoupled from core card management UI.
 */
class CardServiceRegistry {
  private readonly definitions = new Map<CardTypeId, CardServiceDefinition>();

  constructor(initialDefinitions: CardServiceDefinition[]) {
    for (const def of initialDefinitions) {
      this.definitions.set(def.typeId, def);
    }
  }

  getAll(): CardServiceDefinition[] {
    return Array.from(this.definitions.values());
  }

  getActiveCatalog(): CardServiceDefinition[] {
    return this.getAll().filter((item) => item.isAvailableInPhase0);
  }

  getByType(typeId: CardTypeId): CardServiceDefinition {
    const normalizedTypeId =
      typeId === 'car' ? 'vehicle' : typeId === 'personal' ? 'personal_card' : typeId;
    return (
      this.definitions.get(normalizedTypeId) ?? {
        typeId,
        titleAr: 'خدمة مخصصة',
        shortDescriptionAr: 'نوع خدمة قابل للتوسع مسجل ضمن منصة QREZA.',
        categoryLabelAr: 'خدمة إضافية',
        iconName: 'layers',
        accentClass: 'text-slate-700 dark:text-slate-300',
        surfaceTintClass: 'bg-slate-100 dark:bg-slate-800/60',
        futureSchemaNoteAr: 'سيتم اعتماد الحقول الخاصة بهذه الخدمة لاحقًا.',
        isAvailableInPhase0: true,
      }
    );
  }

  registerService(definition: CardServiceDefinition): void {
    this.definitions.set(definition.typeId, definition);
  }
}

export const cardServiceRegistry = new CardServiceRegistry(SUPPORTED_CARD_TYPES);
