// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Modal } from './Modal';
import { expectDefined } from '../../test/expectDefined';

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => { setOpen(true); }}>
        Open dialog
      </button>
      <Modal open={open} onClose={() => { setOpen(false); }} title="Probe dialog">
        <button type="button">Last action</button>
      </Modal>
    </>
  );
}

// jsdom has no layout, so offsetParent is always null; Modal uses it to skip hidden controls.
// offsetParent lives on the prototype shared by every element type, one level above <span>'s own.
const elementPrototype = Object.getPrototypeOf(
  Object.getPrototypeOf(document.createElement('span')),
) as object;
const offsetParent = expectDefined(
  Object.getOwnPropertyDescriptor(elementPrototype, 'offsetParent'),
  'offsetParent descriptor',
);
beforeAll(() => {
  Object.defineProperty(elementPrototype, 'offsetParent', {
    configurable: true,
    get(this: HTMLElement) {
      return this.parentElement;
    },
  });
});
afterAll(() => {
  Object.defineProperty(elementPrototype, 'offsetParent', offsetParent);
  cleanup();
});

describe('Modal', () => {
  it('traps Tab, closes on Escape and returns focus to the opener', async () => {
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open dialog' });
    opener.focus();
    fireEvent.click(opener);

    const close = screen.getByRole('button', { name: 'Close dialog' });
    const last = screen.getByRole('button', { name: 'Last action' });
    await waitFor(() => { expect(document.activeElement).toBe(close); });

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(close);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
