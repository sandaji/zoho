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
    <div className="space-y-2">
      {/* Header */}
      <div className="flex items-center justify-between">
        {/* {docMode !== "SALE" && (
          <div className="text-lg text-primary">
            <span className="font-semibold">
              Sales {docMode === "DRAFT" ? "Draft" : "Quotation"}
            </span>
             {editingDocId && ` - Editting: ${editingDocId}`} 
          </div>
        )} */}
        <div className="flex items-baseline gap-3">
          <h3 className="font-semibold text-foreground">Cart</h3>
          <span className="text-sm text-muted-foreground">
            {cart.length} {cart.length === 1 ? "item" : "items"}
          </span>
        </div>

        {cart.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onClear}
            className="text-destructive hover:bg-destructive/10"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            Clear cart
          </Button>
        )}
      </div>

      {/* Cart Content */}
      {cart.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cart is empty</p>
      ) : (
        <div className="max-h-[500px] overflow-auto table-auto">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-muted/80 backdrop-blur-sm">
              <TableRow>
                <TableHead className="w-[20%]">Item code</TableHead>
                <TableHead className="w-[30%]">Name</TableHead>
                <TableHead className="text-center w-[10%]">Qty</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead className="text-right w-[5%]">Discount</TableHead>
                <TableHead className="text-right w-[20%]">Total</TableHead>
                <TableHead className="w-[5%]">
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
