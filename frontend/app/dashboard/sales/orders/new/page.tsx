"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Loader2,
  Package,
  Plus,
  Receipt,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MetricCard, MetricGrid, PageShell } from "@/components/ui/page-shell";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import { formatCurrency } from "@/lib/utils";
import { frontendEnv } from "@/lib/env";
import { authFetch } from "@/lib/api-client";

const API_URL = frontendEnv.NEXT_PUBLIC_API_URL;

interface Customer {
  id: string;
  name: string;
  email?: string;
}

interface Product {
  id: string;
  sku: string;
  name: string;
  unit_price: number;
}

interface Branch {
  id: string;
  name: string;
  code: string;
}

interface LineItem {
  id: string;
  productId: string;
  productName: string;
  qtyRequested: number;
  unitPrice: number;
  subtotal: number;
}

const flushTableClass =
  "p-0 [&_[data-slot=table-container]]:rounded-none [&_[data-slot=table-container]]:border-0 [&_[data-slot=table-container]]:shadow-none";

export default function CreateSalesOrderPage() {
  const router = useRouter();
  const { user, token } = useAuth();
  const { showToast } = useToast();
  const nextLineIdRef = useRef(1);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Form state
  const [customerId, setCustomerId] = useState("");
  const [branchId, setBranchId] = useState(user?.branch?.id || "");
  const [notes, setNotes] = useState("");
  const [lineItems, setLineItems] = useState<LineItem[]>([]);

  // Dropdown data
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);

  const fetchFormOptions = useCallback(async () => {
    if (!token) return null;
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const [customersRes, productsRes, branchesRes] = await Promise.all([
      authFetch(`${API_URL}/v1/customers`, { headers }),
      authFetch(`${API_URL}/v1/products`, { headers }),
      authFetch(`${API_URL}/v1/branches`, { headers }),
    ]);

    const [customerData, productData, branchData] = await Promise.all([
      customersRes.ok ? customersRes.json() : { data: [] },
      productsRes.ok ? productsRes.json() : { data: [] },
      branchesRes.ok ? branchesRes.json() : { data: [] },
    ]);

    return {
      customers: (customerData.data || []) as Customer[],
      products: (productData.data || []) as Product[],
      branches: (branchData.data || []) as Branch[],
    };
  }, [token]);

  useEffect(() => {
    if (!token) {
      router.push("/auth/login");
      return;
    }

    let cancelled = false;
    void fetchFormOptions()
      .then((res) => {
        if (cancelled || !res) return;
        setCustomers(res.customers);
        setProducts(res.products);
        setBranches(res.branches);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("Failed to load data:", error);
        showToast("error", "Failed to load customers, products, or branches");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, router, fetchFormOptions, showToast]);

  const total = lineItems.reduce((sum, item) => sum + item.subtotal, 0);
  const subtotal = Math.round((total / 1.16) * 100) / 100;
  const tax = Math.round((total - subtotal) * 100) / 100;
  const totalUnits = lineItems.reduce((sum, item) => sum + item.qtyRequested, 0);

  const addLineItem = () => {
    const newItem: LineItem = {
      id: `item-${nextLineIdRef.current++}`,
      productId: "",
      productName: "",
      qtyRequested: 1,
      unitPrice: 0,
      subtotal: 0,
    };
    setLineItems((prev) => [...prev, newItem]);
  };

  const updateLineItem = (id: string, updates: Partial<LineItem>) => {
    setLineItems((items) =>
      items.map((item) => {
        if (item.id !== id) return item;
        const updated = { ...item, ...updates };
        if ("qtyRequested" in updates || "unitPrice" in updates) {
          updated.subtotal = updated.qtyRequested * updated.unitPrice;
        }
        return updated;
      }),
    );
  };

  const removeLineItem = (id: string) => {
    setLineItems((items) => items.filter((item) => item.id !== id));
  };

  const handleProductChange = (itemId: string, productId: string) => {
    const product = products.find((p) => p.id === productId);
    if (product) {
      updateLineItem(itemId, {
        productId,
        productName: product.name,
        unitPrice: product.unit_price,
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!customerId) {
      showToast("error", "Please select a customer");
      return;
    }

    if (!branchId) {
      showToast("error", "Please select a branch");
      return;
    }

    if (lineItems.length === 0) {
      showToast("error", "Please add at least one line item");
      return;
    }

    if (lineItems.some((item) => !item.productId)) {
      showToast("error", "All line items must have a product selected");
      return;
    }

    setSubmitting(true);

    try {
      const response = await authFetch(`${API_URL}/v1/sales/orders`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          customerId,
          branchId,
          notes,
          items: lineItems.map((item) => ({
            productId: item.productId,
            qtyRequested: item.qtyRequested,
            unitPrice: item.unitPrice,
          })),
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to create sales order");
      }

      const result = await response.json();
      showToast("success", `Sales order ${result.data.soNumber} created successfully`);
      router.push(`/dashboard/sales/orders/${result.data.id}`);
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Failed to create sales order");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <PageShell
        icon={ShoppingCart}
        breadcrumb="Sales / Orders / New"
        title="Create Sales Order"
        description="Prepare a customer sales order with line items and branch allocation."
      >
        <MetricGrid>
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </MetricGrid>
        <Skeleton className="h-56 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </PageShell>
    );
  }

  return (
    <PageShell
      icon={ShoppingCart}
      breadcrumb="Sales / Orders / New"
      title="Create Sales Order"
      description="Create a customer sales order, configure branch fulfillment, and add priced line items."
      actions={
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard/sales/orders">
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            All Orders
          </Link>
        </Button>
      }
    >
      <MetricGrid>
        <MetricCard title="Line Items" value={String(lineItems.length)} icon={Package} />
        <MetricCard title="Total Units" value={`${totalUnits} units`} tone="info" icon={ShoppingCart} />
        <MetricCard title="Estimated VAT (16%)" value={formatCurrency(tax)} icon={Receipt} />
        <MetricCard title="Estimated Total" value={formatCurrency(total)} tone="good" icon={Receipt} />
      </MetricGrid>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card className="border-border bg-card shadow-sm">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="text-base">Order Details</CardTitle>
            <CardDescription>Select the customer account, issuing branch, and order notes.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="customer">Customer *</Label>
                <Select value={customerId} onValueChange={setCustomerId}>
                  <SelectTrigger id="customer">
                    <SelectValue placeholder="Select customer" />
                  </SelectTrigger>
                  <SelectContent>
                    {customers.map((customer) => (
                      <SelectItem key={customer.id} value={customer.id}>
                        {customer.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="branch">Branch *</Label>
                <Select value={branchId} onValueChange={setBranchId}>
                  <SelectTrigger id="branch">
                    <SelectValue placeholder="Select branch" />
                  </SelectTrigger>
                  <SelectContent>
                    {branches.map((branch) => (
                      <SelectItem key={branch.id} value={branch.id}>
                        {branch.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                placeholder="Order notes, delivery instructions, or PO reference..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
              />
            </div>
          </CardContent>
        </Card>

        <Card className="overflow-hidden border-border bg-card shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3">
            <div>
              <CardTitle className="text-base">Line Items</CardTitle>
              <CardDescription>Add products, quantities, and unit prices for this order.</CardDescription>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={addLineItem}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add Item
            </Button>
          </CardHeader>
          <CardContent className={lineItems.length === 0 ? "py-12" : flushTableClass}>
            {lineItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center">
                <Package className="mb-2 h-8 w-8 text-muted-foreground opacity-40" />
                <p className="text-sm font-medium text-foreground">No items added yet</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Add one or more products to calculate totals and create the order.
                </p>
                <Button type="button" variant="outline" size="sm" className="mt-4" onClick={addLineItem}>
                  <Plus className="mr-1.5 h-4 w-4" />
                  Add First Item
                </Button>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead>Product</TableHead>
                    <TableHead className="text-right">Quantity</TableHead>
                    <TableHead className="text-right">Unit Price</TableHead>
                    <TableHead className="text-right">Subtotal</TableHead>
                    <TableHead className="w-12 text-right" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lineItems.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <Select
                          value={item.productId}
                          onValueChange={(productId) => handleProductChange(item.id, productId)}
                        >
                          <SelectTrigger className="w-64 max-w-full">
                            <SelectValue placeholder="Select product" />
                          </SelectTrigger>
                          <SelectContent>
                            {products.map((product) => (
                              <SelectItem key={product.id} value={product.id}>
                                {product.name} ({product.sku})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          min={1}
                          value={item.qtyRequested}
                          onChange={(e) =>
                            updateLineItem(item.id, {
                              qtyRequested: Math.max(1, parseInt(e.target.value, 10) || 0),
                            })
                          }
                          className="ml-auto w-24 text-right tabular-nums"
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          value={item.unitPrice}
                          onChange={(e) =>
                            updateLineItem(item.id, {
                              unitPrice: parseFloat(e.target.value) || 0,
                            })
                          }
                          className="ml-auto w-28 text-right tabular-nums"
                        />
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatCurrency(item.subtotal)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Remove item"
                          onClick={() => removeLineItem(item.id)}
                          className="text-destructive-strong hover:bg-destructive-muted hover:text-destructive-strong"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card className="border-border bg-card shadow-sm">
          <CardContent className="flex flex-col gap-6 pt-6 sm:flex-row sm:items-end sm:justify-between">
            <div className="text-xs text-muted-foreground">
              Orders default to draft status until confirmed and dispatched against branch inventory.
            </div>
            <div className="w-full space-y-2 sm:w-72">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="font-medium tabular-nums">{formatCurrency(subtotal)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Tax (16%)</span>
                <span className="font-medium tabular-nums">{formatCurrency(tax)}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-2 text-base font-bold">
                <span>Total</span>
                <span className="text-primary tabular-nums">{formatCurrency(total)}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" onClick={() => router.back()}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Create Sales Order
          </Button>
        </div>
      </form>
    </PageShell>
  );
}
