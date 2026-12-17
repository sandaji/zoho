/**
 * Centralized Module Theme Accents & Colors
 * Every module now shares the ERP primary accent (as on the Payroll page);
 * only chart colours differ per module so series stay distinguishable.
 */

export interface ModuleAccentStyle {
  text: string;
  icon: string;
  active: string;
  line: string;
  bg: string;
  border: string;
  badge: string;
  chartColor: string;
}

const PRIMARY_ACCENT: Omit<ModuleAccentStyle, "chartColor"> = {
  text: "text-foreground",
  icon: "text-primary",
  active: "bg-primary/10 text-primary",
  line: "bg-primary",
  bg: "bg-card",
  border: "border-border",
  badge: "bg-primary/10 text-primary",
};

const NEUTRAL_ACCENT: Omit<ModuleAccentStyle, "chartColor"> = {
  ...PRIMARY_ACCENT,
  icon: "text-muted-foreground",
  active: "bg-muted text-foreground",
  line: "bg-muted-foreground",
  badge: "bg-muted text-muted-foreground",
};

export const MODULE_ACCENTS: Record<string, ModuleAccentStyle> = {
  home: { ...NEUTRAL_ACCENT, chartColor: "var(--chart-5)" },
  sales: { ...PRIMARY_ACCENT, chartColor: "var(--chart-1)" },
  inventory: { ...PRIMARY_ACCENT, chartColor: "var(--chart-2)" },
  finance: { ...PRIMARY_ACCENT, chartColor: "var(--chart-4)" },
  procurement: { ...PRIMARY_ACCENT, chartColor: "var(--chart-3)" },
  hr: { ...PRIMARY_ACCENT, chartColor: "var(--destructive)" },
  logistics: { ...PRIMARY_ACCENT, chartColor: "var(--chart-7)" },
  admin: { ...PRIMARY_ACCENT, chartColor: "var(--info)" },
  // Semantic variants accepted by <StatCard variant="...">
  default: { ...NEUTRAL_ACCENT, chartColor: "var(--chart-5)" },
  success: {
    text: "text-foreground",
    icon: "text-success",
    active: "bg-success-muted text-success",
    line: "bg-success",
    bg: "bg-card",
    border: "border-border",
    badge: "bg-success-muted text-success",
    chartColor: "var(--success)",
  },
  emerald: {
    text: "text-foreground",
    icon: "text-success",
    active: "bg-success-muted text-success",
    line: "bg-success",
    bg: "bg-card",
    border: "border-border",
    badge: "bg-success-muted text-success",
    chartColor: "var(--success)",
  },
  warning: {
    text: "text-foreground",
    icon: "text-warning",
    active: "bg-warning-muted text-warning-foreground",
    line: "bg-warning",
    bg: "bg-card",
    border: "border-border",
    badge: "bg-warning-muted text-warning",
    chartColor: "var(--warning)",
  },
  amber: {
    text: "text-foreground",
    icon: "text-warning",
    active: "bg-warning-muted text-warning-foreground",
    line: "bg-warning",
    bg: "bg-card",
    border: "border-border",
    badge: "bg-warning-muted text-warning",
    chartColor: "var(--warning)",
  },
  danger: {
    text: "text-foreground",
    icon: "text-destructive",
    active: "bg-destructive/10 text-destructive",
    line: "bg-destructive",
    bg: "bg-card",
    border: "border-border",
    badge: "bg-destructive/10 text-destructive",
    chartColor: "var(--destructive)",
  },
  rose: {
    text: "text-foreground",
    icon: "text-destructive",
    active: "bg-destructive/10 text-destructive",
    line: "bg-destructive",
    bg: "bg-card",
    border: "border-border",
    badge: "bg-destructive/10 text-destructive",
    chartColor: "var(--destructive)",
  },
  info: { ...PRIMARY_ACCENT, chartColor: "var(--info)" },
  sky: { ...PRIMARY_ACCENT, chartColor: "var(--info)" },
};

export function getModuleAccent(moduleId: string): ModuleAccentStyle {
  if (!moduleId) return MODULE_ACCENTS.home;
  const key = moduleId.toLowerCase();
  return MODULE_ACCENTS[key] || MODULE_ACCENTS.home;
}
