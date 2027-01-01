"use client";

import { useEffect, useState } from "react";
import { format, startOfYear } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { API_ENDPOINTS, getAuthHeaders, getApiUrl } from "@/lib/api-config";
import { hasAuthToken } from "@/lib/api-utils";
import { Loader2, CalendarIcon, Download, RefreshCw, ArrowUp, ArrowDown } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { toast } from "sonner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { authFetch } from "@/lib/api-client";
import { ErrorPanel, StaleNotice } from "@/components/common/load-state";
import { downloadCsv } from "@/lib/csv-export";

interface CashFlowEntry {
  id: string;
  date: string;
  description: string;
  amount: number;
  account: string;
}

interface CashFlowData {
  summary: {
    cashIn: number;
    cashOut: number;
    netChange: number;
  };
  details: CashFlowEntry[];
}

export default function CashFlowPage() {
  const [startDate, setStartDate] = useState<Date>(startOfYear(new Date()));
  const [endDate, setEndDate] = useState<Date>(new Date());

  const [data, setData] = useState<CashFlowData | null>(null);
  const [loading, setLoading] = useState(true);
  // A failed load must not read as "No data available"
  const [loadError, setLoadError] = useState<string | null>(null);
  const rangeInvalid = startDate > endDate;

  const fetchReport = async () => {
    // Do not ask the server for a range that runs backwards
    if (rangeInvalid) return;
    try {
      // Skip fetching during SSR or when no token is available
      if (!hasAuthToken()) {
        setLoading(false);
        return;
      }

      setLoading(true);
      const url = `${getApiUrl(API_ENDPOINTS.FINANCE_CASH_FLOW)}?startDate=${startDate.toISOString()}&endDate=${endDate.toISOString()}`;

      const res = await authFetch(url, {
        headers: getAuthHeaders(),
      });

      if (!res.ok) throw new Error("Failed to fetch report");

      const json = await res.json();
      if (!json.data) throw new Error("The report came back empty");
      setData(json.data);
      setLoadError(null);
    } catch (error) {
      toast.error("Error loading Cash Flow");
      setLoadError(error instanceof Error ? error.message : "Could not load the report");
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [startDate, endDate]);

  // Downloads the statement on screen as a CSV file that opens in Excel
  const exportCsv = () => {
    if (!data) return;
    downloadCsv(
      `cash-flow_${format(startDate, "yyyy-MM-dd")}_to_${format(endDate, "yyyy-MM-dd")}.csv`,
      [
        ["Statement of Cash Flows"],
        [`${format(startDate, "d MMM yyyy")} to ${format(endDate, "d MMM yyyy")}`],
        [],
        ["Total cash in (KSh)", data.summary.cashIn],
        ["Total cash out (KSh)", data.summary.cashOut],
        ["Net change in cash (KSh)", data.summary.netChange],
        [],
        ["Date", "Description", "Account", "Amount (KSh)"],
        ...data.details.map((e) => [
          format(new Date(e.date), "yyyy-MM-dd"),
          e.description,
          e.account,
          e.amount,
        ]),
      ],
    );
  };

  const DatePicker = ({
    date,
    setDate,
    label,
  }: {
    date: Date;
    setDate: (d: Date) => void;
    label: string;
  }) => (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant={"outline"}
          className={cn(
            "w-[180px] justify-start text-left font-normal",
            !date && "text-muted-foreground"
          )}
        >
          <CalendarIcon className="mr-2 h-4 w-4" />
          {date ? format(date, "PPP") : <span>{label}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="end">
        <Calendar mode="single" selected={date} onSelect={(d) => d && setDate(d)} autoFocus />
      </PopoverContent>
    </Popover>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Statement of Cash Flows</h1>
          <p className="text-muted-foreground">
            Direct Cash Movements for {format(startDate, "MMM d, yyyy")} -{" "}
            {format(endDate, "MMM d, yyyy")}
          </p>
        </div>

        <div className="flex gap-2 items-center flex-wrap">
          <DatePicker date={startDate} setDate={setStartDate} label="Start Date" />
          <span className="text-muted-foreground">-</span>
          <DatePicker date={endDate} setDate={setEndDate} label="End Date" />

          <Button variant="outline" onClick={fetchReport} disabled={loading}>
            <RefreshCw className={cn("h-4 w-4 mr-2", loading && "animate-spin")} />
            Refresh
          </Button>
          <Button variant="outline" onClick={exportCsv} disabled={!data || loading}>
            <Download className="h-4 w-4 mr-2" />
            Export CSV
          </Button>
        </div>
      </div>

      {rangeInvalid && (
        <p role="alert" className="text-sm text-destructive">
          The start date is after the end date.
        </p>
      )}

      {loading ? (
        <div className="flex justify-center items-center h-64">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : data ? (
        <div className="grid grid-cols-1 gap-6">
          {loadError && <StaleNotice />}
          {/* Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Total Cash In</CardTitle>
                <ArrowUp className="h-4 w-4 text-green-500" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-green-600">
                  {formatCurrency(data.summary.cashIn)}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Total Cash Out</CardTitle>
                <ArrowDown className="h-4 w-4 text-red-500" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-red-600">
                  {formatCurrency(data.summary.cashOut)}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Net Change in Cash</CardTitle>
              </CardHeader>
              <CardContent>
                <div
                  className={cn(
                    "text-2xl font-bold",
                    data.summary.netChange >= 0 ? "text-green-600" : "text-red-600"
                  )}
                >
                  {formatCurrency(data.summary.netChange)}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Cash Transaction Details</CardTitle>
              <CardDescription>All transactions affecting Cash/Bank accounts</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>Account</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.details.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center py-4 text-muted-foreground">
                        No cash transactions found
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.details.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell>{format(new Date(entry.date), "MMM d, yyyy")}</TableCell>
                        <TableCell>{entry.description}</TableCell>
                        <TableCell>{entry.account}</TableCell>
                        <TableCell
                          className={cn(
                            "text-right font-medium",
                            entry.amount >= 0 ? "text-green-600" : "text-red-600"
                          )}
                        >
                          {formatCurrency(entry.amount)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      ) : loadError ? (
        <ErrorPanel
          title="The Cash Flow statement could not be loaded"
          message={loadError}
          onRetry={fetchReport}
          loading={loading}
        />
      ) : (
        <div className="text-center py-10 text-muted-foreground">No data available.</div>
      )}
    </div>
  );
}
