import { analyzeBloodSource } from '../core/diagnostics.ts';
export type CompilerEngineId = 'browser-static' | 'local-bridge' | 'wasm-planned';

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
  verification: 'lint' | 'compiler' | 'unavailable';
  diagnostics: CompilerDiagnostic[];
  stdout?: string;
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
  'wasm-planned': {
    id: 'wasm-planned',
    label: 'Blood WebAssembly Sandbox (Roadmap)',
    status: 'roadmap',
    description: 'Planned in-browser `blood` compiler + VM execution via wasm32 with real `blood test --engine vm`.',
    async check(_code: string): Promise<CompilerResult> {

      return {
        engine: 'wasm-planned',
        durationMs: 1,
        passed: false,
          verification: 'unavailable',
        diagnostics: [
          {
            severity: 'warning',
            code: 'wasm_roadmap',
            message:
              'Blood Wasm compiler is on the Phase 3 roadmap. No compilation was performed.',
          },
        ],
      };
    },
  },
};
