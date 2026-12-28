import type { Chapter, ViewMode } from '../types/book.ts';
import { practiced, routeFor } from '../lib/reader.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const STORAGE_KEYS = {
  solved: 'blood-book-solved-v1',
  theme: 'blood-theme',
  sequence: 'blood-sequence',
  focus: 'blood-focus',
  lastChapter: 'blood-last',
  drawerOpen: 'blood-term-drawer-open',
} as const;

export interface BookState {
  hash: string;
  dark: boolean;
  full: boolean;
  focus: boolean;
  menu: boolean;
  search: boolean;
  shortcuts: boolean;
  done: string[];
  drawerOpen: boolean;
  queuedCommand: { id: number; command: string } | null;
}

export type BookAction =
  | { type: 'navigate'; hash: string }
  | { type: 'toggle_theme' }
  | { type: 'set_full'; value: boolean }
  | { type: 'set_focus'; value: boolean }
  | { type: 'toggle_focus' }
  | { type: 'set_menu'; value: boolean }
  | { type: 'toggle_menu' }
  | { type: 'set_search'; value: boolean }
  | { type: 'set_shortcuts'; value: boolean }
  | { type: 'toggle_shortcuts' }
  | { type: 'mark_solved'; chapterId: string }
  | { type: 'toggle_drawer' }
  | { type: 'set_drawer'; value: boolean }
  | { type: 'run_in_terminal'; command: string }
  | { type: 'clear_queued_command' }
  | { type: 'escape' };

function safeGet(storage: StorageLike | null, key: string): string | null {
  try {
    return storage ? storage.getItem(key) : null;
  } catch {
    return null;
  }
}

export function safeSet(storage: StorageLike | null, key: string, value: string): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // Storage may be unavailable in private browsing or file:// contexts
  }
}

export function createInitialBookState(
  chapters: Chapter[],
  hash: string,
  storage: StorageLike | null
): BookState {
  return {
    hash,
    dark: safeGet(storage, STORAGE_KEYS.theme) !== 'light',
    full: safeGet(storage, STORAGE_KEYS.sequence) !== 'core',
    focus: safeGet(storage, STORAGE_KEYS.focus) === 'yes',
    menu: false,
    search: false,
    shortcuts: false,
    done: practiced(safeGet(storage, STORAGE_KEYS.solved), chapters),
    drawerOpen: safeGet(storage, STORAGE_KEYS.drawerOpen) === 'yes',
    queuedCommand: null,
  };
}

let commandSeq = 1;

export function bookReducer(state: BookState, action: BookAction): BookState {
  switch (action.type) {
    case 'navigate':
      return {
        ...state,
        hash: action.hash,
        menu: false,
        search: false,
        shortcuts: false,
      };
    case 'toggle_theme':
      return { ...state, dark: !state.dark };
    case 'set_full':
      return { ...state, full: action.value };
    case 'set_focus':
      return { ...state, focus: action.value };
    case 'toggle_focus':
      return { ...state, focus: !state.focus };
    case 'set_menu':
      return { ...state, menu: action.value };
    case 'toggle_menu':
      return { ...state, menu: !state.menu };
    case 'set_search':
      return { ...state, search: action.value, menu: false, shortcuts: false };
    case 'set_shortcuts':
      return { ...state, shortcuts: action.value };
    case 'toggle_shortcuts':
      return { ...state, shortcuts: !state.shortcuts };
    case 'mark_solved':
      if (state.done.includes(action.chapterId)) return state;
      return { ...state, done: [...state.done, action.chapterId] };
    case 'toggle_drawer':
      return { ...state, drawerOpen: !state.drawerOpen };
    case 'set_drawer':
      return { ...state, drawerOpen: action.value };
    case 'run_in_terminal':
      return {
        ...state,
        drawerOpen: true,
        queuedCommand: { id: ++commandSeq, command: action.command },
      };
    case 'clear_queued_command':
      return { ...state, queuedCommand: null };
    case 'escape':
      return { ...state, menu: false, shortcuts: false, search: false };
    default:
      return state;
  }
}

export function persistBookState(state: BookState, storage: StorageLike | null): void {
  safeSet(storage, STORAGE_KEYS.theme, state.dark ? 'dark' : 'light');
  safeSet(storage, STORAGE_KEYS.sequence, state.full ? 'full' : 'core');
  safeSet(storage, STORAGE_KEYS.focus, state.focus ? 'yes' : 'no');
  safeSet(storage, STORAGE_KEYS.solved, JSON.stringify(state.done));
  safeSet(storage, STORAGE_KEYS.drawerOpen, state.drawerOpen ? 'yes' : 'no');
}

export interface ShortcutInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  editing: boolean;
  hasPage: boolean;
  menuOpen: boolean;
  searchOpen: boolean;
}

export type ShortcutResult =
  | { kind: 'escape' }
  | { kind: 'open_search' }
  | { kind: 'toggle_drawer' }
  | { kind: 'toggle_shortcuts' }
  | { kind: 'toggle_theme' }
  | { kind: 'toggle_focus' }
  | { kind: 'prev_chapter' }
  | { kind: 'next_chapter' }
  | null;

export function resolveShortcut(input: ShortcutInput): ShortcutResult {
  if (input.key === 'Escape') return { kind: 'escape' };
  if (input.altKey) return null;

  // Ctrl+` toggles the persistent terminal drawer from anywhere
  if ((input.ctrlKey || input.metaKey) && input.key === '`') {
    return { kind: 'toggle_drawer' };
  }

  if (input.searchOpen) return null;

  if (((input.ctrlKey || input.metaKey) && input.key.toLowerCase() === 'k') || (!input.editing && input.key === '/')) {
    return { kind: 'open_search' };
  }

  if (input.editing || input.ctrlKey || input.metaKey || input.menuOpen) {
    return null;
  }

  if (input.key === '?') return { kind: 'toggle_shortcuts' };
  if (input.key === 't') return { kind: 'toggle_theme' };
  if (input.key === 'f' && input.hasPage) return { kind: 'toggle_focus' };
  if (!input.hasPage) return null;
  if (input.key === 'ArrowLeft') return { kind: 'prev_chapter' };
  if (input.key === 'ArrowRight') return { kind: 'next_chapter' };

  return null;
}

export interface RouteState {
  mode: ViewMode;
  page?: Chapter;
  anchor?: string;
}

export function resolveRoute(hash: string, chapters: Chapter[]): RouteState {
  return routeFor(hash, chapters);
}
