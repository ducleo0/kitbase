import { describe, expect, it } from 'vitest';
import {
  decodeListUrl,
  decodeOpen,
  encodeListUrl,
  withOpen,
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

describe('open record in URL (C05-S17)', () => {
  const id = '3f2b8a54-1c1e-4d8e-9a55-0b6f3f7a1c11';
  it('reads a uuid or entity:uuid and drops anything else', () => {
    expect(decodeOpen(`?open=${id}`)).toEqual({ entity: undefined, id });
    expect(decodeOpen(`?open=contacts.contact:${id}`)).toEqual({
      entity: 'contacts.contact',
      id,
    });
    expect(decodeOpen('?open=Nguyen Van A')).toBeUndefined();
    expect(decodeOpen('?open=0901234567')).toBeUndefined();
    expect(decodeOpen('')).toBeUndefined();
  });
  it('sets and removes open without touching filters', () => {
    const base = 'view=mine&sort=name.asc';
    const next = withOpen(base, { entity: undefined, id });
    expect(next).toBe(`${base}&open=${id}`);
    expect(withOpen(next, undefined)).toBe(base);
  });
});
