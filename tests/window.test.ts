import { describe, expect, it } from 'vitest';
import { isKeyboard } from '../src/core/window';

const portrait = { width: 390, height: 844 };

describe('a smaller window that is only the on-screen keyboard', () => {
  it('is a loss of height alone while something is being typed', () => {
    expect(isKeyboard(portrait, { width: 390, height: 350 }, true)).toBe(true);
  });

  it('is not a change with nothing being typed', () => {
    expect(isKeyboard(portrait, { width: 390, height: 350 }, false)).toBe(false);
  });

  it('is not a rotation, or a window that grows', () => {
    expect(isKeyboard(portrait, { width: 844, height: 390 }, true)).toBe(false);
    expect(isKeyboard(portrait, { width: 390, height: 900 }, true)).toBe(false);
  });
});
