// app/dashboard/inventory/components/quick-actions.tsx
"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus, Package } from "lucide-react";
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
      
      <div className="space-y-6">
      {/* Quick Actions Card */}
      <Card className="bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 shadow-sm">
        <CardHeader className="pb-4">
          <div className="space-y-1">
            <CardTitle className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <div className="w-8 h-8 bg-blue-100 dark:bg-blue-900/30 rounded-lg flex items-center justify-center">
                <Package className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              </div>
              Quick Actions
            </CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <Button onClick={() => setIsAddProductOpen(true)} className="w-full">
            <Plus className="h-4 w-4 mr-2" />
            Add New Item
          </Button>
        </CardContent>
      </Card>
    </div>
    </>
  );
}