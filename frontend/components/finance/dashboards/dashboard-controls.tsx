"use client";

import { useEffect, useState, type ReactNode } from "react";
import { endOfDay, format, startOfDay } from "date-fns";
import { CalendarIcon, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/lib/auth-context";
import { fetchBranches, type Branch } from "@/lib/admin-api";
import { cn } from "@/lib/utils";
import { PRESETS, resolvePreset, type PresetId } from "@/app/dashboard/finance/lib/dashboards";

export interface RangeState {
  preset: PresetId;
  start: Date;
  end: Date;
}

export function defaultRange(): RangeState {
  return { preset: "this_month", ...resolvePreset("this_month") };
}

function DateButton({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Date;
  onChange: (d: Date) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="justify-start font-normal" aria-label={label}>
          <CalendarIcon className="mr-2 h-4 w-4" />
          {format(value, "d MMM yyyy")}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={value}
          defaultMonth={value}
          onSelect={(d) => {
            if (d) {
              onChange(d);
              setOpen(false);
            }
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

interface DashboardControlsProps {
  range: RangeState;
  onRangeChange: (range: RangeState) => void;
  branchId: string;
  onBranchChange: (branchId: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
  autoRefresh: boolean;
  onAutoRefreshChange: (on: boolean) => void;
  updatedAt: Date | null;
  /** Page-specific controls (the cash target, the variance threshold ...) */
  extra?: ReactNode;
}

export function DashboardControls({
  range,
  onRangeChange,
  branchId,
  onBranchChange,
  onRefresh,
  refreshing,
  autoRefresh,
  onAutoRefreshChange,
  updatedAt,
  extra,
}: DashboardControlsProps) {
  const { token } = useAuth();
  const [branches, setBranches] = useState<Branch[]>([]);

  // Hidden when the list can't be loaded (the sign-in may not be allowed to list branches).
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchBranches(token)
      .then((list) => {
        if (!cancelled) setBranches(list || []);
      })
      .catch(() => {
        if (!cancelled) setBranches([]);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const pickPreset = (id: PresetId) => {
    if (id === "custom") onRangeChange({ ...range, preset: "custom" });
    else onRangeChange({ preset: id, ...resolvePreset(id) });
  };

  const setStart = (d: Date) => {
    const start = startOfDay(d);
    onRangeChange({ preset: "custom", start, end: range.end < start ? endOfDay(d) : range.end });
  };
  const setEnd = (d: Date) => {
    const end = endOfDay(d);
    onRangeChange({ preset: "custom", end, start: range.start > end ? startOfDay(d) : range.start });
  };

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
      <div className="space-y-1">
        <Label className="text-xs text-muted-foreground">Period</Label>
        <Select value={range.preset} onValueChange={(v) => pickPreset(v as PresetId)}>
          <SelectTrigger className="h-8 w-[160px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRESETS.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {range.preset === "custom" ? (
        <>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">From</Label>
            <DateButton label="Start date" value={range.start} onChange={setStart} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">To</Label>
            <DateButton label="End date" value={range.end} onChange={setEnd} />
          </div>
        </>
      ) : (
        <p className="pb-1.5 text-xs text-muted-foreground">
          {format(range.start, "d MMM")} to {format(range.end, "d MMM yyyy")}
        </p>
      )}

      {branches.length > 0 && (
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Branch</Label>
          <Select value={branchId || "all"} onValueChange={(v) => onBranchChange(v === "all" ? "" : v)}>
            <SelectTrigger className="h-8 w-[190px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All branches</SelectItem>
              {branches.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.code} - {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {extra}

      <div className="ml-auto flex items-center gap-4">
        <div className="flex items-center gap-2">
          <Switch id="dashboard-live" checked={autoRefresh} onCheckedChange={onAutoRefreshChange} />
          <Label htmlFor="dashboard-live" className="text-xs">
            Live
          </Label>
        </div>
        <div className="text-right">
          <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
            <RefreshCw className={cn("mr-2 h-4 w-4", refreshing && "animate-spin")} />
            Refresh
          </Button>
          {updatedAt && (
            <p className="mt-1 text-[11px] text-muted-foreground">Updated {format(updatedAt, "HH:mm:ss")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
