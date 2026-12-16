import { eq, sql, isNull, and, gte } from 'drizzle-orm';
import type { AppDatabase } from './index.js';
import { workspaceTexts, modelRuns } from './schema.js';
import type { Logger } from '../../logging/logger.js';
import type { TurnView, ThreadView } from '../../shared/types.js';
import type { ModelStats, WorkspaceText } from '../../shared/workspace-tools.js';
import { AppError } from '../../shared/errors.js';

export class WorkspaceTools {
  constructor(
    private db: AppDatabase,
    private logger: Logger,
  ) {}
  read(scope: string): WorkspaceText {
    const row = this.db.select().from(workspaceTexts).where(eq(workspaceTexts.scope, scope)).get();
    return {
      text: row?.body ?? '',
      revision: row?.revision ?? 0,
      enabled: row?.enabled ?? false,
      updatedAt: row?.updatedAt ?? 0,
    };
  }
  save(
    scope: string,
    kind: 'memory' | 'draft',
    input: { text: string; revision: number; enabled?: boolean },
  ) {
    const row = {
      scope,
      revision: input.revision + 1,
      body: input.text,
      enabled: kind === 'memory' && !!input.text.trim() && !!input.enabled,
      updatedAt: Date.now(),
    };
    const result =
      input.revision === 0
        ? this.db.insert(workspaceTexts).values(row).onConflictDoNothing().run()
        : this.db
            .update(workspaceTexts)
            .set(row)
            .where(
              and(eq(workspaceTexts.scope, scope), eq(workspaceTexts.revision, input.revision)),
            )
            .run();
    if (!result.changes) {
      this.logger.warn('workspace.text_conflict', { kind });
      throw new AppError('WORKSPACE_CONFLICT', 'Another device updated the text', 409);
    }
    this.logger.info('workspace.text_saved', { kind, state: row.body ? 'saved' : 'cleared' });
    return this.read(scope);
  }
  record(thread: ThreadView, turn: TurnView) {
    const usage = thread.tokenUsage;
    const model = usage?.turnId === turn.id ? usage.model : thread.runtimeSettings?.model;
    const valid = (v?: number) => (v !== undefined && Number.isSafeInteger(v) && v >= 0 ? v : null);
    this.db
      .insert(modelRuns)
      .values({
        threadId: thread.id,
        projectId: thread.projectId,
        turnId: turn.id,
        model: model ?? null,
        status: turn.status,
        durationMs: valid(turn.durationMs),
        totalTokens: valid(turn.totalTokens),
        outputTokens: valid(turn.outputTokens),
        finishedAt: Date.now(),
      })
      .onConflictDoNothing()
      .run();
  }
  metrics(projectId: string | null, since: number): ModelStats[] {
    const m = modelRuns;
    return this.db
      .select({
        model: m.model,
        turns: sql<number>`count(*)`,
        completed: sql<number>`sum(${m.status}='completed')`,
        failed: sql<number>`sum(${m.status}='failed')`,
        interrupted: sql<number>`sum(${m.status}='interrupted')`,
        durationMs: sql<number>`coalesce(sum(${m.durationMs}),0)`,
        durationReports: sql<number>`count(${m.durationMs})`,
        totalTokens: sql<number>`coalesce(sum(${m.totalTokens}),0)`,
        tokenReports: sql<number>`count(${m.totalTokens})`,
        outputTokens: sql<number>`coalesce(sum(${m.outputTokens}),0)`,
        outputReports: sql<number>`count(${m.outputTokens})`,
      })
      .from(m)
      .where(
        and(
          projectId === null ? isNull(m.projectId) : eq(m.projectId, projectId),
          gte(m.finishedAt, since),
        ),
      )
      .groupBy(m.model)
      .all();
  }
}
