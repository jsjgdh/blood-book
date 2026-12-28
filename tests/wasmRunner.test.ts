import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runBloodWasm } from '../src/core/wasmRunner';

const snippet = (name: string) =>
  readFileSync(resolve(import.meta.dirname, '../content/snippets', name), 'utf8');

describe('Blood WebAssembly compiler & runner', () => {
  it('compiles and passes bindings_mutability.blood with mut ref parameter in Wasm', async () => {
    const res = await runBloodWasm(snippet('bindings_mutability.blood'));
    expect(res.supported).toBe(true);
    expect(res.compiled).toBe(true);
    expect(res.passed).toBe(true);
    expect(res.wasmBytes).toBeGreaterThan(80);
    expect(res.tests).toEqual([{ name: 'remember the old count', passed: true }]);
  });

  it('catches real assertion failure when bindings_mutability.blood is edited', async () => {
    const edited = snippet('bindings_mutability.blood').replace('let beds: u64 = 3', 'let beds: u64 = 4');
    const res = await runBloodWasm(edited);
    expect(res.supported).toBe(true);
    expect(res.compiled).toBe(true);
    expect(res.passed).toBe(false);
    expect(res.tests[0].passed).toBe(false);
    expect(res.tests[0].error).toContain('7');
    expect(res.tests[0].error).toContain('6');
  });

  it('runs welcome.blood, hello.blood, lesson_loops.blood, lesson_methods.blood, lesson_enums.blood, decisions.blood', async () => {
    for (const file of [
      'welcome.blood',
      'hello.blood',
      'lesson_loops.blood',
      'lesson_methods.blood',
      'lesson_enums.blood',
      'decisions.blood',
    ]) {
      const res = await runBloodWasm(snippet(file));
      expect(res.supported, file).toBe(true);
      expect(res.compiled, file).toBe(true);
      expect(res.passed, file).toBe(true);
      expect(res.tests.length, file).toBeGreaterThan(0);
    }
  });

  it('captures real stdout from main() via Wasm host import', async () => {
    const res = await runBloodWasm(snippet('hello.blood'));
    expect(res.stdout).toEqual(['Hello, Ada!']);
  });

  it('traps cleanly on division by zero in Wasm', async () => {
    const res = await runBloodWasm(`
namespace divzero
test "zero" {
    let x: u64 = 10 / 0
    assert x == 0
}
`);
    expect(res.compiled).toBe(true);
    expect(res.passed).toBe(false);
    expect(res.tests[0].error).toContain('division by zero');
  });

  it('rejects invalid Blood syntax before Wasm compilation', async () => {
    const res = await runBloodWasm('namespace bad\ntest "x" { let mut a = 1 }');
    expect(res.compiled).toBe(false);
    expect(res.passed).toBe(false);
    expect(res.diagnostics.some((d) => d.code === 'unexpected_let_mut')).toBe(true);
  });

  it('honestly reports unsupported host/FFI constructs instead of faking execution', async () => {
    const res = await runBloodWasm(`
namespace ffi_demo
extern service C { fn puts(s: str) = "puts" }
`);
    expect(res.supported).toBe(false);
    expect(res.unsupportedReason).toContain('extern');
  });
});
