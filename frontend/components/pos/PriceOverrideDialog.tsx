// frontend/components/pos/PriceOverrideDialog.tsx
"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { workflowService } from "@/lib/workflow.service";
import { useToast } from "@/lib/toast-context";
import type { CartItem } from "@/app/dashboard/pos/page";

interface Props {
  /** A cart line priced below list or carrying a discount. */
  item: CartItem | null;
  /** A discount on the whole order (KSh). Use instead of `item`. */
  orderAmount?: number | null;
  onClose: () => void;
  /** Called after the request is filed so the page can refresh its list. */
  onRequested: () => void;
}

/** What the customer pays per unit after the line discount. */
export function netUnitPrice(item: CartItem): number {
  const value = Math.floor(item.quantity * item.unit_price) - Math.max(0, Math.floor(item.discount || 0));
  return item.quantity > 0 ? value / item.quantity : 0;
}

export function PriceOverrideDialog({ item, orderAmount = null, onClose, onRequested }: Props) {
  const { toast } = useToast();
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const open = !!item || orderAmount != null;

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const submit = async () => {
    if (reason.trim().length < 3) {
      toast("Give a reason for the discount", "warning");
      return;
    }
    setSubmitting(true);
    try {
      const wf = item
        ? await workflowService.requestPriceOverride({
            productId: item.productId,
            requestedPrice: Math.round(netUnitPrice(item) * 10000) / 10000,
            quantity: item.quantity,
            reason: reason.trim(),
            kind: item.discount > 0 ? "DISCOUNT" : undefined,
          })
        : await workflowService.requestOrderDiscount({ amount: orderAmount ?? 0, reason: reason.trim() });
      toast(`Request ${wf.instanceNumber} sent. Track it under Approvals.`, "success");
      onRequested();
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not send the request", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !submitting && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{item ? "Request price or discount approval" : "Request order discount approval"}</DialogTitle>
          <DialogDescription>
            {item
              ? `${item.name}: ${item.quantity} at a net ${netUnitPrice(item).toFixed(2)} each (list price ${item.catalog_price ?? "n/a"}).`
              : `A discount of KSh ${(orderAmount ?? 0).toLocaleString("en-KE")} on the whole order.`}{" "}
            Once approved, complete the sale or save the document. An approval covers up to this amount and quantity and is used once.{" "}
            <Link href="/dashboard/approvals" className="text-primary underline">
              Open Approvals
            </Link>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="override-reason">Reason</Label>
          <Input
            id="override-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. bulk order, matching competitor quote"
            maxLength={500}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={submitting}>
            {submitting ? "Sending..." : "Send request"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
