import type { Job, PrismaClient } from '@prisma/client';

export type JobHandler = (job: Job, prisma: PrismaClient) => Promise<void>;

/** Exponential backoff (ms) bounded so retries never run away. */
function backoffMs(attempt: number): number {
  return Math.min(30_000, 500 * 2 ** attempt);
}

/**
 * A durable, in-process background job runner backed by the Job table. Jobs are persisted
 * (survive across a drain), retried with bounded exponential backoff, and moved to a `dead`
 * (dead-letter) state after `maxAttempts` so failures are inspectable rather than lost. This
 * keeps the modular monolith free of an external broker while remaining observable.
 */
export class JobRunner {
  private handlers: Record<string, JobHandler>;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private prisma: PrismaClient,
    handlers: Record<string, JobHandler>,
  ) {
    this.handlers = handlers;
  }

  async enqueue(orgId: string, type: string, payload: unknown): Promise<Job> {
    return this.prisma.job.create({
      data: { orgId, type, payloadJson: JSON.stringify(payload ?? {}), status: 'queued' },
    });
  }

  /**
   * Claim and run a single due job. Returns true if a job was processed. `ignoreDelay` runs
   * jobs regardless of their backoff window (used by tests and `drain`).
   */
  async runNext(ignoreDelay = false): Promise<boolean> {
    const now = new Date();
    const job = await this.prisma.job.findFirst({
      where: { status: 'queued', ...(ignoreDelay ? {} : { runAfter: { lte: now } }) },
      orderBy: { createdAt: 'asc' },
    });
    if (!job) return false;

    await this.prisma.job.update({ where: { id: job.id }, data: { status: 'running' } });
    const handler = this.handlers[job.type];
    if (!handler) {
      await this.prisma.job.update({
        where: { id: job.id },
        data: { status: 'dead', lastError: `No handler for job type ${job.type}` },
      });
      return true;
    }

    try {
      await handler(job, this.prisma);
      await this.prisma.job.update({ where: { id: job.id }, data: { status: 'succeeded', lastError: null } });
    } catch (err) {
      const attempts = job.attempts + 1;
      const dead = attempts >= job.maxAttempts;
      await this.prisma.job.update({
        where: { id: job.id },
        data: {
          attempts,
          status: dead ? 'dead' : 'queued',
          lastError: err instanceof Error ? err.message : String(err),
          runAfter: new Date(Date.now() + backoffMs(attempts)),
        },
      });
    }
    return true;
  }

  /** Run all currently-due jobs to completion (ignoring backoff). Used by tests and CLI. */
  async drain(maxIterations = 1000): Promise<void> {
    for (let i = 0; i < maxIterations; i += 1) {
      const ran = await this.runNext(true);
      if (!ran) return;
    }
  }

  start(intervalMs = 1000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.runNext().catch(() => undefined);
    }, intervalMs);
    // Do not keep the event loop alive solely for the poller.
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
