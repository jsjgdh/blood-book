import React, { createContext, useContext } from 'react';
import type { BookAction, BookState } from './bookStore';
import type { Chapter, ViewMode } from '../types/book';

export interface BookContextValue {
  state: BookState;
  dispatch: React.Dispatch<BookAction>;
  mode: ViewMode;
  page?: Chapter;
  anchor?: string;
  prevChapter?: Chapter;
  nextChapter?: Chapter;
  sequence: Chapter[];
  jumpToChapter: (id: string) => void;
  runInTerminal: (command: string) => void;
}

export const BookContext = createContext<BookContextValue | null>(null);

export function useBook(): BookContextValue {
  const ctx = useContext(BookContext);
  if (!ctx) {
    throw new Error('useBook() must be used inside <BookContext.Provider>');
  }
  return ctx;
}
