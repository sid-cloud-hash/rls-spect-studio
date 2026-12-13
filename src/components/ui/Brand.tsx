import { Link } from 'react-router-dom';
import { cx } from '../../lib/cx';

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      className={cx('brand-mark', className)}
      viewBox="0 0 36 36"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M18 3 31 10.5v15L18 33 5 25.5v-15L18 3Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        opacity=".45"
      />
      <path d="M18 9.5 25.5 14v8L18 26.5 10.5 22v-8L18 9.5Z" fill="currentColor" opacity=".12" />
      <path
        d="M18 9.5 25.5 14v8L18 26.5 10.5 22v-8L18 9.5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path d="M18 14v8M14.5 16l7 4M21.5 16l-7 4" stroke="currentColor" strokeWidth="1.1" />
      <circle cx="18" cy="9.5" r="1.7" fill="var(--accent, #7fd6c1)" />
    </svg>
  );
}

interface BrandProps {
  to?: string;
  compact?: boolean;
}

export function Brand({ to = '/', compact = false }: BrandProps) {
  const content = (
    <>
      <BrandMark />
      <span className="brand__word">
        RLSpect{' '}
        <span className="brand__studio">Studio</span>
      </span>
    </>
  );

  return (
    <Link className={cx('brand', compact && 'brand--compact')} to={to} aria-label="RLSpect Studio home">
      {content}
    </Link>
  );
}
