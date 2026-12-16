"use client";
//frontend/app/auth/login/page.tsx
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { useAuth, type User } from "@/lib/auth-context";
import { apiClient } from "@/lib/api-client";
import { getRoleDashboardRoute, hasAdminRole } from "@/lib/role-routing";

const loginSchema = z.object({
  departmentCode: z.string(),
  accessId: z.string(),
  email: z.string(),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [useEmail, setUseEmail] = useState(false);

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema as any),
    defaultValues: {
      departmentCode: "",
      accessId: "",
      email: "",
      password: "",
    },
  });

  async function onSubmit(values: LoginFormValues) {
    setIsLoading(true);
    setError(null);

    try {
      const departmentCode = values.departmentCode.trim();
      const accessId = values.accessId.trim();
      const email = values.email.trim();

      if (useEmail ? !email : !departmentCode || !accessId) {
        setError(useEmail ? "Enter your email" : "Enter your Department ID and Access ID");
        return;
      }

      const response = await apiClient.login(
        useEmail
          ? { email, password: values.password }
          : { departmentCode, accessId, password: values.password },
      );

      if (!response.success || !response.data) {
        setError(response.error?.message || "Login failed");
        return;
      }

      const { token, refreshToken, user } = response.data as {
        token: string;
        refreshToken?: string;
        user: User;
      };

      // Store auth data
      login(token, user, refreshToken);

      // Redirect based on role
      // Prefer roles array if available, fall back to single role
      const userRoles =
        user.roles && user.roles.length > 0 ? user.roles : user.role ? [user.role] : [];
      // Department users land on their module page; others keep the role dashboard
      const redirectPath =
        user.department?.modules?.length && !hasAdminRole(user)
          ? "/dashboard"
          : getRoleDashboardRoute(userRoles);
      router.push(redirectPath);
    } catch (err) {
      setError("An error occurred. Please try again.");
      console.error("Login error:", err);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-md">
        <div className="rounded-xl border border-border bg-card p-8 shadow-sm">
          <div className="text-center mb-8">
            <h1 className="text-2xl font-bold tracking-tight text-foreground mb-2 sm:text-3xl">Welcome Back</h1>
            <p className="text-sm text-muted-foreground">Sign in to your SwiftPos ERP account</p>
          </div>

          {error && (
            <div role="alert" className="mb-6 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3">
              <p className="text-sm text-destructive">{error}</p>
            </div>
          )}

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              {useEmail ? (
                <FormField
                  key="email"
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email</FormLabel>
                      <FormControl>
                        <Input placeholder="you@example.com" type="email" disabled={isLoading} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : (
                <>
                  <FormField
                    key="departmentCode"
                    control={form.control}
                    name="departmentCode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Department ID</FormLabel>
                        <FormControl>
                          <Input autoCapitalize="none" disabled={isLoading} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    key="accessId"
                    control={form.control}
                    name="accessId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Access ID</FormLabel>
                        <FormControl>
                          <Input autoCapitalize="none" autoComplete="username" disabled={isLoading} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </>
              )}

              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Password</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Enter your password"
                        type="password"
                        disabled={isLoading}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <Button type="submit" className="w-full" disabled={isLoading} size="lg">
                {isLoading ? "Signing in..." : "Sign In"}
              </Button>

              <button
                type="button"
                className="w-full text-sm text-muted-foreground underline-offset-4 hover:underline"
                onClick={() => {
                  setUseEmail((v) => !v);
                  setError(null);
                }}
              >
                {useEmail ? "Sign in with Department ID" : "Sign in with email instead"}
              </button>
            </form>
          </Form>

         
        </div>
      </div>
    </div>
  );
}
