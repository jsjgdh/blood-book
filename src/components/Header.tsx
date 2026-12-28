import { bookMeta } from '../lib/bookData';
import { BloodDropIcon, GitHubIcon, MenuIcon, SearchIcon } from './Icons';
import type { ViewMode } from '../types/book';

export function Header({ dark, open, toggleTheme, search, menu }: {
  mode: ViewMode; dark: boolean; open: boolean; toggleTheme: () => void; search: () => void; menu: () => void;
}) {
  return (
    <header className="mast">
      <button type="button" className="menu" aria-expanded={open} aria-label="Toggle contents" onClick={menu}>
        <MenuIcon size={23} />
      </button>
      <a className="wordmark" href="#home">
        <BloodDropIcon size={30} />
        The Blood Book
      </a>
      <button type="button" className="find" aria-label="Search book" onClick={search}>
        <SearchIcon size={17} />
        <span>Search the book</span>
        <kbd>Ctrl K</kbd>
      </button>
      <a
        className="gh-link"
        href={bookMeta.bookRepository}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="The Blood Book on GitHub"
        title="The Blood Book on GitHub"
      >
        <GitHubIcon size={19} />
      </a>
      <button type="button" className="theme" aria-label={dark ? 'Light theme' : 'Dark theme'} onClick={toggleTheme}>
        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          {dark ? (
            <>
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
            </>
          ) : (
            <path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z" />
          )}
        </svg>
      </button>
    </header>
  );
}
