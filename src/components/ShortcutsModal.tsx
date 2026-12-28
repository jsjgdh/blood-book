import React, { useEffect, useRef } from 'react';

interface Props {
  close: () => void;
}

const SHORTCUTS: [string[], string][] = [
  [['Ctrl', '`'], 'Toggle persistent terminal drawer'],
  [['Ctrl', 'K'], 'Open search'],
  [['/'], 'Open search (when not typing)'],
  [['Ctrl', 'Enter'], 'Check edit or run in WebAssembly'],
  [['←', '→'], 'Previous / next lesson'],
  [['t'], 'Toggle dark / light theme'],
  [['f'], 'Toggle reading focus mode'],
  [['?'], 'Toggle this keyboard cheatsheet'],
  [['Esc'], 'Close active modal or menu'],
];

export const ShortcutsModal: React.FC<Props> = ({ close }) => {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const modal = ref.current;
    if (!modal) return;
    modal.showModal();
    return () => modal.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="bb-modal bb-modal-card"
      aria-label="Keyboard shortcuts"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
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
    </dialog>
  );
};
