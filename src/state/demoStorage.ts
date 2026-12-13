import { STORAGE_KEY } from '../lib/demoState';
import type { DemoState } from '../lib/types';

export type DemoStorageStatus =
  | 'saving'
  | 'saved'
  | 'save-failed'
  | 'clearing'
  | 'cleared'
  | 'clear-failed';

export const DEMO_STORAGE_MESSAGE: Record<DemoStorageStatus, string> = {
  saving: 'Saving the current demo in this browser…',
  saved: 'Current demo changes are saved in this browser.',
  'save-failed': 'Could not save the current demo. The changes are still open in this session.',
  clearing: 'Remembering is off. Clearing the saved browser copy…',
  cleared: 'Remembering is off and the saved browser copy was cleared. This session stays open.',
  'clear-failed':
    'Remembering is off for this session, but clearing failed. An older copy may still load if you refresh.',
};

export function saveDemoStorage(
  state: DemoState,
  getStorage: () => Pick<Storage, 'setItem'> = () => window.localStorage,
): 'saved' | 'save-failed' {
  try {
    getStorage().setItem(STORAGE_KEY, JSON.stringify(state));
    return 'saved';
  } catch {
    return 'save-failed';
  }
}

export function clearDemoStorage(
  getStorage: () => Pick<Storage, 'removeItem'> = () => window.localStorage,
): 'cleared' | 'clear-failed' {
  try {
    getStorage().removeItem(STORAGE_KEY);
    return 'cleared';
  } catch {
    return 'clear-failed';
  }
}
