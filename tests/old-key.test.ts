import { describe, expect, it } from 'vitest';
import { deleteOldKey } from '../src/browser/old-key';

const factory = (deleteDatabase: (name: string) => unknown) => () => ({ deleteDatabase });

describe('a key stored by an earlier version', () => {
  it('is deleted with its whole database, without waiting for an answer', () => {
    const asked: string[] = [];
    // The request is never answered, as while another tab has the database open.
    deleteOldKey(factory((name) => (asked.push(name), {})));
    // The name the published version used; it must not change.
    expect(asked).toEqual(['calendar']);
  });

  it.each([
    ['there is no storage', () => undefined],
    ['storage is blocked', () => { throw new Error('SecurityError'); }],
    ['deleting fails', factory(() => { throw new Error('InvalidStateError'); })],
  ])('says nothing when %s', (_, storage) => {
    expect(() => deleteOldKey(storage)).not.toThrow();
  });
});
