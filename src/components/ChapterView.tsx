import { bookMeta, exercises } from '../lib/bookData';
import { Notes } from './Notes';
import React from 'react';
import { Chapter, ContentBlock, ReadingMode } from '../types/book';
import { CodeBlock } from './CodeBlock';
import {
  BloodScopeWidget,
  CompareTabsWidget,
  EffectStackWidget,
  MemoryLayoutWidget,
} from './InteractiveWidgets';
import { MemoryDiagramWidget } from './MemoryDiagramWidget';
import { StateMachineWidget } from './StateMachineWidget';
import { DeriveExplorerWidget } from './DeriveExplorerWidget';
import { QuizBlock } from './QuizBlock';
import { StudyChallengeCard } from './RightRail';
import { RichText, stripInlineMarkdown } from './RichText';

interface Props {
  chapter: Chapter;
  prevChapter?: Chapter;
  nextChapter?: Chapter;
  readingMode: ReadingMode;
  isSolved: boolean;
  onSetReadingMode: (mode: ReadingMode) => void;
  onSelectChapter: (id: string) => void;
  onChapterMastered: (id: string) => void;
}

const renderBlock = (
  block: ContentBlock,
  idx: number
) => {
  switch (block.type) {
    case 'heading':
      return block.level === 3 ? (
        <h3 key={idx} id={block.id} className="bb-h3">
          <RichText text={block.title} />
        </h3>
      ) : (
        <h2 key={idx} id={block.id} className="bb-h2">
          <RichText text={block.title} />
        </h2>
      );

    case 'prose':
      return (
        <div key={idx} className="bb-prose">
          {block.paragraphs.map((p, pIdx) => (
            <p key={pIdx}>
              <RichText text={p} />
            </p>
          ))}
        </div>
      );

    case 'list':
      return block.ordered ? (
        <ol key={idx} className="bb-list">
          {block.items.map((item, i) => (
            <li key={i}>
              <RichText text={item} />
            </li>
          ))}
        </ol>
      ) : (
        <ul key={idx} className="bb-list">
          {block.items.map((item, i) => (
            <li key={i}>
              <RichText text={item} />
            </li>
          ))}
        </ul>
      );

    case 'code':
      return <CodeBlock key={idx} block={block} />;

    case 'deep-dive':
      return (
        <aside key={idx} className="bb-deep-dive">
          <div className="bb-deep-dive-label">{block.label}</div>
          {block.title && (
            <div className="bb-deep-dive-title">
              <RichText text={block.title} />
            </div>
          )}
          <div className="bb-deep-dive-body">
            <RichText text={block.body} />
          </div>
        </aside>
      );

    case 'compare-tabs':
      return <CompareTabsWidget key={idx} block={block} />;

    case 'bloodscope':
      return <BloodScopeWidget key={idx} block={block} />;

    case 'effect-stack':
      return <EffectStackWidget key={idx} block={block} />;

    case 'memory-layout':
      return <MemoryLayoutWidget key={idx} block={block} />;

    case 'memory-diagram':
      return <MemoryDiagramWidget key={idx} block={block} />;

    case 'state-machine':
      return <StateMachineWidget key={idx} block={block} />;

    case 'derive-explorer':
      return <DeriveExplorerWidget key={idx} block={block} />;

    case 'table':
      return (
        <div key={idx} className="bb-table-wrap">
          <table className="bb-table">
            <thead>
              <tr>
                {block.headers.map((h) => (
                  <th key={h}>
                    <RichText text={h} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx}>
                      <RichText text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case 'quiz':
      return <QuizBlock key={idx} block={block} />;
  }
};

export const ChapterView: React.FC<Props> = ({
  chapter,
  prevChapter,
  nextChapter,
  readingMode,
  isSolved,
  onSetReadingMode,
  onSelectChapter,
  onChapterMastered,
}) => {
  const labs = exercises.filter(e=>e.parent.id===chapter.id);
  return (
    <main data-chapter={chapter.id} className={`bb-main ${readingMode === 'reading' ? 'is-reading-mode' : ''}`}>
      {prevChapter && (
        <button
          type="button"
          className="bb-edge-nav is-prev"
          aria-label={`Previous: ${stripInlineMarkdown(prevChapter.title)}`}
          title={`Previous: ${stripInlineMarkdown(prevChapter.title)}`}
          onClick={() => onSelectChapter(prevChapter.id)}
        >
          ‹
        </button>
      )}
      {nextChapter && (
        <button
          type="button"
          className="bb-edge-nav is-next"
          aria-label={`Next: ${stripInlineMarkdown(nextChapter.title)}`}
          title={`Next: ${stripInlineMarkdown(nextChapter.title)}`}
          onClick={() => onSelectChapter(nextChapter.id)}
        >
          ›
        </button>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
        <div className="bb-chapter-eyebrow" style={{ marginBottom: 0 }}>
          <span>
            LESSON {chapter.sectionNumber} · {chapter.partTitle.toUpperCase()}
          </span>
          <span>·</span>
          <span>{chapter.readTime}</span>
        </div>

        <div className="bb-mode-switch" role="group" aria-label="Reading mode">
          <button
            type="button"
            className={`bb-mode-btn ${readingMode === 'study' ? 'is-active' : ''}`}
            onClick={() => onSetReadingMode('study')}
          >
            Study
          </button>
          <button
            type="button"
            className={`bb-mode-btn ${readingMode === 'reading' ? 'is-active' : ''}`}
            onClick={() => onSetReadingMode('reading')}
          >
            Focus Read
          </button>
        </div>
      </div>

      <h1 className="bb-chapter-title">
        <RichText text={chapter.title} />
      </h1>
      <p className="bb-chapter-subtitle">
        <RichText text={chapter.subtitle} />
      </p>

      {chapter.blocks.map((block, idx) =>
        renderBlock(block, idx)
      )}

      {/* Ensures Active Study Challenge is ALWAYS accessible on screens <= 1180px or in Focus Read */}
      <div id="exercise" className="bb-inline-challenge-wrap force-show">
        <StudyChallengeCard
          chapter={chapter}
          isSolved={isSolved}
          onSolved={onChapterMastered}
        />
      </div>

      <div
        style={{
          marginTop: '36px',
          paddingTop: '14px',
          borderTop: '1px solid var(--border-hairline)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
          fontFamily: 'var(--font-mono)',
          fontSize: '11.5px',
          color: 'var(--ink-muted)',
        }}
      >
        <span>
          Source:{' '}
          <a
            href={`${bookMeta.bookRepository}/blob/master/${chapter.sourceFile}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {chapter.sourceFile}
          </a>
          {' · '}
          <a
            href={`${bookMeta.bookRepository}/issues/new?title=${encodeURIComponent(`Lesson ${chapter.sectionNumber}: ${stripInlineMarkdown(chapter.title)}`)}&body=${encodeURIComponent(`**Lesson:** ${chapter.sectionNumber} — ${stripInlineMarkdown(chapter.title)}\n**Source:** \`${chapter.sourceFile}\`\n\n**Problem:**\n`)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Found a problem? Report on GitHub
          </a>
        </span>
        <span>← → lessons · Ctrl K search · Ctrl Enter check</span>
      </div>

      {labs.length>0 && <section className="related"><h2 className="bb-h3">Practice this topic</h2>{labs.map(lab=><a href={"#ch/"+lab.id} key={lab.id}><RichText text={lab.label} /> →</a>)}</section>}
      <Notes chapter={chapter}/>
      <nav className="bb-chapter-footer" style={{ marginTop: '18px' }} aria-label="Chapter pagination">
        {prevChapter ? (
          <a
            href={'#ch/' + prevChapter.id}
            className="bb-pager-btn"
            style={{ textDecoration: 'none' }}
          >
            <span className="bb-pager-dir">Previous · {prevChapter.sectionNumber}</span>
            <span className="bb-pager-title">
              <RichText text={prevChapter.title} />
            </span>
          </a>
        ) : (
          <div />
        )}
        {nextChapter ? (
          <a
            href={'#ch/' + nextChapter.id}
            className="bb-pager-btn next"
            style={{ textDecoration: 'none' }}
          >
            <span className="bb-pager-dir">Next · {nextChapter.sectionNumber}</span>
            <span className="bb-pager-title">
              <RichText text={nextChapter.title} />
            </span>
          </a>
        ) : (
          <div />
        )}
      </nav>
    </main>
  );
};
