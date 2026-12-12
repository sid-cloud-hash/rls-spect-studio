import { cx } from '../../lib/cx';
import { executionStatusLabels } from '../../lib/evidence/engine';
import type { ExecutionStatus } from '../../lib/types';
import { Icon, type IconName } from './Icon';

const STATUS_ICONS: Record<ExecutionStatus, IconName> = {
  passed: 'check',
  failed: 'alert',
  incomplete: 'clock',
  invalid: 'x',
};

const STATUS_SHORT: Record<ExecutionStatus, string> = {
  passed: 'Parsed pass',
  failed: 'Parsed failures',
  incomplete: 'Incomplete',
  invalid: 'Invalid',
};

export function EvidenceStatusPill({ status, full = false }: { status: ExecutionStatus; full?: boolean }) {
  return (
    <span className={cx('evidence-status', `evidence-status--${status}`)} title={executionStatusLabels[status]}>
      <Icon name={STATUS_ICONS[status]} size={13} />
      {full ? executionStatusLabels[status] : STATUS_SHORT[status]}
    </span>
  );
}
