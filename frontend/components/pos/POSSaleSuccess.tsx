// frontend/components/pos/POSSaleSuccess.tsx
"use client";

import React, { useRef, useState } from "react";
import { useReactToPrint } from "react-to-print";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Printer, Mail, Download, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SaleData } from "@/app/dashboard/pos/page";
import { formatCurrency, safeFormatDate } from "@/lib/utils";
import { frontendEnv } from "@/lib/env";
import { API_ENDPOINTS, getApiUrl } from "@/lib/api-config";
import { getAuthHeadersWithToken } from "@/lib/api-utils";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { messagingService, type Channel } from "@/lib/messaging.service";
import { authFetch } from "@/lib/api-client";

interface POSSaleSuccessProps {
  isOpen: boolean;
  sale: SaleData;
  changeAmount: number;
  onNewSale: () => void;
}

export const POSSaleSuccess: React.FC<POSSaleSuccessProps> = ({
  isOpen,
  sale,
  changeAmount,
  onNewSale,
}) => {
  const receiptRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();
  const { token } = useAuth();
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [emailAddress, setEmailAddress] = useState(""); // recipient: an email address or a phone number
  const [channel, setChannel] = useState<Channel>(sale.customer?.phone ? "SMS" : "EMAIL");
  const [isLoadingEmail, setIsLoadingEmail] = useState(false);
  const [isLoadingPDF, setIsLoadingPDF] = useState(false);

  const handlePrint = useReactToPrint({
    contentRef: receiptRef,
    documentTitle: `Receipt-${sale.invoice_no}`,
  });

  const handleEmailReceipt = async () => {
    const to = emailAddress.trim();
    if (!to) {
      toast(channel === "EMAIL" ? "Please enter an email address" : "Please enter a phone number", "warning");
      return;
    }

    try {
      setIsLoadingEmail(true);
      // Queued through the messaging outbox: retried automatically if the provider is down.
      await messagingService.shareSale(sale.id, channel, to);

      toast("Receipt queued for sending", "success");
      setEmailDialogOpen(false);
      setEmailAddress("");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Failed to send receipt", "error");
    } finally {
      setIsLoadingEmail(false);
    }
  };

  const handleDownloadPDF = async () => {
    try {
      setIsLoadingPDF(true);
      const res = await authFetch(
        getApiUrl(`${API_ENDPOINTS.POS_SALES_BY_ID(sale.id)}/pdf?format=pdf`),
        {
          headers: getAuthHeadersWithToken(token || ""),
        },
      );

      // The server answers with a web page when it cannot build a PDF; never save that as .pdf.
      if (!res.ok || !res.headers.get("content-type")?.includes("application/pdf")) {
        throw new Error("Couldn't create the invoice PDF. Press Print and choose Save as PDF instead.");
      }

      // Create blob and trigger download
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `invoice-${sale.invoice_no}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

      toast("Invoice PDF downloaded successfully", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Failed to download PDF", "error");
    } finally {
      setIsLoadingPDF(false);
    }
  };

  return (
    // Closing (the X or Escape) moves on to the next sale; a stray click outside does nothing.
    <Dialog open={isOpen} onOpenChange={(open) => !open && onNewSale()}>
      <DialogContent
        className="flex max-h-[90vh] max-w-lg flex-col gap-4 sm:max-w-lg"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="text-xl">Sale complete</DialogTitle>
          <DialogDescription>Invoice {sale.invoice_no}</DialogDescription>
        </DialogHeader>

        {/* What the cashier needs now: the change to hand back, otherwise the total taken */}
        <div className="flex items-end justify-between gap-4">
          <span className="text-sm text-muted-foreground">
            {sale.payment_method === "cash" && changeAmount > 0
              ? `Change due on ${formatCurrency(sale.total)}`
              : "Total paid"}
          </span>
          <span className="text-3xl font-bold tabular-nums text-success">
            {formatCurrency(
              sale.payment_method === "cash" && changeAmount > 0 ? changeAmount : sale.total
            )}
          </span>
        </div>

        {/* Receipt preview scrolls; the actions below stay in view */}
        <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-border">
          <div ref={receiptRef} className="bg-white p-5 print:mx-auto print:max-w-[80mm] print:p-2">
            <ReceiptContent sale={sale} changeAmount={changeAmount} />
          </div>
        </div>

        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-2">
            <Button variant="outline" onClick={handlePrint}>
              <Printer className="mr-2 h-4 w-4" />
              Print
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setEmailAddress(channel === "EMAIL" ? "" : sale.customer?.phone ?? "");
                setEmailDialogOpen(true);
              }}
            >
              <Mail className="mr-2 h-4 w-4" />
              Send
            </Button>
            <Button variant="outline" onClick={handleDownloadPDF} disabled={isLoadingPDF}>
              {isLoadingPDF ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-2 h-4 w-4" />
              )}
              Invoice PDF
            </Button>
          </div>
          <Button autoFocus onClick={onNewSale} className="h-12 w-full text-lg font-bold">
            New sale
          </Button>
        </div>

          {/* Email Receipt Dialog */}
          <Dialog open={emailDialogOpen} onOpenChange={setEmailDialogOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Send receipt</DialogTitle>
                <DialogDescription>
                  Send the receipt for invoice {sale.invoice_no} by SMS, WhatsApp or email
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div>
                  <Label htmlFor="receipt-channel">Send by</Label>
                  <select
                    id="receipt-channel"
                    value={channel}
                    onChange={(e) => {
                      const c = e.target.value as Channel;
                      setChannel(c);
                      setEmailAddress(c === "EMAIL" ? "" : sale.customer?.phone ?? "");
                    }}
                    className="mt-2 h-9 w-full rounded-md border border-input bg-background px-3 text-sm [color-scheme:light] dark:[color-scheme:dark]"
                  >
                    <option value="SMS">SMS</option>
                    <option value="WHATSAPP">WhatsApp</option>
                    <option value="EMAIL">Email</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="email">{channel === "EMAIL" ? "Customer email" : "Customer phone"}</Label>
                  <Input
                    id="email"
                    type={channel === "EMAIL" ? "email" : "tel"}
                    placeholder={channel === "EMAIL" ? "customer@example.com" : "07XX XXX XXX"}
                    value={emailAddress}
                    onChange={(e) => setEmailAddress(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !isLoadingEmail) {
                        handleEmailReceipt();
                      }
                    }}
                    disabled={isLoadingEmail}
                    className="mt-2"
                  />
                </div>
                <div className="flex gap-3 justify-end">
                  <Button
                    variant="outline"
                    onClick={() => setEmailDialogOpen(false)}
                    disabled={isLoadingEmail}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={handleEmailReceipt}
                    disabled={isLoadingEmail || !emailAddress.trim()}
                  >
                    {isLoadingEmail ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Sending...
                      </>
                    ) : (
                      "Send"
                    )}
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
      </DialogContent>
    </Dialog>
  );
};

const amount = (value: number) =>
  value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Receipt Content Component for Printing
const ReceiptContent: React.FC<{
  sale: SaleData;
  changeAmount: number;
}> = ({ sale, changeAmount }) => {
  // Branch DB fields take priority — env vars are fallback
  const companyName = sale.branch?.name || frontendEnv.NEXT_PUBLIC_COMPANY_NAME;

  const companyAddress =
    sale.branch?.address ||
    (sale.branch?.city ? `${sale.branch.city}, Kenya` : frontendEnv.NEXT_PUBLIC_COMPANY_ADDRESS);

  const companyPhone = sale.branch?.phone || frontendEnv.NEXT_PUBLIC_COMPANY_PHONE;

  const companyEmail = frontendEnv.NEXT_PUBLIC_COMPANY_EMAIL;
  const companyPin = frontendEnv.NEXT_PUBLIC_COMPANY_PIN;

  return (
    <div className="receipt-content space-y-4 font-mono text-sm">
      {/* Header */}
      <div className="text-center space-y-1">
        <h2 className="text-2xl font-bold">{companyName}</h2>
        <p className="text-xs">{companyAddress}</p>
        <p className="text-xs">Tel: {companyPhone}</p>
        <p className="text-xs">Email: {companyEmail}</p>
      </div>

      <Separator />

      {/* Invoice Info */}
      <div className="space-y-1 text-xs">
        <div className="flex justify-between">
          <span>Invoice No:</span>
          <span className="font-bold">{sale.invoice_no}</span>
        </div>
        <div className="flex justify-between">
          <span>Date:</span>
          <span>
            {safeFormatDate(sale.created_at, { dateStyle: "medium", timeStyle: "short" })}
          </span>
        </div>
        {sale.customer && (
          <>
            <div className="flex justify-between">
              <span>Customer:</span>
              <span>{sale.customer.name}</span>
            </div>
            {sale.customer.phone && (
              <div className="flex justify-between">
                <span>Phone:</span>
                <span>{sale.customer.phone}</span>
              </div>
            )}
          </>
        )}
      </div>

      <Separator />

      {/* Items */}
      <div className="space-y-2">
        <div className="flex justify-between font-bold text-xs border-b pb-1">
          <span>Item</span>
          <span>Total (KSh)</span>
        </div>
        {sale.items.map((item, index) => {
          // The totals section subtracts the combined line and order discounts,
          // so show item amounts before line discounts here to avoid subtracting
          // the line discounts twice on the printed receipt.
          // Prices include VAT, so subtotal (ex-VAT) + tax is the line amount.
          const lineTotal =
            item.subtotal !== undefined && item.tax_amount !== undefined
              ? item.subtotal + item.tax_amount
              : Math.floor(item.quantity * item.unit_price);
          // Name on its own line so long amounts can never overlap, on screen or on a narrow slip.
          return (
            <div key={index} className="text-xs">
              <div>{item.name}</div>
              <div className="flex justify-between gap-2">
                <span>
                  {item.quantity} x {amount(item.unit_price)}
                </span>
                <span>{amount(lineTotal)}</span>
              </div>
            </div>
          );
        })}
      </div>

      <Separator />

      {/* Totals */}
      <div className="space-y-1 text-xs">
        <div className="flex justify-between">
          <span>Subtotal (excl. VAT):</span>
          <span>{formatCurrency(sale.subtotal)}</span>
        </div>
        <div className="flex justify-between">
          <span>VAT:</span>
          <span>{formatCurrency(sale.tax)}</span>
        </div>
        <div className="flex justify-between">
          <span>Discount:</span>
          <span>
            {sale.discount > 0 ? "-" : ""}
            {formatCurrency(sale.discount)}
          </span>
        </div>
        <Separator className="my-2" />
        <div className="flex justify-between font-bold text-base">
          <span>TOTAL:</span>
          <span>{formatCurrency(sale.total)}</span>
        </div>
        <div className="flex justify-between">
          <span>Payment Method:</span>
          <span className="uppercase">{sale.payment_method}</span>
        </div>
        {sale.payment_reference && (
          <div className="flex justify-between gap-2">
            <span>Payment Reference:</span>
            <span className="break-all text-right">{sale.payment_reference}</span>
          </div>
        )}
        {sale.payment_method !== "cash" && (
          <div className="flex justify-between">
            <span>Amount Paid:</span>
            <span>{formatCurrency(sale.amount_paid)}</span>
          </div>
        )}
        {sale.payment_method === "cash" && (
          <>
            {/* The server records the amount applied to the sale; the slip shows the cash handed over. */}
            <div className="flex justify-between">
              <span>Cash received:</span>
              <span>{formatCurrency(sale.total + Math.max(0, changeAmount))}</span>
            </div>
            {changeAmount > 0 && (
              <div className="flex justify-between font-bold">
                <span>Change:</span>
                <span>{formatCurrency(changeAmount)}</span>
              </div>
            )}
          </>
        )}
      </div>

      <Separator />

      {/* Footer */}
      <div className="text-center space-y-1 text-xs">
        <p className="font-bold">Thank you for your business!</p>
        <p>Goods sold are not returnable</p>
        <p>VAT Reg: {companyPin}</p>
      </div>
    </div>
  );
};
