"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { authFetch } from "@/lib/api-client";
import { frontendEnv } from "@/lib/env";

const API_BASE = () => frontendEnv.NEXT_PUBLIC_API_URL;

const authHeaders = (token: string): HeadersInit => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${token}`,
});

// The cashier endpoints nest the session as { data: { data: session } }.
// Accept that and the flat shape.
const unwrapSession = (body: any) => {
  const payload = body?.data;
  return payload && typeof payload === "object" && "data" in payload ? payload.data : (payload ?? null);
};

/**
 * Cashier Session Data Structure
 */
export interface CashierSession {
  id: string;
  sessionNumber: string;
  userId: string;
  branchId: string;
  status: "OPEN" | "CLOSED" | "DISCREPANCY" | "RECONCILED";
  openingBalance: number;
  actualCash?: number;
  expectedCash: number;
  variance?: number;
  variancePercentage?: number;
  totalSales: number;
  salesCount: number;
  paymentMethods: Record<string, number>;
  openedAt: string;
  closedAt?: string;
  reconciliedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Hook response type
 */
export interface CashierSessionHookState {
  session: CashierSession | null;
  isLoading: boolean;
  error: string | null;
  openSession: (openingBalance: number, notes?: string) => Promise<CashierSession>;
  closeSession: (actualCash: number, notes?: string) => Promise<CashierSession>;
  reconcileSession: (notes?: string) => Promise<CashierSession>;
  refetch: () => Promise<void>;
}

/**
 * Hook for managing cashier sessions
 *
 * Handles:
 * - Fetching current active session
 * - Opening new sessions
 * - Closing sessions
 * - Reconciling sessions
 * - Error states and loading states
 *
 * @returns {CashierSessionHookState} Session state and methods
 */
export function useCashierSession(): CashierSessionHookState {
  const router = useRouter();
  const { token, isLoading: authLoading } = useAuth();
  const [session, setSession] = useState<CashierSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /**
   * Fetch current session from API
   */
  const refetch = useCallback(async () => {
    if (authLoading) return;
    if (!token) {
      setIsLoading(false);
      router.push("/auth/login");
      return;
    }

    try {
      setIsLoading(true);
      setError(null);

      const response = await authFetch(`${API_BASE()}/v1/cashier/sessions/current`, {
        method: "GET",
        headers: authHeaders(token),
      });

      if (response.status === 401) {
        router.push("/auth/login");
        return;
      }

      if (!response.ok) {
        if (response.status === 404) {
          setSession(null);
        } else {
          const data = await response.json();
          setError(data.error?.message || data.message || "Failed to fetch session");
        }
        return;
      }

      const data = await response.json();
      const currentSession = unwrapSession(data);
      if (currentSession && typeof currentSession.id !== "string") {
        setSession(null);
        setError("The cashier session response was missing its ID. Refresh the session and try again.");
        return;
      }
      setSession(currentSession);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch session");
    } finally {
      setIsLoading(false);
    }
  }, [router, token, authLoading]);

  /**
   * Open a new cashier session
   */
  const openSession = useCallback(
    async (openingBalance: number, notes?: string) => {
      if (!token) throw new Error("Not authenticated");
      try {
        setIsLoading(true);
        setError(null);

        const response = await authFetch(`${API_BASE()}/v1/cashier/sessions/open`, {
          method: "POST",
          headers: authHeaders(token),
          body: JSON.stringify({ openingBalance, notes }),
        });

        if (response.status === 401) {
          router.push("/auth/login");
          throw new Error("Unauthorized");
        }

        if (!response.ok) {
          const data = await response.json();
          const message = data.error?.message || data.message || "Failed to open session";
          if (response.status === 409) await refetch();
          throw new Error(message);
        }

        const data = await response.json();
        const opened = unwrapSession(data);
        if (typeof opened?.id !== "string" || !opened.id) {
          throw new Error("The server returned an invalid cashier session. Refresh and try again.");
        }
        setSession(opened);
        return opened;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to open session";
        setError(message);
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [refetch, router, token]
  );

  const closeSession = useCallback(
    async (actualCash: number, notes?: string) => {
      if (!token) throw new Error("Not authenticated");
      if (!session?.id) {
        setSession(null);
        throw new Error("No valid active session. Refresh the session and try again.");
      }
      try {
        setIsLoading(true);
        setError(null);

        const response = await authFetch(`${API_BASE()}/v1/cashier/sessions/${session.id}/close`, {
          method: "POST",
          headers: authHeaders(token),
          body: JSON.stringify({ actualCash, notes }),
        });

        if (response.status === 401) { router.push("/auth/login"); throw new Error("Unauthorized"); }
        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.error?.message || data.message || "Failed to close session");
        }

        const data = await response.json();
        const closed = unwrapSession(data);
        if (typeof closed?.id !== "string" || !closed.id) {
          throw new Error("The server returned an invalid cashier session. Refresh and try again.");
        }
        setSession(closed);
        return closed;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to close session";
        setError(message);
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [session, router, token]
  );

  const reconcileSession = useCallback(
    async (notes?: string) => {
      if (!token) throw new Error("Not authenticated");
      if (!session) throw new Error("No active session");
      try {
        setIsLoading(true);
        setError(null);

        const response = await authFetch(`${API_BASE()}/v1/cashier/sessions/${session.id}/reconcile`, {
          method: "POST",
          headers: authHeaders(token),
          body: JSON.stringify({ notes }),
        });

        if (response.status === 401) { router.push("/auth/login"); throw new Error("Unauthorized"); }
        if (response.status === 403) throw new Error("Permission denied - manager only");
        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.error?.message || data.message || "Failed to reconcile session");
        }

        const data = await response.json();
        const reconciled = unwrapSession(data);
        setSession(reconciled);
        return reconciled;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to reconcile session";
        setError(message);
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [session, router, token]
  );

  /**
   * Fetch session on mount
   */
  useEffect(() => {
    refetch();
  }, [refetch]);

  return {
    session,
    isLoading,
    error,
    openSession,
    closeSession,
    reconcileSession,
    refetch,
  };
}
