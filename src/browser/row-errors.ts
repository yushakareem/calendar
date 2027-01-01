/** A small on-page list of what in the sheet needs attention. */
import type { RowError } from '../core/events';

/** `problems` are those of the categories, each said in full. */
export function showRowErrors(errors: RowError[], problems: string[] = []): void {
  document.querySelector('#row-errors')?.remove();
  const lines = [
    ...errors.map(({ number, title, message }) => `Row ${number}${title && ` (${title})`}: ${message}`),
    ...problems,
  ];
  if (lines.length === 0) return;

  const panel = document.createElement('details');
  panel.id = 'row-errors';
  panel.open = true;
  panel.style.cssText =
    'box-sizing: border-box; max-width: min(420px, calc(100% - 16px)); max-height: 40vh;' +
    'overflow: auto; padding: 8px 12px; background: #fff7ed; border: 1px solid #fdba74; border-radius: 8px;' +
    'font: 13px/1.4 system-ui, sans-serif; color: #7c2d12;';

  // Titles come from the rows, so they are only ever set as text.
  const summary = document.createElement('summary');
  summary.textContent = lines.length === 1 ? '1 row needs attention' : `${lines.length} rows need attention`;
  const list = document.createElement('ul');
  list.style.cssText = 'margin: 4px 0 0; padding-left: 18px; overflow-wrap: anywhere;';
  for (const line of lines) {
    const item = document.createElement('li');
    item.textContent = line;
    list.append(item);
  }
  panel.append(summary, list);
  document.querySelector('#messages')!.append(panel);
}
