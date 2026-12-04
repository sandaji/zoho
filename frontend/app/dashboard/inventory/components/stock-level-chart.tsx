// app/dashboard/inventory/components/stock-level-chart.tsx
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from "recharts";

interface InventoryItem {
  id: string;
  itemCode: string;
  name: string;
  category: string;
  currentStock: number;
  minStock?: number;
  maxStock: number;
  unit: string;
  costPrice: number;
  sellingPrice: number;
  lastRestocked: string;
  status: "in_stock" | "low_stock" | "out_of_stock";
  branch: string;
}

interface StockLevelChartProps {
  items: InventoryItem[];
}

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    const item = payload[0].payload;
    return (
      <div className="bg-white dark:bg-slate-900 p-3 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg">
        <p className="font-medium text-slate-900 dark:text-slate-100">{label}</p>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Stock: <span className="font-medium">{item.currentStock} {item.unit}</span>
        </p>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Status: <span className={`font-medium ${
            item.status === 'in_stock' ? 'text-emerald-600' : 
            item.status === 'low_stock' ? 'text-amber-600' : 'text-rose-600'
          }`}>
            {item.status.replace('_', ' ')}
          </span>
        </p>
      </div>
    );
  }
  return null;
};

const getBarColor = (status: string) => {
  switch (status) {
    case "in_stock":
      return "var(--success)";
    case "low_stock":
      return "var(--warning)";
    case "out_of_stock":
      return "var(--destructive)";
    default:
      return "var(--muted-foreground)";
  }
};

export function StockLevelChart({ items }: StockLevelChartProps) {
  const chartData = items.slice(0, 10).map(item => ({
    name: item.itemCode.length > 15 ? item.itemCode.substring(0, 15) + '...' : item.itemCode,
    stock: item.currentStock,
    minStock: item.minStock,
    maxStock: item.maxStock,
    status: item.status,
    fullName: item.itemCode,
    unit: item.unit
  }));

  return (
    <Card className="bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 shadow-sm">
      <CardHeader className="pb-4">
        <div className="space-y-1">
          <CardTitle className="text-lg font-semibold text-slate-900 dark:text-white">
            Stock Levels
          </CardTitle>
          <CardDescription className="text-slate-600 dark:text-slate-400">
            Up to 10 items from this page
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={chartData} margin={{ top: 10, right: 10, left: 10, bottom: 40 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis
              dataKey="name"
              angle={-45}
              textAnchor="end"
              height={80}
              stroke="var(--muted-foreground)"
              fontSize={11}
            />
            <YAxis
              stroke="var(--muted-foreground)"
              fontSize={12}
            />
            <Tooltip content={<CustomTooltip />} />
            <Bar
              dataKey="stock"
              radius={[4, 4, 0, 0]}
              name="Current Stock"
            >
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={getBarColor(entry.status)} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
        
        {/* Legend */}
        <div className="flex justify-center gap-4 mt-4 text-xs">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-success" />
            <span className="text-slate-600 dark:text-slate-400">In Stock</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-warning" />
            <span className="text-slate-600 dark:text-slate-400">Low Stock</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm bg-destructive" />
            <span className="text-slate-600 dark:text-slate-400">Out of Stock</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
