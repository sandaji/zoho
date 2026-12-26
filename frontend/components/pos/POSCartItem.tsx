// frontend/components/pos/POSCartItem.tsx
"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TableCell, TableRow } from "@/components/ui/table";
import { Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { CartItem } from "@/app/dashboard/pos/page";
import { formatCurrency } from "@/lib/utils";

interface POSCartItemProps {
  item: CartItem;
  onUpdateQuantity: (productId: string, quantity: number) => void;
  onUpdateDiscount: (productId: string, discount: number, isPercent?: boolean) => void;
  onRemove: (productId: string) => void;
  /** Drafts and quotes may price a line; sales always use the catalogue price. */
  editablePrice?: boolean;
  onUpdatePrice?: (productId: string, price: number) => void;
  /** Where a below-catalogue price stands: none, needed (ask), pending (waiting), approved. */
  priceStatus?: "none" | "needed" | "pending" | "approved";
  onRequestOverride?: (item: CartItem) => void;
}

export const POSCartItem: React.FC<POSCartItemProps> = ({
  item,
  onUpdateQuantity,
  onUpdateDiscount,
  onRemove,
  editablePrice = false,
  onUpdatePrice,
  priceStatus = "none",
  onRequestOverride,
}) => {
  // Typing is kept as text so a half-typed number ("12.") is not rewritten under the cursor.
  const [priceText, setPriceText] = useState(String(item.unit_price));
  React.useEffect(() => {
    setPriceText(String(item.unit_price));
  }, [item.unit_price]);
  // Item-specific discount state (not shared with other items)
  const [isDiscountDialogOpen, setIsDiscountDialogOpen] = useState(false);
  const [discountValue, setDiscountValue] = useState(item.discount_percent.toFixed(2));
  const [discountType, setDiscountType] = useState<"percent" | "amount">("percent");

  const lineTotal = item.quantity * item.unit_price - item.discount;

  const handleApplyDiscount = () => {
    const value = parseFloat(discountValue);
    if (isNaN(value) || value < 0) return;

    onUpdateDiscount(item.productId, value, discountType === "percent");
    setIsDiscountDialogOpen(false);
    // Reset to current item state
    setDiscountValue(item.discount_percent.toFixed(2));
    setDiscountType("percent");
  };

  const handleOpenDiscountDialog = () => {
    setDiscountValue(item.discount_percent.toFixed(2));
    setDiscountType("percent");
    setIsDiscountDialogOpen(true);
  };

  return (
    <TableRow className="odd:bg-muted/25 even:bg-transparent border-b border-border/50 hover:bg-accent/70">
      <TableCell className="text-xs text-muted-foreground">{item.sku}</TableCell>
      <TableCell>
        <div>
          <p className="font-medium text-foreground">{item.name}</p>
        </div>
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-center gap-2">
          <Input
            type="number"
            value={item.quantity}
            onChange={(e) => onUpdateQuantity(item.productId, parseInt(e.target.value) || 0)}
            className="w-16 text-center h-8"
            aria-label={`Quantity of ${item.name}`}
            min="1"
            max={item.available}
          />
        </div>
      </TableCell>
      <TableCell className="text-right font-medium tabular-nums">
        <div className="flex flex-col items-end gap-1">
          {editablePrice && onUpdatePrice ? (
            <Input
              type="number"
              min="0"
              step="0.01"
              value={priceText}
              onChange={(e) => {
                setPriceText(e.target.value);
                const n = parseFloat(e.target.value);
                if (Number.isFinite(n) && n >= 0) onUpdatePrice(item.productId, n);
              }}
              className="h-8 w-24 text-right"
              aria-label={`Price of ${item.name}`}
            />
          ) : (
            <span>{item.unit_price.toLocaleString("en-KE")}</span>
          )}
          {/* A lower price or any discount needs an approved request before the sale or document is saved. */}
          {priceStatus !== "none" && (
            <div className="text-[11px] font-normal leading-tight">
              {item.catalog_price != null && (
                <span className="block text-muted-foreground">
                  List {item.catalog_price.toLocaleString("en-KE")}
                </span>
              )}
              {priceStatus === "approved" && <span className="block text-success">Approved</span>}
              {priceStatus === "pending" && <span className="block text-warning">Awaiting approval</span>}
              {priceStatus === "needed" && (
                <button
                  type="button"
                  className="block text-primary underline"
                  onClick={() => onRequestOverride?.(item)}
                >
                  Request approval
                </button>
              )}
            </div>
          )}
        </div>
      </TableCell>
      <TableCell className="text-right">
        <Dialog open={isDiscountDialogOpen} onOpenChange={setIsDiscountDialogOpen}>
          <DialogTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 px-2 tabular-nums"
              onClick={handleOpenDiscountDialog}
              aria-label={`Discount on ${item.name}`}
            >
              {item.discount > 0 ? (
                <span className="font-medium text-success">{item.discount.toLocaleString("en-KE")}</span>
              ) : (
                <span className="text-muted-foreground">Add</span>
              )}
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Discount for {item.name}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div>
                <Label>Discount type</Label>
                <div className="flex gap-2 mt-2">
                  <Button
                    type="button"
                    variant={discountType === "percent" ? "default" : "outline"}
                    className="flex-1"
                    onClick={() => setDiscountType("percent")}
                  >
                    Percent
                  </Button>
                  <Button
                    type="button"
                    variant={discountType === "amount" ? "default" : "outline"}
                    className="flex-1"
                    onClick={() => setDiscountType("amount")}
                  >
                    Amount (KSh)
                  </Button>
                </div>
              </div>
              <div>
                <Label>{discountType === "percent" ? "Discount (%)" : "Discount (KSh)"}</Label>
                <Input
                  type="number"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  placeholder={discountType === "percent" ? "0-100" : "Amount"}
                  className="mt-2"
                />
              </div>
              <div className="text-sm text-muted-foreground">
                Line total: {formatCurrency(item.quantity * item.unit_price)}
                <br />
                After discount: {formatCurrency(lineTotal)}
              </div>
              <Button onClick={handleApplyDiscount} className="w-full">
                Apply discount
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </TableCell>
      <TableCell className="text-right font-semibold tabular-nums text-foreground">
        {lineTotal.toLocaleString("en-KE")}
      </TableCell>
      <TableCell className="text-center">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => onRemove(item.productId)}
          aria-label={`Remove ${item.name}`}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </TableCell>
    </TableRow>
  );
};
