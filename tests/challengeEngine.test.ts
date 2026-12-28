import { describe, expect, it } from 'vitest';
import {
  canonicalizeBlood,
  createChallengeVerifier,
  evaluateChallengeRule,
} from '../src/core/challengeEngine';

describe('Modular challenge engine', () => {
  it('canonicalizes whitespace and comments while preserving string literals', () => {
    const a = 'let s = "hello  world" // note\n\nassert s == s';
    const b = '  let   s="hello  world"\n  assert s==s  ';
    expect(canonicalizeBlood(a)).toBe(canonicalizeBlood(b));
  });

  it('supports must_contain, must_not_contain, regex_match, and lint_clean', () => {
    const verify = createChallengeVerifier(
      [
        { kind: 'lint_clean', message: 'Fix Blood syntax issues first.' },
        { kind: 'must_contain', pattern: 'door is .Open', message: 'Use `door is .Open`.' },
        { kind: 'must_not_contain', pattern: 'match door', message: 'Remove the verbose `match`.' },
        { kind: 'regex_match', pattern: '^pub fn can_enter', message: 'Keep `pub fn can_enter`.' },
      ],
      'pub fn can_enter(door: Door) -> bool { door is .Open }',
      'Great job!'
    );

    expect(verify('pub fn can_enter(door: Door) -> bool { door is .Open }').pass).toBe(true);
    expect(verify('pub fn can_enter(door: Door) -> bool { let mut x = 1; door is .Open }').pass).toBe(false);
    expect(verify('pub fn can_enter(door: Door) -> bool { match door { .Open => true, _ => false } }').pass).toBe(false);
  });

  it('reports statement-level diff details when match_solution fails', () => {
    const res = evaluateChallengeRule(
      { kind: 'match_solution', message: 'Check line 2.' },
      'let a = 1\nassert a == 2',
      'let a = 1\nassert a == 1'
    );
    expect(res.pass).toBe(false);
    expect(res.details?.[0]).toContain('statement 2');
  });

  it('supports order_before, must_match, and must_not_match rules', () => {
    const verify = createChallengeVerifier(
      [
        { kind: 'order_before', first: '-> Vec<Order>', second: 'needs { sql.Db }', message: 'Return type first.' },
        { kind: 'must_match', pattern: 'fails\\s*\\{\\s*sql\\.Error\\s*\\}', message: 'Declare fails { sql.Error }.' },
        { kind: 'must_not_match', pattern: '\\blet\\s+mut\\b', message: 'No let mut.' },
      ],
      'pub fn f() -> Vec<Order> needs { sql.Db } fails { sql.Error }',
      'Valid!'
    );

    expect(verify('pub fn f() -> Vec<Order> needs { sql.Db } fails { sql.Error }').pass).toBe(true);
    expect(verify('pub fn f() needs { sql.Db } -> Vec<Order> fails { sql.Error }').pass).toBe(false);
  });

  it('rejects unknown rule kinds eagerly', () => {
    expect(() =>
      createChallengeVerifier(
        [{ kind: 'bogus' as never, message: 'nope' }],
        'let x = 1',
        'ok'
      )
    ).toThrow(/Invalid challenge rule/);
  });
});
