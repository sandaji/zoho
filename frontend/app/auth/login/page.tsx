"use client";
//frontend/app/auth/login/page.tsx
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Eye, EyeOff, Loader2, Package, ShoppingCart, Wallet } from "lucide-react";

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
import { hasCeoRole } from "@/lib/role-routing";

// Field-by-field checks depend on the sign-in mode, so they run in onSubmit.
// The server remains the source of truth for what a valid sign-in is.
const loginSchema = z.object({
  departmentCode: z.string(),
  accessId: z.string(),
  email: z.string(),
  password: z.string(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

const REMEMBER_KEY = "swiftpos.login";

const HIGHLIGHTS = [
  { icon: Wallet, text: "Finance, petty cash and reporting" },
  { icon: Package, text: "Inventory, transfers and stock counts" },
  { icon: ShoppingCart, text: "Sales, point of sale and purchasing" },
];

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [useEmail, setUseEmail] = useState(false);
  const [restored, setRestored] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema as any),
    defaultValues: {
      departmentCode: "",
      accessId: "",
      email: "",
      password: "",
    },
  });

  // Bring back the last Department ID and sign-in method on this browser.
  // Storage can be blocked or empty, so every access is guarded.
  useEffect(() => {
    let remembered: { departmentCode?: string; useEmail?: boolean } = {};
    try {
      remembered = JSON.parse(localStorage.getItem(REMEMBER_KEY) ?? "{}");
    } catch {
      // ignore
    }
    if (remembered.useEmail) setUseEmail(true);
    if (remembered.departmentCode) form.setValue("departmentCode", remembered.departmentCode);
    setRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Focus the first field that still needs typing. This waits for the fields of
  // the chosen method to be on screen, so it also works after switching method.
  useEffect(() => {
    if (!restored) return;
    if (useEmail) form.setFocus("email");
    else form.setFocus(form.getValues("departmentCode") ? "accessId" : "departmentCode");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, useEmail]);

  function switchMethod() {
    setUseEmail((v) => !v);
    setError(null);
    form.clearErrors();
  }

  function requireField(name: "departmentCode" | "accessId" | "email" | "password", message: string) {
    form.setError(name, { type: "required", message });
    form.setFocus(name);
  }

  async function onSubmit(values: LoginFormValues) {
    setError(null);
    form.clearErrors();

    const departmentCode = values.departmentCode.trim();
    const accessId = values.accessId.trim();
    const email = values.email.trim();

    if (useEmail) {
      if (!email) return requireField("email", "Enter your email");
    } else {
      if (!departmentCode) return requireField("departmentCode", "Enter your Department ID");
      if (!accessId) return requireField("accessId", "Enter your Access ID");
    }
    if (!values.password) return requireField("password", "Enter your password");

    setIsLoading(true);
    try {
      const response = await apiClient.login(
        useEmail
          ? { email, password: values.password }
          : { departmentCode, accessId, password: values.password },
      );

      if (!response.success || !response.data) {
        setError(response.error?.message || "Sign in failed. Check your details and try again.");
        form.setValue("password", "");
        form.setFocus("password");
        return;
      }

      const { token, refreshToken, user } = response.data as {
        token: string;
        refreshToken?: string;
        user: User;
      };

      try {
        localStorage.setItem(
          REMEMBER_KEY,
          JSON.stringify({ departmentCode: useEmail ? "" : departmentCode, useEmail }),
        );
      } catch {
        // ignore
      }

      // Store auth data
      login(token, user, refreshToken);

      // CEOs go straight to the executive workspace without mounting the
      // general module launcher or its navigation requests.
      router.push(hasCeoRole(user) ? "/dashboard/executive" : "/dashboard");
    } catch (err) {
      setError("Could not reach the server. Check your connection and try again.");
      console.error("Login error:", err);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Brand panel */}
      <aside className="hidden flex-col justify-between bg-sidebar p-12 text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-3">
          <div
            aria-hidden="true"
            className="flex h-9 w-9 items-center justify-center rounded-md bg-sidebar-primary text-lg font-bold text-sidebar-primary-foreground"
          >
            S
          </div>
          <span className="text-lg font-semibold tracking-tight">SwiftPos ERP</span>
        </div>

        <div className="max-w-md space-y-8">
          <h2 className="text-3xl font-bold leading-tight tracking-tight text-sidebar-foreground">
            Run sales, stock, purchasing and finance from one place.
          </h2>
          <ul className="space-y-4">
            {HIGHLIGHTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-sidebar-foreground/80">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sidebar-accent text-sidebar-primary">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <p className="text-xs text-sidebar-foreground/60">
          &copy; {new Date().getFullYear()} SwiftPos. Authorized users only.
        </p>
      </aside>

      {/* Form panel */}
      <main className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-md bg-primary text-lg font-bold text-primary-foreground"
            >
              S
            </div>
            <span className="text-lg font-semibold tracking-tight text-foreground">SwiftPos ERP</span>
          </div>

          <div className="mb-8 space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Sign in</h1>
            <p className="text-sm text-muted-foreground">
              {useEmail
                ? "Use the email address on your account."
                : "Use the Department ID and Access ID from your administrator."}
            </p>
          </div>

          <div aria-live="polite">
            {error && (
              <div
                role="alert"
                className="mb-6 rounded-md border border-destructive-border bg-destructive-muted px-4 py-3"
              >
                <p className="text-sm text-destructive-strong">{error}</p>
              </div>
            )}
          </div>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5" noValidate>
              {useEmail ? (
                <FormField
                  key="email"
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email</FormLabel>
                      <FormControl>
                        <Input
                          type="email"
                          inputMode="email"
                          autoComplete="username"
                          placeholder="you@company.com"
                          className="h-10"
                          disabled={isLoading}
                          {...field}
                        />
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
                          <Input
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            autoComplete="off"
                            className="h-10"
                            disabled={isLoading}
                            {...field}
                          />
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
                          <Input
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            autoComplete="username"
                            className="h-10"
                            disabled={isLoading}
                            {...field}
                          />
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
                    <div className="relative">
                      <FormControl>
                        <Input
                          type={showPassword ? "text" : "password"}
                          autoComplete="current-password"
                          className="h-10 pr-11"
                          disabled={isLoading}
                          onKeyUp={(e) => setCapsLock(e.getModifierState("CapsLock"))}
                          onKeyDown={(e) => setCapsLock(e.getModifierState("CapsLock"))}
                          {...field}
                          onBlur={() => {
                            setCapsLock(false);
                            field.onBlur();
                          }}
                        />
                      </FormControl>
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        aria-pressed={showPassword}
                        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    {capsLock && (
                      <p className="text-xs text-warning-strong">Caps Lock is on.</p>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />

              <Button type="submit" className="h-10 w-full" disabled={isLoading}>
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                    Signing in...
                  </>
                ) : (
                  "Sign in"
                )}
              </Button>
            </form>
          </Form>

          <div className="mt-6 space-y-3 text-center text-sm">
            <button
              type="button"
              onClick={switchMethod}
              disabled={isLoading}
              className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              {useEmail ? "Sign in with Department ID instead" : "Sign in with email instead"}
            </button>
            <p className="text-xs text-muted-foreground">
              Forgot your details? Contact your system administrator.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
