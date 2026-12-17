/**
 * Centralized Theme Tokens
 * Provides single source of truth for colors, themes, gradients, and chart palettes across the application.
 */

export const THEME_COLORS = {
  primary: {
    50: "var(--info-muted)",
    100: "var(--secondary)",
    500: "var(--primary)",
    600: "var(--primary)",
    700: "var(--info-strong)",
  },
  emerald: {
    50: "var(--success-muted)",
    100: "var(--success-border)",
    500: "var(--success)",
    600: "var(--success)",
    700: "var(--success-strong)",
  },
  sky: {
    50: "var(--info-muted)",
    100: "var(--info-border)",
    500: "var(--info)",
    600: "var(--primary)",
    700: "var(--info-strong)",
  },
  amber: {
    50: "var(--warning-muted)",
    100: "var(--warning-border)",
    500: "var(--warning)",
    600: "var(--warning)",
    700: "var(--warning-strong)",
  },
  rose: {
    50: "var(--destructive-muted)",
    100: "var(--destructive-border)",
    500: "var(--destructive)",
    600: "var(--destructive)",
    700: "var(--destructive-strong)",
  },
  slate: {
    50: "var(--muted)",
    100: "var(--secondary)",
    200: "var(--border)",
    700: "var(--muted-foreground)",
    800: "var(--card-foreground)",
    900: "var(--foreground)",
  },
} as const;

export const CHART_PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-7)",
];

export const GRADIENTS = {
  emerald: "from-emerald-500 to-teal-700",
  sky: "from-sky-500 to-blue-700",
  violet: "from-violet-500 to-purple-700",
  amber: "from-amber-500 to-orange-700",
  rose: "from-rose-500 to-red-700",
  dark: "from-slate-800 to-slate-950",
} as const;
