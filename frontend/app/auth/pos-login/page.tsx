"use client";
// frontend/app/auth/pos-login/page.tsx
// POS sign-in for salesmen: username (Access ID) and password only.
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

const posLoginSchema = z.object({
  username: z.string().trim().min(1, "Enter your username"),
  password: z.string().min(1, "Enter your password"),
});

type PosLoginValues = z.infer<typeof posLoginSchema>;

export default function PosLoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const form = useForm<PosLoginValues>({
    resolver: zodResolver(posLoginSchema as any),
    defaultValues: { username: "", password: "" },
  });

  async function onSubmit(values: PosLoginValues) {
    setIsLoading(true);
    setError(null);

    try {
      const response = await apiClient.login({
        accessId: values.username.trim(),
        password: values.password,
        pos: true,
      });

      if (!response.success || !response.data) {
        setError(response.error?.message || "Login failed");
        return;
      }

      const { token, refreshToken, user } = response.data as {
        token: string;
        refreshToken?: string;
        user: User;
      };

      login(token, user, refreshToken);
      // The overview account lands on the salesmen overview; salesmen on their own list
      const signedInRoles: string[] = [
        ...(((user as any)?.roles as string[] | undefined) ?? []),
        ...(user?.role ? [String(user.role)] : []),
      ];
      router.push(
        signedInRoles.includes("sales_manager") && !signedInRoles.includes("sales_rep")
          ? "/dashboard/pos/overview"
          : "/dashboard/pos/transactions",
      );
    } catch (err) {
      setError("An error occurred. Please try again.");
      console.error("POS login error:", err);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-md">
        <div className="rounded-xl border border-border bg-card p-8 shadow-sm">
          <div className="text-center mb-8">
            <h1 className="text-2xl font-bold tracking-tight text-foreground mb-2 sm:text-3xl">
              POS Sign In
            </h1>
            <p className="text-sm text-muted-foreground">
              Enter your salesman username and password
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-6 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3"
            >
              <p className="text-sm text-destructive">{error}</p>
            </div>
          )}

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <FormField
                control={form.control}
                name="username"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Username</FormLabel>
                    <FormControl>
                      <Input
                        autoCapitalize="none"
                        autoComplete="username"
                        autoFocus
                        disabled={isLoading}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Password</FormLabel>
                    <FormControl>
                      <Input
                        type="password"
                        autoComplete="current-password"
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
                onClick={() => router.push("/auth/login")}
              >
                Cashier or manager? Use the main sign-in
              </button>
            </form>
          </Form>
        </div>
      </div>
    </div>
  );
}
