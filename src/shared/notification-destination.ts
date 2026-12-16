import type { AttentionTarget } from './types.js';

export interface NotificationDestination {
  threadId: string;
  projectId: string;
  target?: AttentionTarget;
}
