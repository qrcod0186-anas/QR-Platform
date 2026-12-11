import React from 'react';
import { Car, IdCard, Layers, Smartphone, Utensils } from 'lucide-react';
import type { CardServiceDefinition } from '../../types/service.types';
import { cn } from '../../utils/cn';

interface CardTypeIconProps {
  iconName: CardServiceDefinition['iconName'];
  className?: string;
}

export const CardTypeIcon: React.FC<CardTypeIconProps> = ({ iconName, className }) => {
  const iconProps = { className: cn('h-5 w-5', className), 'aria-hidden': true as const };
  switch (iconName) {
    case 'car':
      return <Car {...iconProps} />;
    case 'smartphone':
      return <Smartphone {...iconProps} />;
    case 'id-card':
      return <IdCard {...iconProps} />;
    case 'utensils':
      return <Utensils {...iconProps} />;
    case 'layers':
    default:
      return <Layers {...iconProps} />;
  }
};
