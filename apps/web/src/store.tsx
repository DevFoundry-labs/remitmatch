import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setActiveOrg } from './api.js';

export interface Membership {
  orgId: string;
  orgName: string;
  role: string;
}
export interface SessionUser {
  userId: string;
  email: string;
  name: string;
}

interface SessionState {
  user: SessionUser | null;
  memberships: Membership[];
  activeOrg: Membership | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  selectOrg: (orgId: string) => void;
}

const Ctx = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }): JSX.Element {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = async (): Promise<void> => {
    try {
      const me = await api.get<{ user: SessionUser; memberships: Membership[] }>('/auth/me');
      setUser(me.user);
      setMemberships(me.memberships);
      setActiveOrgId((prev) => {
        const next = prev && me.memberships.some((m) => m.orgId === prev) ? prev : me.memberships[0]?.orgId ?? null;
        setActiveOrg(next);
        return next;
      });
    } catch {
      setUser(null);
      setMemberships([]);
      setActiveOrgId(null);
      setActiveOrg(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const value: SessionState = useMemo(
    () => ({
      user,
      memberships,
      activeOrg: memberships.find((m) => m.orgId === activeOrgId) ?? null,
      loading,
      login: async (email, password) => {
        await api.post('/auth/login', { email, password });
        await refresh();
      },
      logout: async () => {
        await api.post('/auth/logout');
        setUser(null);
        setMemberships([]);
        setActiveOrgId(null);
        setActiveOrg(null);
      },
      refresh,
      selectOrg: (orgId) => {
        setActiveOrgId(orgId);
        setActiveOrg(orgId);
      },
    }),
    [user, memberships, activeOrgId, loading],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSession must be used within SessionProvider');
  return ctx;
}
