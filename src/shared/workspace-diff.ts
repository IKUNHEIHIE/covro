import type { FileChange } from './types.js';

export interface WorkspaceDiff {
  cwd: string;
  readAt: number;
  staged: string;
  unstaged: string;
  untracked: FileChange[];
  truncated: boolean;
  repository: {
    branch: string | null;
    branches: Array<{ name: string; commit: string }>;
    commits: Array<{ id: string; shortId: string; date: string; subject: string }>;
  };
}
