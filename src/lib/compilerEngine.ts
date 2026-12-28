import { analyzeBloodSource } from '../core/diagnostics.ts';
import { runBloodWasm } from '../core/wasmRunner.ts';
export type CompilerEngineId = 'wasm' | 'browser-static' | 'local-bridge';

export interface CompilerDiagnostic {
  severity: 'error' | 'warning' | 'info' | 'ok';
  code: string;
  message: string;
  hint?: string;
  line?: number;
}

export interface CompilerResult {
  engine: CompilerEngineId;
  durationMs: number;
  passed: boolean;
  verification: 'wasm' | 'lint' | 'compiler' | 'unavailable';
  diagnostics: CompilerDiagnostic[];
  stdout?: string;
  wasmBytes?: number;
}

export interface BloodCompilerBackend {
  id: CompilerEngineId;
  label: string;
  status: 'ready' | 'optional' | 'roadmap';
  description: string;
  check(code: string): Promise<CompilerResult>;
}

/**
 * Built-in zero-latency static checker for Blood v0.0.25 rules.
 * Runs 100% offline in the browser with no external server.
 */
export function runStaticBloodCheck(code: string): CompilerDiagnostic[] {
  return analyzeBloodSource(code);
}

export const compilerBackends: Record<CompilerEngineId, BloodCompilerBackend> = {
  'browser-static': {
    id: 'browser-static',
    label: 'Browser lint (limited)',
    status: 'ready',
    description: 'Instant offline syntax, effect-order, and lint checker built into the book.',
    async check(code: string): Promise<CompilerResult> {
      const t0 = performance.now();
      const diagnostics = runStaticBloodCheck(code);
      const passed = diagnostics.every((d) => d.severity !== 'error');
      return {
        engine: 'browser-static',
        durationMs: Math.max(1, Math.round(performance.now() - t0)),
        passed,
        verification: 'lint',
        diagnostics,
      };
    },
  },
  'local-bridge': {
    id: 'local-bridge',
    label: 'Local `blood` CLI Bridge (127.0.0.1:4099)',
    status: 'optional',
    description: 'Connects to a local `blood check` / `blood test` companion server when `blood` is installed.',
    async check(code: string): Promise<CompilerResult> {
      const t0 = performance.now();
      try {
        const res = await fetch('http://127.0.0.1:4099/api/check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Blood-Book': 'local-trusted' },
          body: JSON.stringify({ code }),
          signal: AbortSignal.timeout(125000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          passed: boolean;
          diagnostics: CompilerDiagnostic[];
          stdout?: string;
        };
        return {
          engine: 'local-bridge',
          durationMs: Math.max(1, Math.round(performance.now() - t0)),
          passed: data.passed,
          verification: 'compiler',
          diagnostics: data.diagnostics,
          stdout: data.stdout,
        };
      } catch {

        return {
          engine: 'local-bridge',
          durationMs: Math.max(1, Math.round(performance.now() - t0)),
          passed: false,
          verification: 'unavailable',
          diagnostics: [
            {
              severity: 'warning',
              code: 'bridge_offline',
              message:
                'Local `blood` bridge not detected at 127.0.0.1:4099. Start the local companion to run the real compiler.',
            },
          ],
        };
      }
    },
  },
  wasm: {
    id: 'wasm',
    label: 'WebAssembly (in-browser)',
    status: 'ready',
    description: 'Compiles Blood code to WebAssembly bytecode and executes tests and output in-browser.',
    async check(code: string): Promise<CompilerResult> {
      const res = await runBloodWasm(code);
      const totalMs = Math.max(1, Math.round(res.compileMs + res.runMs));
      if (!res.supported) {
        const staticDiags = runStaticBloodCheck(code);
        const passed = staticDiags.every((d) => d.severity !== 'error');
        return {
          engine: 'wasm',
          durationMs: totalMs,
          passed,
          verification: 'lint',
          diagnostics: [
            {
              severity: 'warning',
              code: 'wasm_fallback_lint',
              message: `Wasm sandbox skipped (${res.unsupportedReason}). Ran offline static check instead.`,
            },
            ...staticDiags,
          ],
        };
      }
      if (!res.compiled) {
        return {
          engine: 'wasm',
          durationMs: totalMs,
          passed: false,
          verification: 'wasm',
          diagnostics: res.diagnostics,
        };
      }
      const outLines: string[] = [];
      for (const s of res.stdout) outLines.push(s);
      for (const s of res.stderr) outLines.push(`stderr: ${s}`);
      for (const t of res.tests) {
        outLines.push(t.passed ? `PASS  ${t.name}` : `FAIL  ${t.name} — ${t.error}`);
      }
      if (outLines.length === 0) {
        outLines.push(`wasm ok · ${res.wasmBytes} B · ${res.runMs} ms`);
      }
      const diagnostics: CompilerDiagnostic[] = res.passed
        ? [
            {
              severity: 'ok',
              code: 'wasm_ok',
              message: `Executed in WebAssembly (${res.wasmBytes} B, ${res.runMs} ms).`,
            },
          ]
        : [
            ...res.tests
              .filter((t) => !t.passed)
              .map((t) => ({
                severity: 'error' as const,
                code: 'wasm_assert_failed',
                line: t.line,
                message: `${t.name}: ${t.error}`,
              })),
            ...res.stderr.map((msg) => ({
              severity: 'error' as const,
              code: 'wasm_trap',
              message: msg,
            })),
          ];
      return {
        engine: 'wasm',
        durationMs: totalMs,
        passed: res.passed,
        verification: 'wasm',
        diagnostics,
        stdout: outLines.join('\n'),
        wasmBytes: res.wasmBytes,
      };
    },
  },
};
