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
  item: CartItem | null;
  onClose: () => void;
  /** Called after the request is filed so the page can refresh its list. */
  onRequested: () => void;
}

export function PriceOverrideDialog({ item, onClose, onRequested }: Props) {
  const { toast } = useToast();
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (item) setReason("");
  }, [item]);

  const submit = async () => {
    if (!item) return;
    if (reason.trim().length < 3) {
      toast("Give a reason for the lower price", "warning");
      return;
    }
    setSubmitting(true);
    try {
      const wf = await workflowService.requestPriceOverride({
        productId: item.productId,
        requestedPrice: item.unit_price,
        quantity: item.quantity,
        reason: reason.trim(),
      });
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
    <Dialog open={!!item} onOpenChange={(o) => !o && !submitting && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request price override</DialogTitle>
          <DialogDescription>
            {item
              ? `${item.name}: ${item.quantity} at ${item.unit_price} (list price ${item.catalog_price ?? "n/a"}).`
              : ""}{" "}
            Once approved, save the document and the price is accepted. An approval covers up to this quantity and is used once.{" "}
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
