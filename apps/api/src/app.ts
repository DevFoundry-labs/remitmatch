import { randomUUID } from 'node:crypto';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { getConfig } from './config.js';
import type { PrismaClient } from '@prisma/client';
import { AppError } from './lib/errors.js';
import { registerRoutes } from './routes/index.js';
import { JobRunner } from './services/jobs.js';
import { runMatchForPayment } from './services/matching.js';

function bigintReplacer(_key: string, value: unknown): unknown {
  return typeof value === 'bigint' ? value.toString() : value;
}

export interface BuildAppOptions {
  prisma: PrismaClient;
  logger?: boolean;
}

export async function buildApp(opts: BuildAppOptions): Promise<FastifyInstance> {
  const cfg = getConfig();
  const app = Fastify({
    logger: opts.logger ?? cfg.NODE_ENV !== 'test',
    genReqId: () => randomUUID(),
    bodyLimit: 15 * 1024 * 1024, // 15MB upload ceiling
    trustProxy: cfg.NODE_ENV === 'production',
  });

  app.decorate('prisma', opts.prisma);
  const jobs = new JobRunner(opts.prisma, {
    match_payment: async (job, prisma) => {
      const payload = JSON.parse(job.payloadJson) as { paymentId: string };
      await runMatchForPayment(prisma, job.orgId, payload.paymentId);
    },
  });
  app.decorate('jobs', jobs);

  await app.register(cookie, { secret: cfg.SESSION_SECRET });
  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: cfg.CORS_ORIGIN.split(',').map((o) => o.trim()),
    credentials: true,
  });
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' });

  app.setReplySerializer((payload) => JSON.stringify(payload, bigintReplacer));

  app.setErrorHandler((err, request, reply) => {
    const requestId = request.id;
    if (err instanceof AppError) {
      reply.status(err.statusCode).send({
        error: { code: err.code, message: err.message, fields: err.fields, requestId },
      });
      return;
    }
    if ((err as { statusCode?: number }).statusCode === 429) {
      reply.status(429).send({ error: { code: 'rate_limited', message: 'Too many requests', requestId } });
      return;
    }
    request.log.error({ err }, 'unhandled error');
    reply.status(500).send({ error: { code: 'internal_error', message: 'Internal server error', requestId } });
  });

  await registerRoutes(app);
  return app;
}
