import type { Chapter, ContentBlock, StudyChallenge } from '../types/book.ts';
import { createChallengeVerifier, type ChallengeRuleSpec } from '../core/challengeEngine.ts';

export type DeclarativeCheckRule = ChallengeRuleSpec;

export interface DeclarativeChallengeSpec {
  id: string;
  filename: string;
  prompt: string;
  starterCode: string;
  solutionCode: string;
  solutionSnippet?: string;
  note: string;
  passMessage: string;
  rules: DeclarativeCheckRule[];
  hints?: string[];
  tests?: string;
}

export function buildVerifier(spec: DeclarativeChallengeSpec): StudyChallenge['verify'] {
  if (!spec.rules?.length) throw Error('Missing challenge rules');
  return createChallengeVerifier(spec.rules, spec.solutionCode, spec.passMessage);
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/`[^`]*`/g, (m) => m.slice(1, -1))
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function parseAttributes(meta: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /(\w+)="([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(meta)) !== null) {
    attrs[m[1]] = m[2];
  }
  return attrs;
}

export function parseChapterMarkdown(
  raw: string,
  meta: {
    id: string;
    label: string;
    partNumber: string;
    partTitle: string;
    sectionNumber: string;
    sourceFile: string;
  },
  snippets: Record<string, string>
): Chapter {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) throw new Error(meta.id + ': missing frontmatter');
  let body = normalized;
  const fm: Record<string, string> = {};

  if (normalized.startsWith('---\n')) {
    const endIdx = normalized.indexOf('\n---\n', 4);
    if (endIdx !== -1) {
      const fmRaw = normalized.slice(4, endIdx);
      for (const line of fmRaw.split('\n')) {
        const colon = line.indexOf(':');
        if (colon > 0) {
          const k = line.slice(0, colon).trim();
          const v = line.slice(colon + 1).trim().replace(/^["']|["']$/g, '');
          fm[k] = v;
        }
      }
      body = normalized.slice(endIdx + 5);
    }
  }

  if (!fm.title || !fm.subtitle || !fm.readTime) throw Error("Incomplete chapter metadata");
  const lines = body.split('\n');
  const blocks: ContentBlock[] = [];
  const toc: { id: string; label: string }[] = [];
  let challengeSpec: DeclarativeChallengeSpec | null = null;
  let proseBuf: string[] = [];

  const flushProse = () => {
    if (proseBuf.length === 0) return;
    const joined = proseBuf.join('\n').trim();
    if (joined) {
      const paragraphs = joined
        .split(/\n{2,}/)
        .map((p) => p.replace(/\n/g, ' ').trim())
        .filter(Boolean);
      if (paragraphs.length > 0) {
        blocks.push({ type: 'prose', paragraphs });
      }
    }
    proseBuf = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Fenced block
    if (line.startsWith('```')) {
      flushProse();
      const info = line.slice(3).trim();
      const spaceIdx = info.indexOf(' ');
      const kind = spaceIdx === -1 ? info : info.slice(0, spaceIdx);
      const attrStr = spaceIdx === -1 ? '' : info.slice(spaceIdx + 1);
      const attrs = parseAttributes(attrStr);

      const contentLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        contentLines.push(lines[i]);
        i++;
      }
      if (i === lines.length) throw new Error(meta.id + ': unclosed fence');
      if (lines[i]?.trim() !== "```") throw Error("Unclosed fence for " + kind);
      i++; // skip closing ```
      const fenceBody = contentLines.join('\n').trim();

      if (kind === 'blood' || kind === 'terminal') {
        if (attrs.snippet && !Object.hasOwn(snippets, attrs.snippet)) throw new Error(meta.id + ': missing snippet ' + attrs.snippet);
        if (attrs.snippet && (!snippets[attrs.snippet] || fenceBody)) throw Error("Missing or ambiguous snippet " + attrs.snippet);
        const code = attrs.snippet && snippets[attrs.snippet]
          ? snippets[attrs.snippet].trimEnd()
          : fenceBody;
        const isCompileError = attrs.status === 'compile-error';
        blocks.push({
          type: 'code',
          filename: attrs.title ?? (attrs.snippet ? `${attrs.snippet}` : 'src/main.blood'),
          language: kind,
          snippet: attrs.snippet,
          compileError: isCompileError || undefined,
          statusLabel: isCompileError
            ? 'Does not compile'
            : kind === 'blood'
              ? (attrs.snippet ? 'v0.0.25 · snippet' : 'Illustrative code')
              : undefined,
          statusTone: isCompileError ? 'error' : 'info',
          code,
        });
      } else if (kind === 'deep-dive') {
        blocks.push({
          type: 'deep-dive',
          label: attrs.label ?? 'CONCEPT DEEP DIVE',
          title: attrs.title,
          body: fenceBody,
        });
      } else if (kind === 'challenge') {
        if (challengeSpec) throw new Error(meta.id + ': duplicate challenge');
        challengeSpec = JSON.parse(fenceBody) as DeclarativeChallengeSpec;
        if (challengeSpec.solutionSnippet) {
          const name=challengeSpec.solutionSnippet;
          if (challengeSpec.solutionCode || !Object.hasOwn(snippets,name)) throw Error("Missing or ambiguous solution: "+name);
          challengeSpec.solutionCode=snippets[name].trimEnd();
        }
        if (!challengeSpec.solutionCode || !challengeSpec.starterCode || !challengeSpec.prompt) throw Error('Incomplete challenge');
      } else if (kind.startsWith('widget:')) {
        const parsed = JSON.parse(fenceBody) as ContentBlock;
        if (!["code","quiz","bloodscope","memory-layout","memory-diagram","effect-stack","compare-tabs","state-machine","derive-explorer"].includes(parsed.type) || parsed.type !== kind.slice(7)) throw Error("Invalid widget " + kind);
        blocks.push(parsed);
      } else throw Error("Unknown fence " + kind);
      continue;
    }

    // Headings
    const hMatch = /^(#{2,3})\s+(.+?)(?:\s+\{#([a-z0-9-]+)\})?$/.exec(line);
    if (hMatch) {
      flushProse();
      const level = hMatch[1].length as 2 | 3;
      const title = hMatch[2].trim();
      const id = hMatch[3] ?? slugify(title);
      if (!id || blocks.some(b => b.type === 'heading' && b.id === id)) throw new Error(meta.id + ': duplicate heading ' + id);
      blocks.push({ type: 'heading', id, title, level });
      if (level === 2) {
        toc.push({ id, label: title });
      }
      i++;
      continue;
    }

    // Unordered or ordered Markdown list
    if (/^(\s*[-*]\s+|\s*\d+\.\s+)/.test(line)) {
      flushProse();
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      const itemRe = ordered ? /^\s*\d+\.\s+(.*)$/ : /^\s*[-*]\s+(.*)$/;
      while (i < lines.length && itemRe.test(lines[i])) {
        const m = itemRe.exec(lines[i]);
        if (m) items.push(m[1].trim());
        i++;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // Markdown table
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\|\s*[-:]+/.test(lines[i + 1].trim())) {
      flushProse();
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\||\|$/g, '')
          .split(/(?<!\\)\|(?=(?:[^`]*`[^`]*`)*[^`]*$)/)
          .map((c) => c.trim().replace(/\\\|/g, '|'));
      const headers = parseRow(line);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    proseBuf.push(line);
    i++;
  }

  flushProse();

  if (!challengeSpec) throw Error("Missing chapter challenge");
  const challenge: StudyChallenge = { ...challengeSpec, verify: buildVerifier(challengeSpec) };

  return {
    id: meta.id,
    label: meta.label,
    partNumber: meta.partNumber,
    partTitle: meta.partTitle,
    sectionNumber: meta.sectionNumber,
    sourceFile: meta.sourceFile,
    title: fm.title ?? meta.id,
    subtitle: fm.subtitle ?? '',
    readTime: fm.readTime ?? '8 MIN READ',
    toc,
    blocks,
    challenge,
  };
}
