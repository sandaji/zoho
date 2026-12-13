// frontend/components/pos/POSCartItem.tsx
"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableCell, TableRow } from "@/components/ui/table";
import { Trash2, Plus, Minus, Percent, DollarSign } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
      <TableCell>
        <div>
          <p className="text-xs font-bold text-foreground">{item.sku}</p>
          {/*   <Badge
             variant="success"
            className="mt-1 text-xs bg-green-400/10 px-1 py-1 text-green-400"
          >
             {item.available} Available 
          </Badge>*/}
        </div>
      </TableCell>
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
            min="1"
            max={item.available}
          />
        </div>
      </TableCell>
      <TableCell className="text-right font-medium">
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
            />
          ) : (
            <span>{item.unit_price}</span>
          )}
          {/* A lower price or any discount needs an approved request before the sale or document is saved. */}
          {priceStatus !== "none" && (
            <div className="text-[11px] font-normal leading-tight">
              {item.catalog_price != null && (
                <span className="text-muted-foreground">List {item.catalog_price}</span>
              )}
              {priceStatus === "approved" && <span className="ml-1 text-success">· approved</span>}
              {priceStatus === "pending" && <span className="ml-1 text-amber-600">· awaiting approval</span>}
              {priceStatus === "needed" && (
                <button
                  type="button"
                  className="ml-1 text-primary underline"
                  onClick={() => onRequestOverride?.(item)}
                >
                  needs approval - request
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
              className="h-8 px-2"
              onClick={handleOpenDiscountDialog}
            >
              {item.discount > 0 ? (
                <span className="font-medium text-success">{item.discount}</span>
              ) : (
                <span className="text-muted-foreground">0</span>
              )}
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Apply Discount to {item.name}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div>
                <Label>Discount Type</Label>
                <div className="flex gap-2 mt-2">
                  <Button
                    type="button"
                    variant={discountType === "percent" ? "default" : "outline"}
                    className="flex-1"
                    onClick={() => setDiscountType("percent")}
                  >
                    <Percent className="h-4 w-4 mr-2" />
                    Percentage
                  </Button>
                  <Button
                    type="button"
                    variant={discountType === "amount" ? "default" : "outline"}
                    className="flex-1"
                    onClick={() => setDiscountType("amount")}
                  >
                    <DollarSign className="h-4 w-4 mr-2" />
                    Fixed Amount
                  </Button>
                </div>
              </div>
              <div>
                <Label>Discount Value</Label>
                <Input
                  type="number"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  placeholder={discountType === "percent" ? "0-100" : "Amount"}
                  className="mt-2"
                />
              </div>
              <div className="text-sm text-slate-600 bg-slate-50 p-3 rounded">
                Line Total: {formatCurrency(item.quantity * item.unit_price)}
                <br />
                After Discount: {formatCurrency(lineTotal)}
              </div>
              <Button onClick={handleApplyDiscount} className="w-full">
                Apply Discount
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </TableCell>
      <TableCell className="text-center font-medium text-foreground">{lineTotal}</TableCell>
      <TableCell className="text-center">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => onRemove(item.productId)}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </TableCell>
    </TableRow>
  );
};
