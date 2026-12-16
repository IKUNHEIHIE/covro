export interface TextTarget {
  kind: 'memory' | 'draft';
  projectId: string | null;
  threadId?: string;
}
export interface WorkspaceText {
  revision: number;
  text: string;
  enabled: boolean;
  updatedAt: number;
}
export interface ModelStats {
  model: string | null;
  turns: number;
  completed: number;
  failed: number;
  interrupted: number;
  durationMs: number;
  durationReports: number;
  totalTokens: number;
  tokenReports: number;
  outputTokens: number;
  outputReports: number;
}
