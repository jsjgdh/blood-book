import { tokenizeBloodLine } from '../utils/bloodHighlight.ts';
import { analyzeBloodSource, hasErrors, type BloodDiagnostic } from './diagnostics.ts';

export type ChallengeRuleKind =
  | 'match_solution'
  | 'must_match'
  | 'must_not_match'
  | 'must_contain'
  | 'must_not_contain'
  | 'order_before'
  | 'lint_clean'
  | 'regex_match';

export interface ChallengeRuleSpec {
  kind: ChallengeRuleKind;
  pattern?: string;
  first?: string;
  second?: string;
  message: string;
}

export interface ChallengeVerdict {
  pass: boolean;
  message: string;
  details?: string[];
  diagnostics?: BloodDiagnostic[];
}

/**
 * Strip comments from Blood source while preserving string literals and newlines.
 */
export function stripCommentsPreserveCode(code: string): string {
  return code
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) =>
      tokenizeBloodLine(line)
        .filter((t) => t.type !== 'comment')
        .map((t) => t.text)
        .join('')
    )
    .join('\n')
    .trim();
}

/**
 * Canonicalize Blood code for edit-matching:
 * - ignores blank lines, indentation, and comments
 * - preserves string literal contents and statement boundaries
 * - normalizes token spacing outside strings
 */
export function canonicalizeBlood(code: string): string {
  return code
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      const tokens = tokenizeBloodLine(line)
        .filter((t) => t.type !== 'comment')
        .map((t) => (t.type === 'str' ? t.text : t.text.trim()))
        .filter(Boolean);
      return tokens.join(' ');
    })
    .filter(Boolean)
    .join('\n');
}

/**
 * Evaluate a single rule against the learner's submitted code.
 */
export function evaluateChallengeRule(
  rule: ChallengeRuleSpec,
  submitted: string,
  solutionCode: string
): ChallengeVerdict {
  const activeCode = stripCommentsPreserveCode(submitted);

  switch (rule.kind) {
    case 'match_solution': {
      const expected = canonicalizeBlood(solutionCode);
      const actual = canonicalizeBlood(submitted);
      if (actual === expected) {
        return { pass: true, message: 'Matches reference solution.' };
      }
      const expLines = expected.split('\n');
      const actLines = actual.split('\n');
      const details: string[] = [];
      if (actLines.length !== expLines.length) {
        details.push(`Expected ${expLines.length} non-empty statement line(s), found ${actLines.length}.`);
      } else {
        const diffIdx = expLines.findIndex((l, i) => l !== actLines[i]);
        if (diffIdx >= 0) {
          details.push(`First difference on statement ${diffIdx + 1}.`);
        }
      }
      return { pass: false, message: rule.message, details };
    }

    case 'must_match':
    case 'regex_match': {
      if (!rule.pattern) throw new Error(`${rule.kind} rule requires a pattern`);
      const re = new RegExp(rule.pattern, 'm');
      const ok = re.test(activeCode);
      return ok ? { pass: true, message: 'Pattern matched.' } : { pass: false, message: rule.message };
    }

    case 'must_not_match': {
      if (!rule.pattern) throw new Error('must_not_match rule requires a pattern');
      const re = new RegExp(rule.pattern, 'm');
      const ok = !re.test(activeCode);
      return ok ? { pass: true, message: 'Forbidden pattern absent.' } : { pass: false, message: rule.message };
    }

    case 'must_contain': {
      if (!rule.pattern) throw new Error('must_contain rule requires a pattern');
      const ok = activeCode.includes(rule.pattern);
      return ok
        ? { pass: true, message: 'Required pattern present.' }
        : { pass: false, message: rule.message, details: [`Missing: \`${rule.pattern}\``] };
    }

    case 'must_not_contain': {
      if (!rule.pattern) throw new Error('must_not_contain rule requires a pattern');
      const ok = !activeCode.includes(rule.pattern);
      return ok
        ? { pass: true, message: 'Forbidden pattern absent.' }
        : { pass: false, message: rule.message, details: [`Still contains: \`${rule.pattern}\``] };
    }

    case 'order_before': {
      if (!rule.first || !rule.second) {
        throw new Error('order_before rule requires both first and second tokens');
      }
      const a = activeCode.indexOf(rule.first);
      const b = activeCode.indexOf(rule.second);
      const ok = a !== -1 && b !== -1 && a < b;
      return ok
        ? { pass: true, message: 'Order constraint satisfied.' }
        : {
            pass: false,
            message: rule.message,
            details: [`Expected \`${rule.first}\` before \`${rule.second}\`.`],
          };
    }

    case 'lint_clean': {
      const diags = analyzeBloodSource(submitted);
      if (!hasErrors(diags)) {
        return { pass: true, message: 'No static lint errors.', diagnostics: diags };
      }
      const firstErr = diags.find((d) => d.severity === 'error');
      return {
        pass: false,
        message: firstErr ? `${rule.message} (${firstErr.message})` : rule.message,
        diagnostics: diags,
      };
    }

    default:
      throw new Error(`Invalid challenge rule: ${(rule as { kind: string }).kind}`);
  }
}

const VALID_RULE_KINDS = new Set<ChallengeRuleKind>([
  'match_solution',
  'must_match',
  'must_not_match',
  'must_contain',
  'must_not_contain',
  'order_before',
  'lint_clean',
  'regex_match',
]);

/**
 * Build a reusable verifier function for a chapter exercise.
 * Always attaches static Blood diagnostics when errors exist so learners get immediate feedback.
 */
export function createChallengeVerifier(
  rules: readonly ChallengeRuleSpec[],
  solutionCode: string,
  passMessage: string
): (submitted: string) => ChallengeVerdict {
  if (!rules?.length) {
    throw new Error('Missing challenge rules');
  }
  for (const r of rules) {
    if (!VALID_RULE_KINDS.has(r.kind)) {
      throw new Error(`Invalid challenge rule: ${r.kind}`);
    }
  }

  return (submitted: string): ChallengeVerdict => {
    const activeCode = stripCommentsPreserveCode(submitted);
    if (!activeCode) {
      return { pass: false, message: 'Write or edit the Blood code before checking.' };
    }
    const diags = analyzeBloodSource(submitted).filter((d) => d.severity === 'error' || d.severity === 'warning');
    for (const rule of rules) {
      const verdict = evaluateChallengeRule(rule, submitted, solutionCode);
      if (!verdict.pass) {
        return {
          ...verdict,
          diagnostics: diags.length ? diags : verdict.diagnostics,
        };
      }
    }
    return {
      pass: true,
      message: passMessage,
      diagnostics: diags.length ? diags : undefined,
    };
  };
}
