import type { FastifyInstance } from 'fastify';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health/live', async () => ({ status: 'ok' }));

  app.get('/health/ready', async (_request, reply) => {
    try {
      await app.prisma.$queryRawUnsafe('SELECT 1');
      return { status: 'ready' };
    } catch {
      reply.status(503);
      return { status: 'unavailable', dependency: 'database' };
    }
  });
}
