import { describe, expect, it } from 'vitest';
import {
  bookReducer,
  createInitialBookState,
  persistBookState,
  resolveShortcut,
  STORAGE_KEYS,
  type StorageLike,
} from '../src/state/bookStore';
import type { Chapter } from '../src/types/book';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (Object.hasOwn(data, k) ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
    removeItem: (k) => {
      delete data[k];
    },
  };
}

const dummyChapters = [
  { id: 'welcome', toc: [{ id: 'intro', label: 'Intro' }] },
  { id: 'sql-databases', toc: [{ id: 'sql-overview', label: 'SQL' }] },
] as unknown as Chapter[];

describe('bookStore', () => {
  it('initializes with dark mode and restores persisted preferences', () => {
    const store = createMemoryStorage({
      [STORAGE_KEYS.theme]: 'light',
      [STORAGE_KEYS.sequence]: 'core',
      [STORAGE_KEYS.focus]: 'yes',
      [STORAGE_KEYS.drawerOpen]: 'yes',
      [STORAGE_KEYS.solved]: JSON.stringify(['welcome', 'nonexistent']),
    });
    const state = createInitialBookState(dummyChapters, '#ch/welcome', store);
    expect(state.dark).toBe(false);
    expect(state.full).toBe(false);
    expect(state.focus).toBe(true);
    expect(state.drawerOpen).toBe(true);
    expect(state.done).toEqual(['welcome']);
  });

  it('queues terminal commands and opens the drawer on run_in_terminal', () => {
    const store = createMemoryStorage();
    let state = createInitialBookState(dummyChapters, '#home', store);
    expect(state.drawerOpen).toBe(false);

    state = bookReducer(state, { type: 'run_in_terminal', command: 'blood run welcome.blood' });
    expect(state.drawerOpen).toBe(true);
    expect(state.queuedCommand?.command).toBe('blood run welcome.blood');

    state = bookReducer(state, { type: 'clear_queued_command' });
    expect(state.queuedCommand).toBeNull();
  });

  it('marks solved chapters idempotently and persists state cleanly', () => {
    const store = createMemoryStorage();
    let state = createInitialBookState(dummyChapters, '#ch/welcome', store);
    state = bookReducer(state, { type: 'mark_solved', chapterId: 'welcome' });
    state = bookReducer(state, { type: 'mark_solved', chapterId: 'welcome' });
    expect(state.done).toEqual(['welcome']);

    persistBookState(state, store);
    expect(store.data[STORAGE_KEYS.theme]).toBe('dark');
    expect(JSON.parse(store.data[STORAGE_KEYS.solved])).toEqual(['welcome']);
  });

  it('resolves keyboard shortcuts including Ctrl+` terminal drawer toggle', () => {
    expect(
      resolveShortcut({
        key: '`',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        editing: true,
        hasPage: true,
        menuOpen: false,
        searchOpen: false,
      })
    ).toEqual({ kind: 'toggle_drawer' });

    expect(
      resolveShortcut({
        key: '/',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        editing: false,
        hasPage: true,
        menuOpen: false,
        searchOpen: false,
      })
    ).toEqual({ kind: 'open_search' });

    expect(
      resolveShortcut({
        key: 't',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        editing: true,
        hasPage: true,
        menuOpen: false,
        searchOpen: false,
      })
    ).toBeNull();
  });
});
