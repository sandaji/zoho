"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { apiClient, authFetch, TOKEN_REFRESHED_EVENT } from "./api-client";

export interface Branch {
  id:       string;
  name:     string;
  city:     string;
  address:  string | null;
}

export type UserRole = "admin" | "ceo" | "director" | "branch_manager" | "manager" | "accountant" | "hr" | "cashier" | "warehouse_staff" | "driver" | "procurement" | "procurement_officer" | "user";

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  roles?: string[]; // Support for multiple roles
  branchId: string | null;
  branch?: {
    id: string;
    name: string;
  };
  permissions: string[];
  department?: {
    code: string | null;
    name: string;
    modules: string[];
  } | null;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (token: string, user: User, refreshToken?: string) => void;
  logout: () => void;
  setUser: (user: User | null) => void;
  switchBranch: (branchId: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Hydrate from localStorage on mount, then validate the token against the backend.
  // If the token is stale or has an invalid signature the user is logged out automatically.
  useEffect(() => {
    const storedToken = localStorage.getItem("auth_token");
    const storedUser = localStorage.getItem("auth_user");

    if (!storedToken || !storedUser) {
      setIsLoading(false);
      return;
    }

    // Optimistically restore state so pages render immediately
    try {
      setToken(storedToken);
      setUser(JSON.parse(storedUser));
    } catch (error) {
      console.error("Failed to restore auth state:", error);
      localStorage.removeItem("auth_token");
      localStorage.removeItem("auth_user");
      setIsLoading(false);
      return;
    }

    // Validate the session with the backend in the background. apiClient
    // refreshes an expired access token transparently using the refresh token.
    apiClient
      .getMe()
      .then((res) => {
        if (res.success) {
          // The client may have swapped in a freshly refreshed access token.
          const freshToken = localStorage.getItem("auth_token");
          if (freshToken && freshToken !== storedToken) setToken(freshToken);
          return;
        }
        const code = res.error?.code;
        if (
          code === "SESSION_EXPIRED" ||
          code === "UNAUTHORIZED" ||
          code === "FORBIDDEN"
        ) {
          // Session is invalid and could not be refreshed — force re-login
          console.warn("Stored session rejected by server — logging out.");
          setToken(null);
          setUser(null);
          localStorage.removeItem("auth_token");
          localStorage.removeItem("auth_user");
          localStorage.removeItem("auth_refresh_token");
        }
        // Other failures (e.g. server unreachable) keep the session so the UI
        // stays usable; individual calls will show their own errors.
      })
      .catch(() => {
        // Server unreachable — keep the token so the UI stays usable offline,
        // individual API calls will show their own errors.
        console.warn("Could not validate token: server unreachable.");
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, []);

  // Keep the context's copy of the access token in step when the API layer
  // refreshes it in the background.
  useEffect(() => {
    const onRefreshed = (event: Event) => {
      const next = (event as CustomEvent<string>).detail;
      if (next) setToken(next);
    };
    window.addEventListener(TOKEN_REFRESHED_EVENT, onRefreshed);
    return () => window.removeEventListener(TOKEN_REFRESHED_EVENT, onRefreshed);
  }, []);

  const login = (newToken: string, newUser: User, refreshToken?: string) => {
    setToken(newToken);
    setUser(newUser);
    localStorage.setItem("auth_token", newToken);
    localStorage.setItem("auth_user", JSON.stringify(newUser));
    // Only replaced when a new one is issued (e.g. branch switch keeps the old).
    if (refreshToken) localStorage.setItem("auth_refresh_token", refreshToken);
    // Write cookies so Next.js edge proxy can read them for route protection
    const maxAge = 60 * 60 * 24 * 7; // 7 days — matches typical JWT expiry
    document.cookie = `auth_token=${newToken}; path=/; max-age=${maxAge}; SameSite=Lax`;
    // Keep the proxy cookie small: admins can have hundreds of permissions,
    // which can exceed the browser's per-cookie limit and silently drop the
    // cookie. The proxy only needs role information for route gating; the full
    // user object remains in localStorage for the client application.
    const proxyUser = { role: newUser.role, roles: newUser.roles };
    document.cookie = `auth_user=${encodeURIComponent(JSON.stringify(proxyUser))}; path=/; max-age=${maxAge}; SameSite=Lax`;
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    localStorage.removeItem("auth_token");
    localStorage.removeItem("auth_user");
    localStorage.removeItem("auth_refresh_token");
    // Clear the auth cookies
    document.cookie = "auth_token=; path=/; max-age=0; SameSite=Lax";
    document.cookie = "auth_user=; path=/; max-age=0; SameSite=Lax";
  };

  /**
   * Switch branch context (admin only).
   * Calls the backend to re-issue a JWT scoped to the target branch,
   * then updates all local state.
   */
  // Pass a branch id, or "all" to return to the all-branches view (admins only).
  const switchBranch = useCallback(async (branchId: string) => {
    const currentToken = token || localStorage.getItem("auth_token");
    if (!currentToken) throw new Error("Not authenticated");

    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
    const res = await authFetch(`${apiBase}/v1/branches/${branchId}/switch`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${currentToken}`,
        "Content-Type": "application/json",
      },
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || "Failed to switch branch");
    }

    const { data } = await res.json();
    if (data?.token && data?.user) {
      // The new refresh token remembers the chosen branch across token refreshes.
      login(data.token, data.user, data.refreshToken);
    }
  }, [token, login]);

  const value: AuthContextType = {
    user,
    token,
    isLoading,
    isAuthenticated: !!token && !!user,
    login,
    logout,
    setUser,
    switchBranch,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}
