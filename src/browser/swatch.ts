/** A choice with a dot of its colour and its name, as a radio button. */
import { COLOURS, type Colour, fillOf } from '../core/categories';

/** The style sheet's name for a colour of the palette. */
export const property = (colour: Colour) => `--${colour.replace(' ', '-')}`;

/** Makes the palette known to the style sheet, which has no colours of its own for it. */
for (const { name } of [...COLOURS, { name: 'grey' as const }]) {
  document.documentElement.style.setProperty(property(name), fillOf(name));
}

export function swatch(group: string, value: string, text: string, colour: Colour): HTMLLabelElement {
  const label = document.createElement('label');
  label.className = 'swatch';
  label.style.setProperty('--colour', `var(${property(colour)})`);
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = group;
  input.value = value;
  const name = document.createElement('span');
  name.textContent = text;
  label.append(input, name);
  return label;
}
