import React, { useId, useState } from 'react';
import type { MemoryDiagramBlock, MemoryDiagramSnapshot } from '../types/book';
import { HighlightedLine } from './CodeBlock';
import { RichText } from './RichText';
import { AlertTriangleIcon } from './Icons';

const ROW_H = 24;
const FRAME_HEADER_H = 20;
const FRAME_GAP = 10;
const HEAP_BLOCK_H = 28;
const HEAP_GAP = 18;
const CELL_W = 20;

interface ArrowSpec {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  faded: boolean;
  tone: 'owned' | 'view' | 'mut' | 'error';
}

const BloodQuestionEmblem: React.FC<{ hasError: boolean }> = ({ hasError }) => (
  <div
    className={`bb-aqua-emblem ${hasError ? 'is-error' : 'is-ok'}`}
    title={hasError ? 'This program does not compile' : 'Memory-safe Blood program'}
    aria-hidden="true"
  >
    <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
      {hasError && (
        <text
          x="2"
          y="22"
          fill="var(--accent-bright)"
          fontFamily="var(--font-mono)"
          fontWeight="800"
          fontSize="16"
        >
          ?
        </text>
      )}
      <path
        d="M22.5 5C22.5 5 14 14.8 14 21.2a8.5 8.5 0 0 0 17 0C31 14.8 22.5 5 22.5 5Z"
        fill={hasError ? 'var(--accent)' : 'var(--ok)'}
        fillOpacity="0.18"
        stroke={hasError ? 'var(--accent)' : 'var(--ok)'}
        strokeWidth="1.8"
      />
      <circle cx="19.5" cy="21" r="1.4" fill={hasError ? 'var(--accent-bright)' : 'var(--ok)'} />
      <circle cx="25.5" cy="21" r="1.4" fill={hasError ? 'var(--accent-bright)' : 'var(--ok)'} />
      {hasError ? (
        <path
          d="M19.5 25.5c1.5-1.3 4.5-1.3 6 0"
          stroke="var(--accent-bright)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M19.5 24.5c1.5 1.3 4.5 1.3 6 0"
          stroke="var(--ok)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      )}
    </svg>
  </div>
);

const SnapshotSvg: React.FC<{ snap: MemoryDiagramSnapshot; uid: string }> = ({ snap, uid }) => {
  const hasHeap = snap.heap.length > 0;
  const stackX = 8;
  const stackW = 114;
  const nameColW = 60;
  const portX = stackX + nameColW + (stackW - nameColW) / 2;
  const heapX = 178;

  // Layout stack frames and record variable centers
  const varPositions: Array<{
    y: number;
    frameIdx: number;
    varIdx: number;
    v: MemoryDiagramSnapshot['stack'][number]['vars'][number];
  }> = [];

  let cursorY = 30;
  const frameLayouts = snap.stack.map((frame, fIdx) => {
    const top = cursorY;
    const rowsTop = top + FRAME_HEADER_H;
    frame.vars.forEach((v, vIdx) => {
      varPositions.push({
        y: rowsTop + vIdx * ROW_H + ROW_H / 2,
        frameIdx: fIdx,
        varIdx: vIdx,
        v,
      });
    });
    const height = FRAME_HEADER_H + frame.vars.length * ROW_H;
    cursorY += height + FRAME_GAP;
    return { frame, top, rowsTop, height };
  });
  const stackBottom = Math.max(cursorY + 2, 74);

  // Layout heap blocks
  let heapCursorY = 36;
  const maxCells = snap.heap.reduce((m, b) => Math.max(m, b.cells.length), 0);
  const heapBoxW = Math.max(96, maxCells * CELL_W + 20);
  const heapLayouts = snap.heap.map((blk) => {
    const top = heapCursorY;
    const centerY = top + HEAP_BLOCK_H / 2;
    heapCursorY += HEAP_BLOCK_H + HEAP_GAP;
    return { blk, top, centerY };
  });
  const heapBottom = Math.max(heapCursorY + 2, 74);

  const svgH = Math.max(stackBottom, hasHeap ? heapBottom : 0) + 8;
  const svgW = hasHeap ? heapX + heapBoxW + 14 : stackX + stackW + 18;

  const heapCenterById = new Map<string, number>();
  heapLayouts.forEach(({ blk, centerY }) => heapCenterById.set(blk.id, centerY));

  const arrows: ArrowSpec[] = [];
  for (const vp of varPositions) {
    if (!vp.v.pointsTo) continue;
    const targetY = heapCenterById.get(vp.v.pointsTo);
    if (targetY === undefined) continue;
    const isFaded = Boolean(vp.v.faded || vp.v.state === 'moved');
    const tone: ArrowSpec['tone'] =
      vp.v.state === 'error'
        ? 'error'
        : vp.v.state === 'mut'
          ? 'mut'
          : vp.v.state === 'view' || vp.v.state === 'borrowed'
            ? 'view'
            : 'owned';
    arrows.push({
      x1: portX,
      y1: vp.y,
      x2: heapX + 8,
      y2: targetY,
      faded: isFaded,
      tone,
    });
  }

  const activeMarkerId = `arrow-active-${uid}`;
  const fadedMarkerId = `arrow-faded-${uid}`;
  const viewMarkerId = `arrow-view-${uid}`;

  return (
    <svg
      className="bb-aqua-svg"
      width={svgW}
      height={svgH}
      viewBox={`0 0 ${svgW} ${svgH}`}
      role="img"
      aria-label={`${snap.badge}: ${snap.caption}`}
    >
      <defs>
        <marker
          id={activeMarkerId}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--aqua-arrow)" />
        </marker>
        <marker
          id={viewMarkerId}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--info)" />
        </marker>
        <marker
          id={fadedMarkerId}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--ink-faint)" />
        </marker>
      </defs>

      {/* Stack outer dashed box */}
      <rect
        x={stackX}
        y={4}
        width={stackW}
        height={stackBottom - 4}
        rx="4"
        fill="var(--bg-surface)"
        stroke="var(--border-strong)"
        strokeDasharray="3 3"
        strokeWidth="1"
      />
      <text
        x={stackX + 8}
        y={20}
        fill="var(--ink-primary)"
        fontFamily="var(--font-sans)"
        fontWeight="700"
        fontSize="11.5"
      >
        Stack
      </text>

      {/* Stack frames */}
      {frameLayouts.map(({ frame, top, rowsTop }) => (
        <g key={frame.name}>
          <text
            x={stackX + 10}
            y={top + 13}
            fill="var(--ink-secondary)"
            fontFamily="var(--font-mono)"
            fontSize="10.5"
            fontWeight="600"
          >
            {frame.name}
          </text>
          {frame.vars.map((v, vIdx) => {
            const ry = rowsTop + vIdx * ROW_H;
            const cy = ry + ROW_H / 2;
            const isFaded = Boolean(v.faded || v.state === 'moved');
            const isErr = v.state === 'error';
            return (
              <g key={v.name} opacity={isFaded ? 0.55 : 1}>
                <rect
                  x={stackX + 10}
                  y={ry}
                  width={nameColW - 10}
                  height={ROW_H}
                  fill="var(--bg-canvas)"
                  stroke={isErr ? 'var(--accent-border)' : 'var(--border-subtle)'}
                  strokeWidth="1"
                />
                <rect
                  x={stackX + nameColW}
                  y={ry}
                  width={stackW - nameColW - 10}
                  height={ROW_H}
                  fill={isErr ? 'var(--accent-dim)' : 'var(--bg-canvas)'}
                  stroke={isErr ? 'var(--accent-border)' : 'var(--border-subtle)'}
                  strokeWidth="1"
                />
                <text
                  x={stackX + 16}
                  y={cy + 3.5}
                  fill={isErr ? 'var(--accent-bright)' : 'var(--ink-primary)'}
                  fontFamily="var(--font-mono)"
                  fontSize="11"
                >
                  {v.name}
                </text>

                {/* Value / Pointer Port / Moved X / Error X */}
                {v.pointsTo ? (
                  <circle
                    cx={portX}
                    cy={cy}
                    r="3.2"
                    fill={
                      isFaded
                        ? 'var(--ink-faint)'
                        : v.state === 'view' || v.state === 'borrowed'
                          ? 'var(--info)'
                          : 'var(--aqua-arrow)'
                    }
                  />
                ) : isErr ? (
                  <g>
                    <circle
                      cx={portX}
                      cy={cy}
                      r="8.5"
                      fill="none"
                      stroke="var(--accent)"
                      strokeDasharray="2 2"
                      strokeWidth="1.2"
                    />
                    <circle cx={portX} cy={cy} r="5.5" fill="none" stroke="var(--accent-bright)" strokeWidth="1.2" />
                    <path
                      d={`M ${portX - 3} ${cy - 3} L ${portX + 3} ${cy + 3} M ${portX + 3} ${cy - 3} L ${portX - 3} ${cy + 3}`}
                      stroke="var(--accent-bright)"
                      strokeWidth="1.3"
                    />
                  </g>
                ) : v.state === 'moved' ? (
                  <g>
                    <circle cx={portX} cy={cy} r="5.5" fill="none" stroke="var(--ink-faint)" strokeWidth="1.1" />
                    <path
                      d={`M ${portX - 3} ${cy - 3} L ${portX + 3} ${cy + 3} M ${portX + 3} ${cy - 3} L ${portX - 3} ${cy + 3}`}
                      stroke="var(--ink-faint)"
                      strokeWidth="1.1"
                    />
                  </g>
                ) : (
                  <text
                    x={portX}
                    y={cy + 3.5}
                    textAnchor="middle"
                    fill="var(--ink-secondary)"
                    fontFamily="var(--font-mono)"
                    fontSize="10"
                  >
                    {v.inlineText ?? v.value ?? ''}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      ))}

      {/* Heap outer dashed box */}
      {hasHeap && (
        <g>
          <rect
            x={heapX}
            y={4}
            width={heapBoxW}
            height={heapBottom - 4}
            rx="4"
            fill="var(--bg-surface)"
            stroke="var(--border-strong)"
            strokeDasharray="3 3"
            strokeWidth="1"
          />
          <text
            x={heapX + 8}
            y={20}
            fill="var(--ink-primary)"
            fontFamily="var(--font-sans)"
            fontWeight="700"
            fontSize="11.5"
          >
            Heap
          </text>

          {heapLayouts.map(({ blk, top }) => {
            const isFreed = blk.state === 'freed';
            const cellsX = heapX + 10;
            return (
              <g key={blk.id} opacity={isFreed ? 0.45 : 1}>
                {blk.label && (
                  <text
                    x={cellsX}
                    y={top - 4}
                    fill={isFreed ? 'var(--accent-bright)' : 'var(--ink-muted)'}
                    fontFamily="var(--font-mono)"
                    fontSize="9.5"
                  >
                    {blk.label}
                  </text>
                )}
                {blk.cells.map((cell, cIdx) => {
                  const cx = cellsX + cIdx * CELL_W;
                  return (
                    <g key={cIdx}>
                      <rect
                        x={cx}
                        y={top}
                        width={CELL_W}
                        height={HEAP_BLOCK_H}
                        fill="var(--bg-canvas)"
                        stroke={isFreed ? 'var(--border-hairline)' : 'var(--border-strong)'}
                        strokeDasharray={isFreed ? '2 2' : undefined}
                        strokeWidth="1"
                      />
                      <text
                        x={cx + CELL_W / 2}
                        y={top + HEAP_BLOCK_H / 2 + 4}
                        textAnchor="middle"
                        fill="var(--ink-primary)"
                        fontFamily="var(--font-mono)"
                        fontSize="11"
                      >
                        {cell}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </g>
      )}

      {/* Curved SVG Pointer Arrows */}
      {arrows.map((a, idx) => {
        const dx = Math.max(28, (a.x2 - a.x1) * 0.52);
        const d = `M ${a.x1} ${a.y1} C ${a.x1 + dx} ${a.y1}, ${a.x2 - dx} ${a.y2}, ${a.x2 - 2} ${a.y2}`;
        const stroke = a.faded
          ? 'var(--ink-faint)'
          : a.tone === 'view'
            ? 'var(--info)'
            : 'var(--aqua-arrow)';
        const marker = a.faded
          ? `url(#${fadedMarkerId})`
          : a.tone === 'view'
            ? `url(#${viewMarkerId})`
            : `url(#${activeMarkerId})`;
        return (
          <path
            key={idx}
            d={d}
            fill="none"
            stroke={stroke}
            strokeWidth={a.faded ? 1.25 : 1.65}
            strokeDasharray={a.tone === 'view' ? '4 2' : undefined}
            opacity={a.faded ? 0.5 : 0.95}
            markerEnd={marker}
          />
        );
      })}
    </svg>
  );
};

export const MemoryDiagramWidget: React.FC<{ block: MemoryDiagramBlock }> = ({ block }) => {
  const uid = useId().replace(/:/g, '');
  const [activeIdx, setActiveIdx] = useState(0);
  const [viewAll, setViewAll] = useState(true);
  const [copied, setCopied] = useState(false);

  const lines = block.code.split('\n');
  const activeSnap = block.snapshots[activeIdx] ?? block.snapshots[0];
  const hasError = Boolean(block.compileError || block.snapshots.some((s) => s.tone === 'error'));

  const badgeByLine = new Map<number, { idx: number; badge: string; tone?: string }>();
  block.snapshots.forEach((snap, idx) => {
    badgeByLine.set(snap.line, { idx, badge: snap.badge, tone: snap.tone });
  });

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(block.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt('Copy example', block.code);
    }
  };

  const visibleSnaps = viewAll
    ? block.snapshots.map((snap, idx) => ({ snap, idx }))
    : [{ snap: activeSnap, idx: activeIdx }];

  return (
    <section className="bb-widget bb-aqua-card" aria-label={block.title}>
      <div className="bb-widget-head">
        <div>
          <div className="bb-widget-eyebrow">AQUASCOPE-STYLE STACK &amp; HEAP DIAGRAM</div>
          <div className="bb-widget-title">
            <RichText text={block.title} />
          </div>
          <div className="bb-widget-sub">
            <RichText text={block.subtitle} />
          </div>
        </div>
        <div className="bb-aqua-head-controls">
          <div className="bb-strip-tabs" role="tablist" aria-label="Diagram layout">
            <button
              type="button"
              role="tab"
              aria-selected={viewAll}
              className={`bb-strip-tab ${viewAll ? 'is-active' : ''}`}
              onClick={() => setViewAll(true)}
            >
              COMPARE ALL
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!viewAll}
              className={`bb-strip-tab ${!viewAll ? 'is-active' : ''}`}
              onClick={() => setViewAll(false)}
            >
              STEP FOCUS
            </button>
          </div>
          <button type="button" className="bb-copy-btn" onClick={handleCopy}>
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>

      {/* Annotated Blood Code with inline L1 / L2 / L3 badges + Blood ? emblem */}
      <div className="bb-aqua-code-wrap">
        <BloodQuestionEmblem hasError={hasError} />
        <div className="bb-code-body">
          {lines.map((line, i) => {
            const lineNum = i + 1;
            const marker = badgeByLine.get(lineNum);
            const isSelectedLine = marker?.idx === activeIdx;
            return (
              <div
                key={lineNum}
                className={`bb-code-line ${
                  isSelectedLine && marker?.tone === 'error'
                    ? 'is-error-line'
                    : isSelectedLine
                      ? 'is-focus-line'
                      : ''
                }`}
                onClick={() => marker && setActiveIdx(marker.idx)}
                style={{ cursor: marker ? 'pointer' : 'default' }}
              >
                <span className="bb-line-num">{lineNum}</span>
                <span className="bb-line-text bb-aqua-line">
                  <span>
                    <HighlightedLine line={line} />
                  </span>
                  {marker && (
                    <button
                      type="button"
                      className={`bb-loc-badge ${marker.tone === 'error' ? 'is-error' : ''} ${
                        isSelectedLine ? 'is-selected' : ''
                      }`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveIdx(marker.idx);
                      }}
                    >
                      {marker.badge}
                    </button>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Side-by-side L1 | L2 | L3 Snapshot Strip */}
      <div className={`bb-aqua-strip ${viewAll ? 'is-multi' : 'is-single'}`}>
        {visibleSnaps.map(({ snap, idx }) => {
          const isActive = idx === activeIdx;
          const isErr = snap.tone === 'error';
          return (
            <div
              key={snap.badge}
              className={`bb-aqua-panel ${isActive ? 'is-active' : ''} ${isErr ? 'is-error' : ''}`}
              onClick={() => setActiveIdx(idx)}
            >
              <div className="bb-aqua-panel-head">
                <button
                  type="button"
                  className={`bb-loc-badge ${isErr ? 'is-error' : ''} ${isActive ? 'is-selected' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveIdx(idx);
                  }}
                >
                  {snap.badge}
                </button>
                {isErr && snap.errorBanner && (
                  <span className="bb-aqua-err-inline">
                    {snap.errorBanner.split(':')[0]}
                  </span>
                )}
              </div>
              <div className="bb-aqua-svg-wrap">
                <SnapshotSvg snap={snap} uid={`${uid}-${idx}`} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Active Snapshot Detailed Caption & Diagnostic */}
      <div className="bb-aqua-caption-bar" aria-live="polite">
        <div className="bb-memdiag-banner-row" style={{ marginBottom: activeSnap.errorBanner ? 10 : 0 }}>
          <span className={`bb-loc-badge ${activeSnap.tone === 'error' ? 'is-error' : ''} is-selected`}>
            {activeSnap.badge}
          </span>
          <span style={{ fontSize: '13.5px', color: 'var(--ink-secondary)' }}>
            <RichText text={activeSnap.caption} />
          </span>
        </div>

        {activeSnap.errorBanner && (
          <div className="bb-diagnostic" style={{ margin: 0, borderRadius: '5px' }}>
            <div className="bb-diag-head">
              <AlertTriangleIcon size={13} />
              <span>Compile-Time Refusal at {activeSnap.badge}</span>
            </div>
            <div className="bb-diag-line">{activeSnap.errorBanner}</div>
          </div>
        )}
      </div>
    </section>
  );
};
