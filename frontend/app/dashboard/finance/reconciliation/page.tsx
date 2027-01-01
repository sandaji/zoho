"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { API_ENDPOINTS, getAuthHeaders, getApiUrl } from "@/lib/api-config";
import { Loader2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { formatCurrency } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { useToast } from "@/lib/toast-context";
import { authFetch } from "@/lib/api-client";

interface BankAccount {
  id: string;
  accountName: string;
  accountNumber: string;
  bankName: string;
  balance: number;
  currency: string;
}

export default function ReconciliationDashboard() {
  const { toast } = useToast();
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load must not read as "no bank accounts"
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string>("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const router = useRouter();

  useEffect(() => {
    fetchAccounts();
  }, []);

  const fetchAccounts = async () => {
    try {
      const res = await authFetch(getApiUrl(API_ENDPOINTS.BANK_ACCOUNTS), {
        headers: getAuthHeaders(),
      });
      if (!res.ok) throw new Error("Failed to fetch accounts");
      const json = await res.json();
      setAccounts(json.data.accounts);
      setLoadError(null);
    } catch (error) {
      toast("Error loading bank accounts", "error");
      setLoadError(error instanceof Error ? error.message : "Could not load bank accounts");
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const handleUpload = async () => {
    if (!file || !selectedAccountId) return;

    try {
      setUploading(true);
      const content = await file.text();
      
      // v2 import: skips rows already imported and auto-matches by amount/date.
      const res = await authFetch(getApiUrl(API_ENDPOINTS.BANK_UPLOAD.replace(/\/upload$/, "/import")), {
        method: "POST",
        headers: {
            ...getAuthHeaders(),
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            accountId: selectedAccountId,
            fileContent: content,
            filename: file.name
        })
      });

      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || json?.message || "Upload failed");

      const d = json?.data;
      toast(
        d
          ? `Imported ${d.imported} lines, ${d.duplicates} duplicates skipped, ${d.autoMatched} auto-matched`
          : "Statement uploaded successfully",
        "success",
      );
      router.push(`/dashboard/finance/reconciliation/${selectedAccountId}`);
    } catch (error) {
      // Show the server's reason (e.g. a bad CSV row) instead of a generic failure
      toast(error instanceof Error ? error.message : "Failed to upload statement", "error");
      console.error(error);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Bank Reconciliation</h1>
        <p className="text-muted-foreground">
          Upload bank statements and match transactions
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Upload Statement</CardTitle>
            <CardDescription>Import CSV from your bank (Format: Date, Description, Amount)</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
                <label htmlFor="recon-account" className="text-sm font-medium">Select Account</label>
                <Select onValueChange={setSelectedAccountId} value={selectedAccountId}>
                  <SelectTrigger id="recon-account">
                    <SelectValue placeholder="Select Bank Account" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.accountName} ({acc.bankName})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
            </div>

            <div className="space-y-2">
                 <label htmlFor="recon-file" className="text-sm font-medium">CSV File</label>
                 <Input 
                    id="recon-file"
                    type="file" 
                    accept=".csv"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                 />
            </div>

            <Button 
                className="w-full" 
                onClick={handleUpload} 
                disabled={uploading || !file || !selectedAccountId}
            >
                {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                Upload & Reconcile
            </Button>
          </CardContent>
        </Card>

        <Card>
           <CardHeader>
               <CardTitle>How it works</CardTitle>
           </CardHeader>
           <CardContent>
               <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
                   <li>Choose the bank account and upload its CSV statement.</li>
                   <li>Lines already imported are skipped, so re-uploading is safe.</li>
                   <li>Lines are matched to ledger entries by amount and date.</li>
                   <li>You then review and confirm the matches on the account's page.</li>
               </ol>
           </CardContent>
        </Card>
      </div>
      
      {/* Existing Accounts List */}
      <h2 className="text-xl font-semibold mt-8">Accounts</h2>
      {loading ? (
        <Loader2 className="h-8 w-8 animate-spin" aria-label="Loading bank accounts" />
      ) : loadError && accounts.length === 0 ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-sm font-medium text-destructive-strong">
            Bank accounts could not be loaded.
          </p>
          <p className="text-xs text-muted-foreground">{loadError}</p>
          <Button type="button" size="sm" variant="outline" onClick={fetchAccounts}>
            Try again
          </Button>
        </div>
      ) : accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">No bank accounts have been set up yet.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {accounts.map((acc) => (
            // A link, so it works with the keyboard and opens in a new tab
            <Link
              key={acc.id}
              href={`/dashboard/finance/reconciliation/${acc.id}`}
              className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Card className="h-full transition-colors hover:bg-muted/50">
                <CardHeader className="pb-2">
                  <CardTitle className="text-lg">{acc.accountName}</CardTitle>
                  <CardDescription>{acc.bankName}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">
                    {formatCurrency(acc.balance, acc.currency || "KES")}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">Current Balance</div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
