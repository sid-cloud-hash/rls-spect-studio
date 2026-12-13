import { useDemo } from '../../state/DemoStore';
import { cx } from '../../lib/cx';
import { Icon } from './Icon';

export function ThemeToggle({ withLabel = false }: { withLabel?: boolean }) {
  const { state, updateSettings } = useDemo();
  const pref = state.settings.theme;
  const resolved =
    pref === 'system'
      ? window.matchMedia('(prefers-color-scheme: light)').matches
        ? 'paper'
        : 'ink'
      : pref;
  const next = resolved === 'ink' ? 'paper' : 'ink';

  return (
    <button
      type="button"
      className={cx('theme-toggle', withLabel && 'theme-toggle--label')}
      onClick={() => { updateSettings({ theme: next }); }}
      // With a visible label, that label is the name (WCAG 2.5.3); the title still explains it.
      aria-label={withLabel ? undefined : `Switch to ${next === 'ink' ? 'ink' : 'paper'} theme`}
      title={`Switch to ${next} theme`}
    >
      <Icon name={resolved === 'ink' ? 'sun' : 'moon'} size={17} />
      {withLabel ? <span>{resolved === 'ink' ? 'Paper' : 'Ink'} mode</span> : null}
    </button>
  );
}
