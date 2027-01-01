/** The category rules: names, colours, and what is wrong with a list typed into the sheet. */
import { describe, expect, it } from 'vitest';
import {
  COLOURS,
  MAX_CATEGORIES,
  NO_CATEGORY_FILL,
  checkCategory,
  countIn,
  nextColour,
  readCategories,
} from '../src/core/categories';

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const linear = (hex: string) => channels(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const luminance = (hex: string) => {
  const [r, g, b] = linear(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG 2's contrast ratio. */
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};
/** Distance in CIELAB: how different two colours look. */
function distance(a: string, b: string): number {
  const lab = (hex: string) => {
    const [r, g, bl] = linear(hex);
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * bl);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  return Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));
}

describe('the palette', () => {
  it('has 12 colours with readable names, including those asked for', () => {
    expect(COLOURS).toHaveLength(12);
    const names = COLOURS.map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(['dark green', 'maroon', 'blue', 'dark orange', 'purple']));
    expect(new Set(COLOURS.map((c) => c.fill)).size).toBe(12);
  });

  it.each<[string, string]>([...COLOURS.map((c): [string, string] => [c.name, c.fill]), ['no category', NO_CATEGORY_FILL]])(
    'carries white text on %s at 4.5:1 or better',
    (_, fill) => expect(contrast('#ffffff', fill)).toBeGreaterThanOrEqual(4.5),
  );

  it('puts colours that are easy to tell apart next to each other', () => {
    for (let i = 1; i < COLOURS.length; i++) expect(distance(COLOURS[i - 1].fill, COLOURS[i].fill)).toBeGreaterThan(60);
    for (const a of COLOURS) {
      expect(distance(a.fill, NO_CATEGORY_FILL)).toBeGreaterThan(20);
      for (const b of COLOURS) if (a !== b) expect(distance(a.fill, b.fill)).toBeGreaterThan(20);
    }
  });
});

const work = { name: 'Work', color: 'blue' };

describe('reading the list', () => {
  it('takes colour names however they are typed', () => {
    const { list, problems } = readCategories([work, { name: 'Home', color: ' Dark  Green ' }, { name: 'Sport', color: 'dark-orange' }]);
    expect(list.map((c) => c.colour)).toEqual(['blue', 'dark green', 'dark orange']);
    expect(problems).toEqual([]);
  });

  it('gives an unknown or empty colour one that no other category has, and says so', () => {
    const { list, problems } = readCategories([
      { name: 'Home', color: 'mauve' },
      { name: 'Sport', color: '' },
      { name: 'Work', color: 'dark green' },
    ]);
    expect(list.map((c) => c.colour)).toEqual(['maroon', 'purple', 'dark green']);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/Home.*"mauve".*maroon/);
    expect(problems[1]).toMatch(/Sport.*no colour.*purple/);
  });

  it('lists a name once, and reports the second', () => {
    const { list, problems } = readCategories([work, { name: ' WORK', color: 'red' }]);
    expect(list).toEqual([{ name: 'Work', color: 'blue', colour: 'blue' }]);
    expect(problems).toEqual([expect.stringMatching(/twice/)]);
  });
});

describe('a name being given', () => {
  const others = [work];
  it.each([
    ['', 'Enter a name.'],
    ['   ', 'Enter a name.'],
    ['-', 'Enter a name.'],
    [' work ', 'There is already a category with this name.'],
    ['No category', 'This name is taken by events without a category.'],
    ['x'.repeat(41), 'Use at most 40 characters.'],
  ])('refuses %j', (name, message) => expect(checkCategory(name, others)).toBe(message));

  it('accepts any other', () => {
    expect(checkCategory('Home', others)).toBeUndefined();
    expect(checkCategory('x'.repeat(40), [])).toBeUndefined();
  });

  it('refuses one more than the list can hold', () => {
    const full = Array.from({ length: MAX_CATEGORIES }, (_, i) => ({ name: `${i}`, color: 'blue' }));
    expect(checkCategory('Home', full)).toBe('There can be at most 30 categories.');
  });
});

it('counts the events of a category, whatever the capitals', () => {
  expect(countIn([{ category: 'Work' }, { category: ' work' }, { category: 'Home' }, {}], 'WORK')).toBe(2);
});

it('offers a new category a colour not yet used', () => {
  expect(nextColour([])).toBe('dark green');
  expect(nextColour([{ name: 'Home', color: 'dark green' }])).toBe('maroon');
});
