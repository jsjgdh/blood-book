import { describe, expect, it } from 'vitest';
import {
  analyzeBloodSource,
  formatDiagnosticsCli,
  hasErrors,
  stripStringsAndComments,
} from '../src/core/diagnostics';

describe('Blood static diagnostics engine', () => {
  it('flags empty input as an error', () => {
    const diags = analyzeBloodSource('   \n  ');
    expect(hasErrors(diags)).toBe(true);
    expect(diags[0].code).toBe('empty');
  });

  it('passes valid Blood v0.0.25 code with zero errors', () => {
    const code = [
      'namespace demo',
      '',
      '@derive(Copy, Eq)',
      'pub struct Point { pub x: u64, pub y: u64 }',
      '',
      'pub fn add(a: u64, b: u64) -> u64 {',
      '    let sum = a + b',
      '    sum',
      '}',
      '',
      'test "adds numbers" {',
      '    assert add(2, 3) == 5',
      '}',
    ].join('\n');
    const diags = analyzeBloodSource(code);
    expect(hasErrors(diags)).toBe(false);
    expect(diags).toHaveLength(1);
    expect(diags[0].severity).toBe('ok');
  });

  it.each([
    ['let mut x = 1', 'unexpected_let_mut'],
    ['/* block comment */', 'block_comment_refused'],
    ['Option::Some(1)', 'rust_path_separator'],
    ['copy struct Point { x: u64 }', 'legacy_copy_struct'],
    ['fn read() needs { Fs } -> str { "" }', 'effect_clause_order'],
    ['recur(i + 1)', 'legacy_recur'],
    ['let n = x as u64', 'forbidden_as_cast'],
    ['fn greet(name: String) -> String { name }', 'unknown_string_type'],
    ['let x = Some(5)', 'bare_option_or_result_variant'],
    ['let y = Ok(1)', 'bare_option_or_result_variant'],
    ['impl std.Clone for Point {}', 'structural_trait_impl'],
    ['@derive(Copy, Clone) struct P { x: u64 }', 'derive_clone_redundant'],
    ['for x in items.iter() {}', 'unsupported_iter_method'],
  ] as const)('detects error rule %s -> %s', (snippet, expectedCode) => {
    const diags = analyzeBloodSource(snippet);
    expect(hasErrors(diags)).toBe(true);
    expect(diags.some((d) => d.code === expectedCode && d.severity === 'error')).toBe(true);
  });

  it.each([
    ['let x = 5;', 'trailing_semicolon'],
    ['catch { _ => () }', 'SilentCatch'],
    ['println!("hi")', 'rust_println_macro'],
  ] as const)('detects warning rule %s -> %s', (snippet, expectedCode) => {
    const diags = analyzeBloodSource(snippet);
    expect(hasErrors(diags)).toBe(false);
    expect(diags.some((d) => d.code === expectedCode && d.severity === 'warning')).toBe(true);
  });

  it('ignores forbidden syntax inside comments and string literals', () => {
    const code = [
      '// let mut x = Some(1) as u64;',
      'let msg = "Option::Some(1) /* not a comment */ String"',
    ].join('\n');
    expect(stripStringsAndComments('// let mut x = 1')).not.toContain('let mut');
    const diags = analyzeBloodSource(code);
    expect(hasErrors(diags)).toBe(false);
  });

  it('formats CLI diagnostics with file, line, and help hint', () => {
    const diags = analyzeBloodSource('let x = 1\nlet mut y = 2');
    const text = formatDiagnosticsCli('demo.blood', diags);
    expect(text).toContain('error[unexpected_let_mut]');
    expect(text).toContain('--> demo.blood:2');
    expect(text).toContain('= help:');
    expect(text).toContain('failed  demo.blood (1 error, 0 warnings)');
  });
});
