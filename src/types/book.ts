export type ViewMode = 'home' | 'docs' | 'terminal' | 'playground' | 'errors' | 'index' | 'glossary' | 'roadmap';
export type ReadingMode = 'study' | 'reading';
export type LearningPathId = 'beginner' | 'python' | 'go' | 'rust';

export interface TimelineNode {
  label: string;
  edge?: string;
  status?: 'ok' | 'active' | 'error' | 'muted';
  altBranch?: {
    edge: string;
    label: string;
  };
  caption?: string;
}

export interface CodeDiagnostic {
  afterLine: number;
  code: string;
  title: string;
  lines: string[];
  severity?: 'error' | 'warning';
}

export interface CodeExampleBlock {
  type: 'code';
  filename: string;
  statusLabel?: string;
  statusTone?: 'ok' | 'error' | 'info';
  code: string;
  language?: 'blood' | 'terminal';
  snippet?: string;
  compileError?: boolean;
  diagnostic?: CodeDiagnostic;
  timelineTitle?: string;
  timeline?: TimelineNode[];
}

export interface ProseBlock {
  type: 'prose';
  paragraphs: string[];
}

export interface HeadingBlock {
  type: 'heading';
  id: string;
  title: string;
  level?: 2 | 3;
}

export interface DeepDiveBlock {
  type: 'deep-dive';
  label: string;
  title?: string;
  body: string;
}

export interface CompareTabsBlock {
  type: 'compare-tabs';
  title: string;
  tabs: {
    id: string;
    label: string;
    summary: string;
    otherLangLabel: string;
    otherCode: string;
    bloodCode: string;
  }[];
}

export interface PermissionStep {
  line: number;
  code: string;
  explanation: string;
  places: {
    name: string;
    r: 'yes' | 'no' | 'lost';
    w: 'yes' | 'no' | 'lost';
    o: 'yes' | 'no' | 'lost';
    note?: string;
  }[];
  error?: string;
}

export interface BloodScopeBlock {
  type: 'bloodscope';
  title: string;
  subtitle: string;
  steps: PermissionStep[];
}

export interface EffectStackBlock {
  type: 'effect-stack';
  title: string;
  subtitle: string;
  fnSignature: string;
  modes: {
    id: string;
    label: string;
    provideCode: string;
    layers: {
      service: string;
      provider: string;
      behavior: string;
      tone: 'live' | 'test' | 'fault';
    }[];
    outcome: string;
  }[];
}

export interface MemoryLayoutBlock {
  type: 'memory-layout';
  title: string;
  subtitle: string;
  items: {
    typeName: string;
    sizeBytes: number;
    maxBytes: number;
    note: string;
    segments: {
      label: string;
      bytes: number;
      tone: 'accent' | 'solid' | 'niche' | 'muted';
    }[];
  }[];
}

export interface TableBlock {
  type: 'table';
  caption?: string;
  headers: string[];
  rows: string[][];
}

export interface QuizQuestion {
  id: string;
  kind: 'compile' | 'concept' | 'trace';
  prompt: string;
  code?: string;
  options: {
    id: string;
    label: string;
    detail?: string;
  }[];
  correctId: string;
  explanation: string;
}

export interface QuizBlock {
  type: 'quiz';
  title: string;
  subtitle: string;
  questions: QuizQuestion[];
}

export interface ListBlock {
  type: 'list';
  ordered: boolean;
  items: string[];
}

export interface MemoryDiagramFrameVar {
  name: string;
  value?: string;
  state: 'owned' | 'moved' | 'borrowed' | 'view' | 'mut' | 'error';
  pointsTo?: string;
  faded?: boolean;
  inlineText?: string;
}

export interface MemoryDiagramFrame {
  name: string;
  vars: MemoryDiagramFrameVar[];
}

export interface MemoryDiagramHeapBlock {
  id: string;
  label?: string;
  cells: string[];
  state?: 'live' | 'freed' | 'inline';
}

export interface MemoryDiagramSnapshot {
  badge: string;
  line: number;
  tone?: 'normal' | 'error' | 'ok';
  caption: string;
  errorBanner?: string;
  stack: MemoryDiagramFrame[];
  heap: MemoryDiagramHeapBlock[];
}

export interface MemoryDiagramBlock {
  type: 'memory-diagram';
  title: string;
  subtitle: string;
  code: string;
  compileError?: boolean;
  snapshots: MemoryDiagramSnapshot[];
}

export interface StateMachineStep {
  step: number;
  action: string;
  stateSummary: string;
  doors?: { name: string; status: 'open' | 'closed' | 'locked' | 'active' | 'error' }[];
  badge?: string;
  violation?: string;
  explanation: string;
}

export interface StateMachineMode {
  id: 'bug' | 'fixed';
  label: string;
  code: string;
  verdictBadge: string;
  verdictTone: 'error' | 'ok';
  verdictText: string;
  steps: StateMachineStep[];
}

export interface StateMachineBlock {
  type: 'state-machine';
  title: string;
  subtitle: string;
  modes: StateMachineMode[];
}

export interface DeriveExplorerTab {
  id: string;
  label: string;
  caption: string;
  attribute: string;
  bloodCode: string;
  generatedLabel: string;
  generatedOutput: string;
  toggleLabel?: string;
  toggledBloodCode?: string;
  toggledOutput?: string;
}

export interface DeriveExplorerBlock {
  type: 'derive-explorer';
  title: string;
  subtitle: string;
  tabs: DeriveExplorerTab[];
}

export type ContentBlock =
  | HeadingBlock
  | ProseBlock
  | ListBlock
  | CodeExampleBlock
  | DeepDiveBlock
  | CompareTabsBlock
  | BloodScopeBlock
  | EffectStackBlock
  | MemoryLayoutBlock
  | MemoryDiagramBlock
  | StateMachineBlock
  | DeriveExplorerBlock
  | TableBlock
  | QuizBlock;

export interface StudyChallenge {
  id: string;
  prompt: string;
  filename: string;
  starterCode: string;
  solutionCode: string;
  solutionSnippet?: string;
  note: string;
  hints?: string[];
  tests?: string;
  verify: (code: string) => { pass: boolean; message: string; details?: string[] };
}

export interface Chapter {
  id: string;
  label: string;
  partNumber: string;
  partTitle: string;
  sectionNumber: string;
  sourceFile: string;
  title: string;
  subtitle: string;
  readTime: string;
  toc: { id: string; label: string }[];
  blocks: ContentBlock[];
  challenge: StudyChallenge;
}

export interface GlossaryTerm {
  term: string;
  category: 'Ownership' | 'Effects' | 'Verification' | 'Syntax' | 'Concurrency' | 'Toolchain';
  short: string;
  detail: string;
  chapterId: string;
  code?: string;
}
