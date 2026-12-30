"use client";

import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** First load of a page. */
export function LoadingPanel({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="flex min-h-[40vh] items-center justify-center text-muted-foreground"
    >
      <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
    </div>
  );
}

/**
 * Shown instead of the page when its data could not be loaded. An empty page
 * would read as "zero sales" or "nothing waiting", which is not true.
 */
export function ErrorPanel({
  title = "This page could not be loaded",
  message,
  onRetry,
  loading,
}: {
  title?: string;
  message?: string | null;
  onRetry: () => void;
  loading: boolean;
}) {
  return (
    <div className="mx-auto flex min-h-[40vh] max-w-md flex-col items-center justify-center gap-3 text-center">
      <AlertCircle className="h-8 w-8 text-destructive" aria-hidden="true" />
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {message || "Something went wrong while loading the figures."}
        </p>
      </div>
      <Button size="sm" onClick={onRetry} disabled={loading}>
        <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        Try again
      </Button>
    </div>
  );
}

/** A refresh failed but earlier figures are still on screen. */
export function StaleNotice() {
  return (
    <div
      role="alert"
      className="flex items-center gap-2 rounded-md border border-warning-border bg-warning-muted px-4 py-2.5 text-sm text-warning-strong"
    >
      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
      The last refresh failed, so these figures may be out of date.
    </div>
  );
}
