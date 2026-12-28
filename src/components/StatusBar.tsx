import React from 'react';
import { bookMeta } from '../lib/bookData';
import type { Chapter, ViewMode } from '../types/book';

interface StatusBarProps {
  mode: ViewMode;
  page?: Chapter;
  focus: boolean;
  drawerOpen: boolean;
  solvedCount: number;
  totalCount: number;
  onToggleDrawer: () => void;
  onOpenSearch: () => void;
  onOpenShortcuts: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  mode,
  page,
  focus,
  drawerOpen,
  solvedCount,
  totalCount,
  onToggleDrawer,
  onOpenSearch,
  onOpenShortcuts,
}) => {
  const locationLabel = page
    ? `CH ${page.sectionNumber} · ${page.id}`
    : mode.toUpperCase();

  return (
    <footer className="bb-statusbar" aria-label="Book status bar">
      <div className="bb-status-group">
        <span className="bb-status-pill-dot">
          <i aria-hidden="true" /> blood v{bookMeta.specVersion}
        </span>
        <span className="bb-status-sep" aria-hidden="true">│</span>
        <span className="bb-status-loc">{locationLabel}</span>
        {page && (
          <>
            <span className="bb-status-sep" aria-hidden="true">│</span>
            <span className="bb-status-mode">{focus ? 'FOCUS' : 'STUDY'}</span>
          </>
        )}
      </div>

      <div className="bb-status-group">
        <span className="bb-status-progress">
          {solvedCount}/{totalCount} solved
        </span>
        <button
          type="button"
          className={`bb-status-btn ${drawerOpen ? 'is-active' : ''}`}
          onClick={onToggleDrawer}
        >
          <span>$ terminal</span>
          <kbd>Ctrl `</kbd>
        </button>
        <button type="button" className="bb-status-btn" onClick={onOpenSearch}>
          <span>search</span>
          <kbd>/</kbd>
        </button>
        <button type="button" className="bb-status-btn" onClick={onOpenShortcuts}>
          <span>keys</span>
          <kbd>?</kbd>
        </button>
      </div>
    </footer>
  );
};
