import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AlertTriangle, Package } from "lucide-react";

interface InventoryItem {
  id: string;
  itemCode: string;
  name: string;
  category: string;
  currentStock: number;
  unit: string;
  status: "in_stock" | "low_stock" | "out_of_stock";
}

interface LowStockItemsProps {
  items: InventoryItem[];
}

export function LowStockItems({ items }: LowStockItemsProps) {
  const hasAlerts = items.length > 0;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            {hasAlerts ? (
              <AlertTriangle className="h-4 w-4 text-warning-strong" />
            ) : (
              <Package className="h-4 w-4 text-success" />
            )}
            Stock alerts
          </CardTitle>
          <CardDescription className="mt-1">
            {hasAlerts
              ? "Items that need replenishment."
              : "All items on this page are adequately stocked."}
          </CardDescription>
        </div>
        {hasAlerts && <Badge variant="warning">{items.length}</Badge>}
      </CardHeader>
      {hasAlerts && (
        <CardContent className="pt-0">
          <div className="divide-y">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{item.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {item.itemCode} · {item.category}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <Badge
                    variant={item.status === "out_of_stock" ? "destructive" : "warning"}
                  >
                    {item.status === "out_of_stock" ? "Out of stock" : "Low stock"}
                  </Badge>
                  <span className="min-w-16 text-right text-sm tabular-nums text-muted-foreground">
                    {item.currentStock.toLocaleString()} {item.unit}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      )}
    </Card>
  );
}
