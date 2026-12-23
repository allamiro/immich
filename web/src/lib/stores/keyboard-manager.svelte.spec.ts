import { keyboardManager } from '#lib/stores/keyboard-manager.svelte.ts';
import { afterEach, describe, expect, it } from 'vitest';

const pressShift = () => dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));

describe('keyboardManager', () => {
  afterEach(() => {
    dispatchEvent(new Event('blur'));
  });

  it('releases Shift on the Shift keyup even when the event still reports it held', () => {
    pressShift();
    expect(keyboardManager.shift).toBe(true);

    dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', shiftKey: true }));

    expect(keyboardManager.shift).toBe(false);
  });

  it('releases Shift when the pointer moves without it after a missed keyup', () => {
    pressShift();

    dispatchEvent(new PointerEvent('pointermove', { shiftKey: false }));

    expect(keyboardManager.shift).toBe(false);
  });

  it('keeps Shift while the pointer moves with it held', () => {
    pressShift();

    dispatchEvent(new PointerEvent('pointermove', { shiftKey: true }));

    expect(keyboardManager.shift).toBe(true);
  });

  it('takes Shift from a pointer press', () => {
    dispatchEvent(new PointerEvent('pointerdown', { shiftKey: true }));
    expect(keyboardManager.shift).toBe(true);

    dispatchEvent(new PointerEvent('pointerdown', { shiftKey: false }));
    expect(keyboardManager.shift).toBe(false);
  });
});
