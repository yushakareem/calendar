/** What to tell the user when the store cannot be used. */
import type { Refusal } from './store';

export function refusalText(refusal: Refusal): string {
  switch (refusal.reason) {
    case 'temporary':
      return 'Check the connection and try again.';
    case 'unauthorized':
      return 'The sheet refused the key. Lock and unlock again; if that does not help, the connection has to be published again.';
    case 'missing_columns':
      return `The sheet is missing these columns: ${refusal.columns.join(', ')}. Add them to its first row.`;
    case 'outdated_script':
      return 'The sheet script needs updating. Events can be viewed, but not changed until its new code is installed.';
    case 'invalid_request':
      return 'The sheet script did not accept the request. The calendar and the script may be different versions.';
  }
}
