import { describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../data/fixtures';
import { clearDemoStorage, saveDemoStorage } from './demoStorage';

describe('demo storage outcomes', () => {
  it('reports a write as saved only after the browser stores the current snapshot', () => {
    const demo = createInitialState();
    demo.settings.displayName = 'Updated learner name';
    const setItem = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('Browser storage unavailable');
      })
      .mockImplementationOnce(() => undefined);

    expect(saveDemoStorage(demo, () => ({ setItem }))).toBe('save-failed');
    expect(demo.settings.displayName).toBe('Updated learner name');
    expect(saveDemoStorage(demo, () => ({ setItem }))).toBe('saved');
    expect(setItem).toHaveBeenLastCalledWith(
      'rls-spect-studio:v1',
      expect.stringContaining('Updated learner name'),
    );
  });

  it('leaves an older copy on failed removal and reports success only after a retry removes it', () => {
    const stored = new Map([['rls-spect-studio:v1', 'Earlier browser copy']]);
    const removeItem = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('Browser storage unavailable');
      })
      .mockImplementationOnce((key: string) => {
        stored.delete(key);
      });

    expect(clearDemoStorage(() => ({ removeItem }))).toBe('clear-failed');
    expect(stored.get('rls-spect-studio:v1')).toBe('Earlier browser copy');
    expect(clearDemoStorage(() => ({ removeItem }))).toBe('cleared');
    expect(stored.has('rls-spect-studio:v1')).toBe(false);
  });

  it('handles a browser that denies access to the storage API itself', () => {
    const unavailable = () => {
      throw new Error('Storage access denied');
    };
    expect(saveDemoStorage(createInitialState(), unavailable)).toBe('save-failed');
    expect(clearDemoStorage(unavailable)).toBe('clear-failed');
  });
});
