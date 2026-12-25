import { describe, expect, it } from 'vitest';
import {
  decodeListUrl,
  encodeListUrl,
  type UrlDefinition,
} from './list-url.js';

const definition: UrlDefinition = {
  namedFilters: ['mine', 'overdue'],
  filters: [
    { field: 'status', kind: 'enum', enumValues: ['open', 'done'] },
    { field: 'assignee', kind: 'member' },
    { field: 'done', kind: 'bool' },
  ],
  sorts: ['title', 'due'],
};
const id = '3f2b8f0e-5c1a-4b7e-9d3a-0a1b2c3d4e5f';

describe('list URL (T3)', () => {
  it('round-trips view, filters and sort', () => {
    const state = {
      namedFilter: 'mine',
      filter: {
        status: { eq: 'open' },
        assignee: { eq: id },
        done: { eq: false },
      },
      sort: { field: 'due', dir: 'desc' as const },
    };
    const text = encodeListUrl(state, definition);
    expect(decodeListUrl(text, definition)).toEqual(state);
  });
  it('never writes the search term or unknown values', () => {
    const text = encodeListUrl(
      {
        namedFilter: 'gone',
        filter: { status: { eq: 'Nguyễn Văn A' }, other: { eq: 'x' } },
        sort: { field: 'secret', dir: 'asc' },
      },
      definition,
    );
    expect(text).toBe('');
  });
  it('ignores invalid parts and returns nothing when empty', () => {
    expect(decodeListUrl('q=abc&view=zzz&f.status=eq:nope', definition)).toBe(
      undefined,
    );
    expect(decodeListUrl('view=overdue&sort=bad.up', definition)).toEqual({
      namedFilter: 'overdue',
      filter: {},
      sort: undefined,
    });
  });
});
