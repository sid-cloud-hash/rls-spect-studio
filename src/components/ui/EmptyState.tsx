import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

export function EmptyState({
  icon = 'layers',
  title,
  description,
  action,
  compact = false,
  titleAs: Heading = 'h3',
}: {
  icon?: IconName;
  title: string;
  description: string;
  action?: ReactNode;
  compact?: boolean;
  titleAs?: 'h1' | 'h3';
}) {
  return (
    <div className={compact ? 'empty-state empty-state--compact' : 'empty-state'}>
      <span className="empty-state__icon">
        <Icon name={icon} size={22} />
      </span>
      <Heading className="empty-state__title">{title}</Heading>
      <p>{description}</p>
      {action ? <div className="empty-state__action">{action}</div> : null}
    </div>
  );
}
