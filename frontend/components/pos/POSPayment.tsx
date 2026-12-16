// frontend/components/pos/POSPayment.tsx
"use client";

import React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  CreditCard,
  Banknote,
  Smartphone,
  FileText,
  Building2,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

type PaymentMethod = "cash" | "card" | "mpesa" | "cheque" | "bank_transfer" | "credit";

interface POSPaymentProps {
  subtotal: number;
  tax: number;
  /** Sum of per-item discounts already applied on individual cart lines (display only). */
  totalDiscount: number;
  /** Whole-order discount amount — separate from any per-item discounts. */
  orderDiscount: number;
  setOrderDiscount: (amount: number) => void;
  grandTotal: number;
  paymentMethod: PaymentMethod;
  setPaymentMethod: (method: PaymentMethod) => void;
  amountTendered: number;
  setAmountTendered: (amount: number) => void;
  paymentReference: string;
  setPaymentReference: (reference: string) => void;
  paymentConfirmed: boolean;
  setPaymentConfirmed: (confirmed: boolean) => void;
  changeAmount: number;
  onCheckout: () => void;
  loading: boolean;
  cartCount: number;
  notes: string;
  setNotes: (notes: string) => void;
  docMode?: "SALE" | "DRAFT" | "QUOTE";
  onSaveDocument?: () => void;
  onConvertDocument?: () => void;
  canConvertDocument?: boolean;
  /** Where an order discount stands: it needs an approved request before the sale can be completed. */
  orderDiscountStatus?: "none" | "needed" | "pending" | "approved";
  onRequestOrderDiscount?: () => void;
}

export const POSPayment: React.FC<POSPaymentProps> = ({
  subtotal,
  tax,
  totalDiscount,
  orderDiscount,
  setOrderDiscount,
  grandTotal,
  paymentMethod,
  setPaymentMethod,
  amountTendered,
  setAmountTendered,
  paymentReference,
  setPaymentReference,
  paymentConfirmed,
  setPaymentConfirmed,
  changeAmount,
  onCheckout,
  loading,
  cartCount,
  notes,
  setNotes,
  docMode = "SALE",
  onSaveDocument,
  onConvertDocument,
  canConvertDocument = false,
  orderDiscountStatus = "none",
  onRequestOrderDiscount,
}) => {
  const paymentMethods = [
    { value: "cash", label: "Cash", icon: Banknote, color: "bg-green-100 text-green-700" },
    { value: "card", label: "Card", icon: CreditCard, color: "bg-blue-100 text-blue-700" },
    { value: "mpesa", label: "M-Pesa", icon: Smartphone, color: "bg-emerald-100 text-emerald-700" },
    { value: "cheque", label: "Cheque", icon: FileText, color: "bg-purple-100 text-purple-700" },
    {
      value: "bank_transfer",
      label: "Bank",
      icon: Building2,
      color: "bg-indigo-100 text-indigo-700",
    },
    { value: "credit", label: "Credit", icon: FileText, color: "bg-amber-100 text-amber-700" },
  ];

  // Payment controls (tax line, order discount, payment method, cash tendered)
  // are needed both for a direct sale and when converting a draft/quote to an
  // invoice. They were previously gated on `canConvertDocument` alone, which is
  // never true in plain SALE mode — so a cashier could not take payment.
  const showPaymentControls = docMode === "SALE" || canConvertDocument;

  // Credit needs an invoice with an outstanding balance, so it is only offered
  // when converting a document — a direct sale is always paid in full.
  const availableMethods =
    docMode === "SALE" ? paymentMethods.filter((m) => m.value !== "credit") : paymentMethods;
  const needsExternalConfirmation = paymentMethod !== "cash" && paymentMethod !== "credit";
  const externalPaymentReady = paymentConfirmed && !!paymentReference.trim();

  const quickAmounts = [
    { label: "Exact", value: grandTotal },
    { label: "1000", value: 1000 },
    { label: "2000", value: 2000 },
    { label: "5000", value: 5000 },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-border/50 pb-3">
        <CreditCard className="h-5 w-5 text-primary" />
        <h3 className="font-semibold text-foreground">Payment & Checkout</h3>
      </div>

      {/* Order Summary - Strong Emerald */}
      <div className="space-y-2 rounded-xl border border-primary/15 bg-primary/5 p-4">
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Subtotal (excl. VAT)</span>
          <span className="font-medium text-foreground">{formatCurrency(subtotal)}</span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">VAT</span>
          <span className="font-medium text-foreground">{formatCurrency(tax)}</span>
        </div>
        {/* Always shown, 0 unless an item, order or promotion discount applies. */}
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Discount</span>
          <span className="font-medium text-foreground">
            {totalDiscount + orderDiscount > 0 ? "-" : ""}
            {formatCurrency(totalDiscount + orderDiscount)}
          </span>
        </div>
        {showPaymentControls && <Separator className="my-2 bg-primary/20" />}
        <div className="flex justify-between text-lg font-bold">
          <span className="text-foreground">Total</span>
          <span className="text-2xl text-primary">{formatCurrency(grandTotal)}</span>
        </div>
      </div>

      {/* Whole-Order Discount — separate from per-item discounts above */}
      {showPaymentControls && <div className="space-y-2">
        <Label htmlFor="orderDiscount" className="text-sm font-semibold text-foreground">
          Order Discount (KES)
        </Label>
        <Input
          id="orderDiscount"
          type="number"
          value={orderDiscount || ""}
          onChange={(e) => setOrderDiscount(Math.max(0, parseFloat(e.target.value) || 0))}
          placeholder="0"
          className="border-border/70 bg-background/70"
          min="0"
          step="1"
        />
        {orderDiscountStatus === "needed" && (
          <p className="text-xs text-amber-700">
            Discounts need approval.{" "}
            <button type="button" className="text-primary underline" onClick={onRequestOrderDiscount}>
              Request approval
            </button>
          </p>
        )}
        {orderDiscountStatus === "pending" && (
          <p className="text-xs text-amber-700">Awaiting approval. It will unlock here once approved.</p>
        )}
        {orderDiscountStatus === "approved" && <p className="text-xs text-success">Discount approved.</p>}
      </div>}

      {/* Payment Method */}
      {showPaymentControls && <div className="space-y-2">
        <Label className="text-sm font-semibold text-foreground">Payment Method</Label>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              className="w-full justify-start border-border/70 bg-background/70"
            >
              {paymentMethods.find((m) => m.value === paymentMethod)?.label ||
                "Select Payment Method"}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-sm font-semibold">
                Select Payment Method
              </DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={paymentMethod}
                onValueChange={(value) => setPaymentMethod(value as PaymentMethod)}
              >
                {availableMethods.map((method) => {
                  const Icon = method.icon;
                  return (
                    <DropdownMenuRadioItem
                      value={method.value}
                      key={method.value}
                      className="flex items-center gap-2"
                    >
                      <Icon className="h-4 w-4" />
                      <span>{method.label}</span>
                    </DropdownMenuRadioItem>
                  );
                })}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>}

      {showPaymentControls && needsExternalConfirmation && (
        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
          <div>
            <Label htmlFor="paymentReference" className="text-sm font-semibold text-foreground">
              Payment reference
            </Label>
            <Input
              id="paymentReference"
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
              placeholder="M-Pesa code, card slip, cheque number…"
              maxLength={120}
              className="mt-2 bg-background"
            />
          </div>
          <label htmlFor="paymentConfirmed" className="flex items-start gap-2 text-sm text-foreground">
            <input
              id="paymentConfirmed"
              type="checkbox"
              checked={paymentConfirmed}
              onChange={(e) => setPaymentConfirmed(e.target.checked)}
              className="mt-1 accent-primary"
            />
            <span>I confirm this payment has been received and verified.</span>
          </label>
        </div>
      )}

      {/* Cash Payment Details */}
      {docMode === "SALE" && paymentMethod === "cash" && (
        <div className="space-y-3 rounded-xl border border-border/60 bg-muted/35 p-4">
          <div>
            <Label htmlFor="amountTendered" className="text-sm font-semibold text-foreground">
              Amount Tendered
            </Label>
            <Input
              id="amountTendered"
              type="number"
              value={amountTendered || ""}
              onChange={(e) => setAmountTendered(parseFloat(e.target.value) || 0)}
              placeholder="0.00"
              className="mt-2 border-border/70 bg-background/70 text-lg font-bold"
              min="0"
              step="0.01"
            />
          </div>

          {/* Quick Amount Buttons */}
          <div className="grid grid-cols-4 gap-2">
            {quickAmounts.map((amount) => (
              <Button
                key={amount.label}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAmountTendered(amount.value)}
                className="border-border/70 text-xs hover:bg-primary/10"
              >
                {amount.label}
              </Button>
            ))}
          </div>

          {/* Change Amount */}
          {amountTendered > 0 && (
            <div className="rounded-lg border border-border/50 bg-card p-3">
              <div className="flex justify-between items-center">
                <span className="text-sm font-medium text-muted-foreground">Change Due</span>
                <span
                  className={`text-2xl font-bold ${
                    changeAmount < 0 ? "text-destructive" : "text-success"
                  }`}
                >
                  {formatCurrency(changeAmount)}
                </span>
              </div>
              {amountTendered < grandTotal && (
                <p className="text-xs text-red-600 mt-1">Insufficient amount tendered</p>
              )}
            </div>
          )}
        </div>
      )}

      {canConvertDocument && docMode !== "SALE" && (
        <div className="space-y-2 rounded-lg border border-border/60 bg-muted/30 p-3">
          <Label htmlFor="invoiceAmountPaid">Amount received (KES)</Label>
          <Input id="invoiceAmountPaid" type="number" min="0" step="1" value={amountTendered || ""} onChange={(e) => setAmountTendered(Math.max(0, Number(e.target.value) || 0))} placeholder="0" />
          <p className="text-xs text-muted-foreground">Outstanding balance and any change are calculated automatically.</p>
        </div>
      )}

      {/* Notes */}
      {docMode !== "SALE" && <div>
        <Label htmlFor="notes" className="text-xs text-emerald-700">
          Notes (Optional)
        </Label>
        <Textarea
          id="notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Add sale notes..."
          className="mt-1 resize-none border-border/70 bg-background/70"
          rows={2}
        />
      </div>}

      {/* Checkout Button - changes based on document mode */}
      {docMode === "SALE" ? (
        <Button
          onClick={onCheckout}
          disabled={
            loading || cartCount === 0 || (paymentMethod === "cash" && amountTendered < grandTotal)
            || (needsExternalConfirmation && !externalPaymentReady)
            || orderDiscountStatus === "needed" || orderDiscountStatus === "pending"
          }
          className="h-14 w-full text-lg font-bold"
          size="lg"
        >
          {loading ? (
            <>
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Processing...
            </>
          ) : (
            <>
              <CheckCircle2 className="mr-2 h-5 w-5" />
              Complete Sale
            </>
          )}
        </Button>
      ) : (
        <>
        <Button
          onClick={onSaveDocument}
          disabled={loading || cartCount === 0}
          className="w-full h-14 text-lg font-bold bg-blue-600 hover:bg-blue-700"
          size="lg"
        >
          {loading ? (
            <>
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Saving...
            </>
          ) : (
            <>
              <FileText className="mr-2 h-5 w-5" />
              Save {docMode === "DRAFT" ? "Draft" : "Quote"}
            </>
          )}
        </Button>
        {canConvertDocument && (
          <Button
            onClick={onConvertDocument}
            disabled={
              loading ||
              cartCount === 0 ||
              (amountTendered > 0 && needsExternalConfirmation && !externalPaymentReady)
            }
            variant="outline"
            className="w-full h-12"
          >
            Convert to Invoice
          </Button>
        )}
        </>
      )}

      {/* Keyboard Shortcut Hints */}
      <div className="text-xs text-center text-emerald-700 space-y-1">
        {canConvertDocument ? (
          <p>F9: Convert to Invoice • F4: Clear Cart • ESC: Focus Search</p>
        ) : docMode === "SALE" ? (
          <p>F4: Clear Cart • ESC: Focus Search</p>
        ) : (
          <p>F4: Clear Cart • ESC: Focus Search</p>
        )}
      </div>
    </div>
  );
};
