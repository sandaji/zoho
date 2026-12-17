"use client";

import { useEffect, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const BUCKETS = [
  ["current", "Not yet due"],
  ["1-30_days", "1-30 days"],
  ["31-60_days", "31-60 days"],
  ["61-90_days", "61-90 days"],
  ["over_90_days", "Over 90 days"],
  ["total", "Total outstanding"],
] as const;

type AgingReport = Record<(typeof BUCKETS)[number][0], number>;

const ksh = (amount: number) =>
  `KSh ${amount.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function AgingReportPage() {
  const [report, setReport] = useState<AgingReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient.request<AgingReport>("/v1/finance/ar/aging", "GET").then((res) => {
      if (res.success && res.data) setReport(res.data);
      else setError(res.error?.message ?? "Could not load the aging report");
    });
  }, []);

  return (
    <div className="p-6">
      <Card className="mx-auto max-w-2xl">
        <CardHeader>
          <CardTitle>Receivables Aging Report</CardTitle>
        </CardHeader>
        <CardContent>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {!error && !report && <p className="text-sm text-muted-foreground">Loading...</p>}
          {report && (
            <table className="w-full text-sm">
              <tbody>
                {BUCKETS.map(([key, label]) => (
                  <tr key={key} className="border-b border-border last:border-0 last:font-semibold">
                    <td className="py-2">{label}</td>
                    <td className="py-2 text-right tabular-nums">{ksh(Number(report[key] ?? 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
