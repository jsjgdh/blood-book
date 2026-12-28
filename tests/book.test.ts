import { describe, expect, it } from 'vitest';
import { chapters as allChapters, snippetMap as snippets, glossaryTerms as glossary } from '../src/lib/bookData';
import { runStaticBloodCheck } from '../src/lib/compilerEngine';

describe('Shared Blood Book parser and curriculum integrity', () => {
  it('parses all registered chapters cleanly with non-empty titles, TOC, and blocks', () => {
    expect(allChapters.length).toBeGreaterThan(0);
    for (const ch of allChapters) {
      expect(ch.title.length).toBeGreaterThan(2);
      expect(ch.blocks.length).toBeGreaterThan(2);
      expect(ch.toc.length).toBeGreaterThan(0);
    }
  });

  it('rejects empty submissions, comment-only cheats, and starterCode on every challenge, and accepts solutionCode', () => {
    for (const ch of allChapters) {
      expect(ch.challenge.verify('').pass, `${ch.id} should reject empty`).toBe(false);
      expect(
        ch.challenge.verify(`// ${ch.challenge.solutionCode.replace(/\n/g, '\n// ')}`).pass,
        `${ch.id} should reject commented-out solution`
      ).toBe(false);
      expect(
        ch.challenge.verify(ch.challenge.starterCode).pass,
        `${ch.id} starterCode should fail`
      ).toBe(false);
      expect(
        ch.challenge.verify(ch.challenge.solutionCode).pass,
        `${ch.id} solutionCode should pass`
      ).toBe(true);
    }
  });

  it('ensures every glossary term points to an existing chapter ID', () => {
    const ids = new Set(allChapters.map((c) => c.id));
    for (const term of glossary) {
      expect(ids.has(term.chapterId), `Unknown chapterId ${term.chapterId} for ${term.term}`).toBe(true);
    }
  });

  it('catches Blood v0.0.25 syntax mistakes in the static checker', () => {
    const bad = runStaticBloodCheck('let mut x = 1\n/* comment */\nfn f() needs { A } -> u64 {}');
    const codes = bad.map((d) => d.code);
    expect(codes).toContain('unexpected_let_mut');
    expect(codes).toContain('block_comment_refused');
    expect(codes).toContain('effect_clause_order');

    const good = runStaticBloodCheck(snippets['longer.blood']);
    expect(good.every((d) => d.severity === 'ok')).toBe(true);
  });
});
