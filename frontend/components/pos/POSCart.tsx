// frontend/components/pos/POSCart.tsx
"use client";

import React from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Trash2 } from "lucide-react";
import { POSCartItem } from "./POSCartItem";
import { CartItem } from "@/app/dashboard/pos/page";

interface POSCartProps {
  cart: CartItem[];
  onUpdateQuantity: (productId: string, quantity: number) => void;
  onUpdateDiscount: (productId: string, discount: number, isPercent?: boolean) => void;
  onRemove: (productId: string) => void;
  onClear: () => void;

  docMode?: "SALE" | "DRAFT" | "QUOTE";
  editingDocId?: string | null;
  /** Drafts and quotes: edit line prices; below-catalogue prices need an approved override. */
  onUpdatePrice?: (productId: string, price: number) => void;
  priceStatusFor?: (item: CartItem) => "none" | "needed" | "pending" | "approved";
  onRequestOverride?: (item: CartItem) => void;
}

export const POSCart: React.FC<POSCartProps> = ({
  cart,
  onUpdateQuantity,
  onUpdateDiscount,
  onRemove,
  onClear,
  docMode = "SALE",
  editingDocId = null,
  onUpdatePrice,
  priceStatusFor,
  onRequestOverride,
}) => {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      {/* Integrated Cart Header */}
      <div className="flex items-center justify-between border-b border-border/70 bg-muted/30 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <h3 className="text-sm font-semibold text-foreground">Cart</h3>
          <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
            {cart.length} {cart.length === 1 ? "item" : "items"}
          </span>
        </div>

        {cart.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onClear}
            className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="mr-1.5 h-3.5 w-3.5" />
            Clear cart
          </Button>
        )}
      </div>

      {/* Cart Content */}
      {cart.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
          <p className="text-sm font-medium text-foreground">Cart is empty</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Search a product by name or SKU, or scan a barcode to add items.
          </p>
        </div>
      ) : (
        <div className="max-h-[calc(100vh-260px)] min-h-[260px] overflow-auto">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-muted/60 backdrop-blur-sm">
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-[18%] pl-4 text-xs">Item code</TableHead>
                <TableHead className="w-[32%] text-xs">Name</TableHead>
                <TableHead className="w-[12%] text-center text-xs">Qty</TableHead>
                <TableHead className="text-right text-xs">Price</TableHead>
                <TableHead className="w-[10%] text-right text-xs">Discount</TableHead>
                <TableHead className="w-[16%] text-right text-xs">Total</TableHead>
                <TableHead className="w-[6%] pr-4">
                  <span className="sr-only">Remove</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cart.map((item) => (
                <POSCartItem
                  key={item.productId}
                  item={item}
                  onUpdateQuantity={onUpdateQuantity}
                  onUpdateDiscount={onUpdateDiscount}
                  onRemove={onRemove}
                  editablePrice={docMode !== "SALE" && !!onUpdatePrice}
                  onUpdatePrice={onUpdatePrice}
                  priceStatus={priceStatusFor ? priceStatusFor(item) : "none"}
                  onRequestOverride={onRequestOverride}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
};
