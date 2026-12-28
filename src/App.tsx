import { useCallback, useEffect, useMemo, useReducer } from 'react';
import { chapters, exercises } from './lib/bookData';
import {
  bookReducer,
  createInitialBookState,
  persistBookState,
  resolveRoute,
  resolveShortcut,
  safeSet,
  STORAGE_KEYS,
} from './state/bookStore';
import { BookContext, type BookContextValue } from './state/BookContext';
import { Header } from './components/Header';
import { Sidebar, core } from './components/Sidebar';
import { Cover } from './components/Cover';
import { ChapterView } from './components/ChapterView';
import { RightRail } from './components/RightRail';
import { SearchModal } from './components/SearchModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { TerminalView } from './components/TerminalView';
import { TerminalDrawer } from './components/TerminalDrawer';
import { StatusBar } from './components/StatusBar';
import { PlaygroundView } from './components/PlaygroundView';
import { ErrorLabView } from './components/ErrorLabView';
import { GlossaryView, IndexView } from './components/IndexAndGlossaryViews';
import { RoadmapView } from './components/RoadmapView';
import { stripInlineMarkdown } from './components/RichText';

const VIEW_TITLES: Record<string, string> = {
  glossary: 'Glossary',
  playground: 'Playground',
  errors: 'Error Lab',
  terminal: 'Terminal',
  index: 'Book Index',
  roadmap: 'About this edition',
};

const jump = (id: string) => {
  location.hash = 'ch/' + id;
};

function getBrowserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function App() {
  const [state, dispatch] = useReducer(
    bookReducer,
    undefined,
    () => createInitialBookState(chapters, location.hash, getBrowserStorage())
  );

  const { page, mode, anchor } = resolveRoute(state.hash, chapters);
  const sequence = state.full ? chapters : core;
  const parent = exercises.find((c) => c.id === page?.id)?.parent;
  const index = page ? sequence.indexOf(state.full ? page : parent ?? page) : -1;
  const prev = !state.full && parent ? parent : sequence[index - 1];
  const next = sequence[index + 1];

  useEffect(() => {
    const change = () => dispatch({ type: 'navigate', hash: location.hash });
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);

  useEffect(() => {
    const viewTitle = page ? stripInlineMarkdown(page.label) : (VIEW_TITLES[mode] ?? '');
    document.title = (viewTitle ? viewTitle + ' · ' : '') + 'The Blood Book';
    if (page) safeSet(getBrowserStorage(), STORAGE_KEYS.lastChapter, page.id);
    const target = anchor
      ? document.getElementById(anchor)
      : mode === 'glossary'
        ? document.getElementById(state.hash.slice(10))
        : null;
    if (target) target.scrollIntoView({ block: 'start' });
    else window.scrollTo(0, 0);
  }, [page, mode, anchor, state.hash]);

  useEffect(() => {
    document.documentElement.dataset.theme = state.dark ? 'dark' : 'light';
    persistBookState(state, getBrowserStorage());
  }, [state.dark, state.full, state.focus, state.done, state.drawerOpen]);

  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      const editing = Boolean((e.target as HTMLElement)?.matches('input,textarea,select,[contenteditable]'));
      const action = resolveShortcut({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        editing,
        hasPage: Boolean(page),
        menuOpen: state.menu,
        searchOpen: state.search,
      });
      if (!action) return;
      switch (action.kind) {
        case 'escape':
          dispatch({ type: 'escape' });
          break;
        case 'toggle_drawer':
          e.preventDefault();
          dispatch({ type: 'toggle_drawer' });
          break;
        case 'open_search':
          e.preventDefault();
          dispatch({ type: 'set_search', value: true });
          break;
        case 'toggle_shortcuts':
          e.preventDefault();
          dispatch({ type: 'toggle_shortcuts' });
          break;
        case 'toggle_theme':
          dispatch({ type: 'toggle_theme' });
          break;
        case 'toggle_focus':
          dispatch({ type: 'toggle_focus' });
          break;
        case 'prev_chapter':
          if (prev) jump(prev.id);
          break;
        case 'next_chapter':
          if (next) jump(next.id);
          break;
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [prev, next, page, state.search, state.menu]);

  const mark = useCallback((id: string) => dispatch({ type: 'mark_solved', chapterId: id }), []);
  const runInTerminal = useCallback((command: string) => dispatch({ type: 'run_in_terminal', command }), []);
  const clearQueued = useCallback(() => dispatch({ type: 'clear_queued_command' }), []);

  const contextValue = useMemo<BookContextValue>(
    () => ({
      state,
      dispatch,
      mode,
      page,
      anchor,
      prevChapter: prev,
      nextChapter: next,
      sequence,
      jumpToChapter: jump,
      runInTerminal,
    }),
    [state, mode, page, anchor, prev, next, sequence, runInTerminal]
  );

  const rail = Boolean(page && !state.focus);
  const solvedInSequence = sequence.filter((c) => state.done.includes(c.id)).length;

  return (
    <BookContext.Provider value={contextValue}>
      <Header
        mode={mode}
        dark={state.dark}
        open={state.menu}
        toggleTheme={() => dispatch({ type: 'toggle_theme' })}
        menu={() => dispatch({ type: 'toggle_menu' })}
        search={() => dispatch({ type: 'set_search', value: true })}
      />
      <div className={'reader' + (rail ? ' study' : '') + (state.drawerOpen ? ' has-drawer' : '')}>
        <Sidebar
          page={page}
          done={state.done}
          open={state.menu}
          home={mode === 'home'}
          close={() => dispatch({ type: 'set_menu', value: false })}
          full={state.full}
          setFull={(v) => dispatch({ type: 'set_full', value: v })}
        />
        {mode === 'home' && <Cover />}
        {page && (
          <ChapterView
            key={page.id}
            chapter={page}
            prevChapter={prev}
            nextChapter={next}
            readingMode={state.focus ? 'reading' : 'study'}
            isSolved={state.done.includes(page.id)}
            onSetReadingMode={(v) => dispatch({ type: 'set_focus', value: v === 'reading' })}
            onSelectChapter={jump}
            onChapterMastered={mark}
          />
        )}
        {rail && page && <RightRail chapter={page} isSolved={state.done.includes(page.id)} onSolved={mark} />}
        {mode === 'terminal' && <TerminalView />}
        {mode === 'playground' && <PlaygroundView key={state.hash} />}
        {mode === 'errors' && <ErrorLabView onSelectChapter={jump} />}
        {mode === 'glossary' && <GlossaryView key={state.hash} onSelectChapter={jump} />}
        {mode === 'index' && <IndexView solvedIds={state.done} onSelectChapter={jump} />}
        {mode === 'roadmap' && <RoadmapView />}
      </div>
      {mode !== 'terminal' && (
        <TerminalDrawer
          open={state.drawerOpen}
          queuedCommand={state.queuedCommand}
          onClose={() => dispatch({ type: 'set_drawer', value: false })}
          onCommandConsumed={clearQueued}
        />
      )}
      <StatusBar
        mode={mode}
        page={page}
        focus={state.focus}
        drawerOpen={state.drawerOpen}
        solvedCount={solvedInSequence}
        totalCount={sequence.length}
        onToggleDrawer={() => dispatch({ type: 'toggle_drawer' })}
        onOpenSearch={() => dispatch({ type: 'set_search', value: true })}
        onOpenShortcuts={() => dispatch({ type: 'toggle_shortcuts' })}
      />
      {state.search && <SearchModal close={() => dispatch({ type: 'set_search', value: false })} />}
      {state.shortcuts && <ShortcutsModal close={() => dispatch({ type: 'set_shortcuts', value: false })} />}
    </BookContext.Provider>
  );
}
