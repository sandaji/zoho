// app/dashboard/inventory/components/quick-actions.tsx
"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { AddProductDialog } from "./add-product-dialog";

export function QuickActions({ onProductAdded }: { onProductAdded?: () => void }) {
  const [isAddProductOpen, setIsAddProductOpen] = useState(false);

  const handleProductAdded = () => {
    setIsAddProductOpen(false);
    onProductAdded?.();
  };

  return (
    <>
      <AddProductDialog
        open={isAddProductOpen}
        onOpenChange={setIsAddProductOpen}
        onProductAdded={handleProductAdded}
      />
      
      <Button onClick={() => setIsAddProductOpen(true)}>
        <Plus className="mr-2 h-4 w-4" />
        Add item
      </Button>
    </>
  );
}
