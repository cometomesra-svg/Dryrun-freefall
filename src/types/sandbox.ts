export type TargetOS = 'linux' | 'macos';
export type TargetLang = 'rust' | 'go' | 'python';

export type WorkspaceTab = 'sandbox' | 'architecture' | 'isolation' | 'codebase';

export interface VirtualFile {
  path: string;
  content: string;
  mode: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface UpperEntry {
  path: string;
  kind: 'write' | 'whiteout';
  content?: string;
  mode?: string;
  createdInSession: boolean;
  timestamp: string;
}

export interface QueuedNetworkAction {
  id: string;
  kind: 'http' | 'git';
  method: 'POST' | 'PUT' | 'DELETE' | 'GIT_PUSH';
  target: string;
  payload: string;
  simulatedResponse: string;
  timestamp: string;
  status: 'queued' | 'replayed' | 'discarded';
}

export interface TerminalEntry {
  id: string;
  stream: 'cmd' | 'stdout' | 'stderr' | 'proxy' | 'cow';
  text: string;
  timestamp: string;
}

export interface DiffLine {
  type: 'context' | 'add' | 'remove';
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface NetDiffItem {
  id: string;
  path: string;
  changeType: 'added' | 'modified' | 'deleted';
  diffLines: DiffLine[];
  additions: number;
  deletions: number;
}

export interface NetDiffSummary {
  items: NetDiffItem[];
  cancelledTransientPaths: string[];
}

export interface SandboxState {
  lowerdir: Record<string, VirtualFile>;
  upperdir: Record<string, UpperEntry>;
  /** Tracks paths newly created inside this session so create+delete cancels out cleanly */
  sessionCreatedPaths: string[];
  networkQueue: QueuedNetworkAction[];
  terminal: TerminalEntry[];
  sessionStatus: 'idle' | 'running' | 'review' | 'committed' | 'discarded';
  activeCommand: string;
}

export interface ScenarioStep {
  delayMs: number;
  terminal?: { stream: TerminalEntry['stream']; text: string };
  fsOp?:
    | { type: 'write'; path: string; content: string; mode?: string }
    | { type: 'delete'; path: string }
    | { type: 'read'; path: string };
  networkOp?: {
    kind: 'http' | 'git';
    method: QueuedNetworkAction['method'];
    target: string;
    payload: string;
  };
}

export interface AgentScenario {
  id: string;
  name: string;
  command: string;
  summary: string;
  highlights: string[];
  steps: ScenarioStep[];
}

export interface BlueprintFile {
  path: string;
  language: string;
  description: string;
  content: string;
}

export interface IsolationEdgeCase {
  title: string;
  risk: string;
  mechanism: string;
  mitigation: string;
}
