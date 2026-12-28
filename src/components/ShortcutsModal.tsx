import React, { useEffect } from 'react';

interface Props {
  close: () => void;
}

const SHORTCUTS: [string[], string][] = [
  [['Ctrl', '`'], 'Toggle persistent terminal drawer'],
  [['Ctrl', 'K'], 'Open search'],
  [['/'], 'Open search (when not typing)'],
  [['←', '→'], 'Previous / next chapter'],
  [['t'], 'Toggle dark / light theme'],
  [['f'], 'Toggle reading focus mode'],
  [['?'], 'Toggle this keyboard cheatsheet'],
  [['Esc'], 'Close active modal or menu'],
];

export const ShortcutsModal: React.FC<Props> = ({ close }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  return (
    <div className="bb-modal-backdrop" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={close}>
      <div className="bb-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="bb-modal-head">
          <span className="bb-rail-label" style={{ margin: 0 }}>KEYBOARD SHORTCUTS</span>
          <button type="button" className="bb-copy-btn" onClick={close}>Esc</button>
        </div>
        <div className="bb-shortcut-list">
          {SHORTCUTS.map(([keys, desc], idx) => (
            <div key={idx} className="bb-shortcut-row">
              <span>{desc}</span>
              <span className="bb-shortcut-keys">
                {keys.map((k) => <kbd key={k}>{k}</kbd>)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
