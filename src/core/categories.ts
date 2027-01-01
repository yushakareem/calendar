/**
 * The category rules: which colours there are, which names will do, and what a
 * list typed into the sheet means. No DOM.
 */
import type { EventRow } from './events';

/**
 * The colours to choose from, by the names written in the sheet. All carry white
 * text, and neighbours are as unlike as can be.
 */
export const COLOURS = [
  { name: 'dark green', fill: '#14532d' },
  { name: 'maroon', fill: '#800000' },
  { name: 'purple', fill: '#7e22ce' },
  { name: 'brown', fill: '#6b4423' },
  { name: 'blue', fill: '#1d4ed8' },
  { name: 'red', fill: '#dc2626' },
  { name: 'navy', fill: '#172554' },
  { name: 'olive', fill: '#5f6b0a' },
  { name: 'pink', fill: '#be185d' },
  { name: 'green', fill: '#15803d' },
  { name: 'dark orange', fill: '#b8470a' },
  { name: 'teal', fill: '#0f766e' },
] as const;

/** Grey is for events without a category, and is not one to choose. */
export type Colour = (typeof COLOURS)[number]['name'] | 'grey';

export const NO_CATEGORY_FILL = '#6b7280';
export const NO_CATEGORY = 'No category';

export const fillOf = (colour: Colour): string => COLOURS.find((c) => c.name === colour)?.fill ?? NO_CATEGORY_FILL;

/** A category as stored: its name, and the colour's name as it is written. */
export interface Category {
  name: string;
  color: string;
}

export interface ShownCategory extends Category {
  colour: Colour;
}

/** The limits the sheet script keeps to. */
export const MAX_NAME = 40;
export const MAX_CATEGORIES = 30;

/** What names are compared by: capitals and surrounding spaces do not count. */
export const categoryKey = (name: string | undefined): string => (name ?? '').trim().toLowerCase();

const squeezed = (text: string) => text.toLowerCase().replace(/[\s_-]+/g, '');
const colourNamed = (text: string) => COLOURS.find((c) => squeezed(c.name) === squeezed(text))?.name;

/**
 * The categories to show, each name once. A colour that is not one of the names
 * is replaced by one no other category has, and reported, so that a list typed
 * by hand can still be used.
 */
export function readCategories(categories: readonly Category[]): { list: ShownCategory[]; problems: string[] } {
  const problems: string[] = [];
  const names = new Set<string>();
  const once = categories.filter(({ name }) => {
    const key = categoryKey(name);
    if (names.has(key)) problems.push(`Category "${name}" is listed twice; only the first counts.`);
    return key !== '' && !names.has(key) && !!names.add(key);
  });
  const used = new Set(once.map((c) => colourNamed(c.color)));
  let spare = 0;
  const list = once.map(({ name, color }): ShownCategory => {
    let colour = colourNamed(color);
    if (!colour) {
      colour = (COLOURS.find((c) => !used.has(c.name)) ?? COLOURS[spare++ % COLOURS.length]).name;
      used.add(colour);
      const found = color.trim() ? `the colour "${color}", which is not one of the colours` : 'no colour';
      problems.push(`Category "${name}" has ${found}, so it is shown in ${colour}.`);
    }
    return { name, color, colour };
  });
  return { list, problems };
}

/** The first colour no category has yet. */
export function nextColour(categories: readonly Category[]): Colour {
  const used = new Set(readCategories(categories).list.map((c) => c.colour));
  return (COLOURS.find((c) => !used.has(c.name)) ?? COLOURS[categories.length % COLOURS.length]).name;
}

/** What is wrong with giving a category this name, beside the `others`; nothing if it will do. */
export function checkCategory(name: string, others: readonly Category[]): string | undefined {
  const key = categoryKey(name);
  if (key === '' || key === '-') return 'Enter a name.';
  if (name.trim().length > MAX_NAME) return `Use at most ${MAX_NAME} characters.`;
  if (key === categoryKey(NO_CATEGORY)) return 'This name is taken by events without a category.';
  if (others.some((other) => categoryKey(other.name) === key)) return 'There is already a category with this name.';
  if (others.length >= MAX_CATEGORIES) return `There can be at most ${MAX_CATEGORIES} categories.`;
  return undefined;
}

/** How many events are in a category. */
export function countIn(rows: readonly EventRow[], name: string): number {
  const key = categoryKey(name);
  return rows.filter((row) => categoryKey(row.category) === key).length;
}
