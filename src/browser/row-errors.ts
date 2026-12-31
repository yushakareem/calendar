/** A small on-page list of the rows that could not be read. */
import type { RowError } from '../core/events';

export function showRowErrors(errors: RowError[]): void {
  document.querySelector('#row-errors')?.remove();
  if (errors.length === 0) return;

  const panel = document.createElement('details');
  panel.id = 'row-errors';
  panel.open = true;
  panel.style.cssText =
    'position: fixed; left: 8px; bottom: calc(68px + env(safe-area-inset-bottom)); max-width: min(420px, calc(100% - 32px)); max-height: 40%;' +
    'overflow: auto; padding: 8px 12px; background: #fff7ed; border: 1px solid #fdba74; border-radius: 8px;' +
    'font: 13px/1.4 system-ui, sans-serif; color: #7c2d12;';

  // Titles come from the rows, so they are only ever set as text.
  const summary = document.createElement('summary');
  summary.textContent = errors.length === 1 ? '1 row cannot be read' : `${errors.length} rows cannot be read`;
  const list = document.createElement('ul');
  list.style.cssText = 'margin: 4px 0 0; padding-left: 18px; overflow-wrap: anywhere;';
  for (const { number, title, message } of errors) {
    const item = document.createElement('li');
    item.textContent = `Row ${number}${title && ` (${title})`}: ${message}`;
    list.append(item);
  }
  panel.append(summary, list);
  document.body.append(panel);
}
