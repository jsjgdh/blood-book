import React, { useState } from 'react';
import { glossaryTerms, partGroups } from '../lib/bookData';
import { RichText } from './RichText';
import { CheckIcon } from './Icons';

export const IndexView: React.FC<{
  solvedIds: string[];
  onSelectChapter: (id: string) => void;
}> = ({ solvedIds, onSelectChapter }) => (
  <main className="bb-wide-page">
    <div className="bb-chapter-eyebrow">CURRICULUM MAP · {partGroups.length} CHAPTERS · {partGroups.reduce((n, g) => n + g.chapters.length, 0)} LESSONS</div>
    <h1 className="bb-chapter-title">Book Index</h1>
    <p className="bb-chapter-subtitle">
      Start with the foundations, or choose a topic you already need. Practice is available throughout the book.
    </p>

    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', marginTop: '24px' }}>
      {partGroups.map((group) => (
        <section key={group.partNumber} className="bb-card">
          <div className="bb-rail-label">
            PART {group.partNumber} · {group.partTitle}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: '12px' }}>
            {group.chapters.map((ch) => {
              const done = solvedIds.includes(ch.id);
              return (
                <button
                  key={ch.id}
                  type="button"
                  className="bb-pager-btn"
                  onClick={() => onSelectChapter(ch.id)}
                >
                  <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="bb-pager-dir">
                      {ch.sectionNumber} · {ch.readTime}
                    </span>
                    {done && (
                      <span style={{ color: 'var(--ok)', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
                        <CheckIcon size={12} /> Solved
                      </span>
                    )}
                  </div>
                  <span className="bb-pager-title">
                    <RichText text={ch.title} />
                  </span>
                  <span style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', marginTop: '4px' }}>
                    <RichText text={ch.subtitle} />
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  </main>
);

export const GlossaryView: React.FC<{
  onSelectChapter: (id: string) => void;
}> = ({ onSelectChapter }) => {
  const [cat, setCat] = useState<string>('All');
  const categories = ['All', 'Ownership', 'Effects', 'Verification', 'Syntax', 'Concurrency', 'Toolchain'];
  const filtered =
    cat === 'All' ? glossaryTerms : glossaryTerms.filter((t) => t.category === cat);

  return (
    <main className="bb-wide-page">
      <div className="bb-chapter-eyebrow">MENTAL-MODEL REFERENCE</div>
      <h1 className="bb-chapter-title">Glossary of Blood Terms</h1>
      <p className="bb-chapter-subtitle">
        Zero assumed jargon — plain-English definitions for every core concept in the language.
      </p>

      <div className="bb-tab-bar" style={{ borderRadius: '6px', border: '1px solid var(--border-hairline)' }}>
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            className={`bb-tab ${c === cat ? 'is-active' : ''}`}
            onClick={() => setCat(c)}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="bb-glossary-grid">
        {filtered.map((item) => (
          <article id={encodeURIComponent(item.term)} key={item.term} className={location.hash.slice(10)===encodeURIComponent(item.term)?"bb-card found":"bb-card"} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '14px', color: 'var(--ink-primary)' }}>
                {item.term}
              </strong>
              <span className="bb-version-tag">{item.category}</span>
            </div>
            <div style={{ fontSize: '13.5px', color: 'var(--ink-primary)' }}>
              <RichText text={item.short} />
            </div>
            <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
              <RichText text={item.detail} />
            </div>
            {item.code && (
              <pre
                style={{
                  margin: '4px 0 0',
                  padding: '8px 10px',
                  borderRadius: '4px',
                  background: 'var(--bg-code)',
                  border: '1px solid var(--border-hairline)',
                  fontSize: '11.5px',
                  overflowX: 'auto',
                }}
              >
                {item.code}
              </pre>
            )}
            <button
              type="button"
              className="bb-btn"
              style={{ alignSelf: 'flex-start', marginTop: 'auto' }}
              onClick={() => onSelectChapter(item.chapterId)}
            >
              Read chapter
            </button>
          </article>
        ))}
      </div>
    </main>
  );
};
