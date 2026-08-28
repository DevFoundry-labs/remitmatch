import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPrisma } from '../src/db.js';
import type { PrismaClient } from '@prisma/client';

export interface TestApp {
  app: FastifyInstance;
  prisma: PrismaClient;
  close: () => Promise<void>;
}

export async function makeApp(): Promise<TestApp> {
  const prisma = createPrisma(process.env.DATABASE_URL);
  const app = await buildApp({ prisma, logger: false });
  await app.ready();
  return {
    app,
    prisma,
    close: async () => {
      await app.close();
      await prisma.$disconnect();
    },
  };
}

let counter = 0;
export function uniqueEmail(prefix = 'user'): string {
  counter += 1;
  return `${prefix}.${Date.now()}.${counter}@example.com`;
}

const PASSWORD = 'TestPassword123!';

/** Register a user and log in, returning the session cookie value. */
export async function registerAndLogin(app: FastifyInstance, email = uniqueEmail()): Promise<{ email: string; cookie: string; userId: string }> {
  const reg = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { email, name: email, password: PASSWORD },
  });
  if (reg.statusCode !== 200) throw new Error(`register failed: ${reg.body}`);
  const userId = reg.json().id as string;
  const login = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password: PASSWORD },
  });
  if (login.statusCode !== 200) throw new Error(`login failed: ${login.body}`);
  const cookie = login.cookies.find((c) => c.name === 'rm_session')?.value;
  if (!cookie) throw new Error('no session cookie returned');
  return { email, cookie, userId };
}

export function authHeaders(cookie: string, orgId?: string): Record<string, string> {
  return { cookie: `rm_session=${cookie}`, ...(orgId ? { 'x-org-id': orgId } : {}) };
}

/** Create an org (caller becomes admin) and return its id. */
export async function createOrg(app: FastifyInstance, cookie: string, name = 'Org'): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/orgs',
    headers: authHeaders(cookie),
    payload: { name },
  });
  if (res.statusCode !== 200) throw new Error(`createOrg failed: ${res.body}`);
  return res.json().id as string;
}

/** Add a member with a given role; returns their login cookie. */
export async function addMemberAndLogin(
  app: FastifyInstance,
  adminCookie: string,
  orgId: string,
  role: 'admin' | 'accountant' | 'reviewer' | 'auditor',
): Promise<{ email: string; cookie: string; userId: string }> {
  const email = uniqueEmail(role);
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/members',
    headers: authHeaders(adminCookie, orgId),
    payload: { email, name: email, password: PASSWORD, role },
  });
  if (res.statusCode !== 200) throw new Error(`addMember failed: ${res.body}`);
  const login = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password: PASSWORD },
  });
  const cookie = login.cookies.find((c) => c.name === 'rm_session')!.value;
  return { email, cookie, userId: res.json().user.id as string };
}
