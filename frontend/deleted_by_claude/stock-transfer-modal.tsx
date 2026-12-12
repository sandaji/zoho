"use client";

import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Check, ChevronsUpDown, Loader2, Truck } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

interface StockTransferModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemId?: string;
  warehouses: Array<{ id: string; name: string; code?: string; location?: string }>;
  /** Stock at a warehouse. Resolves null when this user cannot see it. */
  getAvailability?: (itemId: string, warehouseId: string) => Promise<number | null>;
  items: Array<{ id: string; name: string; sku: string }>;
  onSubmit?: (data: {
    itemId: string;
    sourceBranchId: string;
    destinationBranchId: string;
    quantity: number;
    notes: string;
  }) => Promise<void>;
}

export function StockTransferModal({
  open,
  onOpenChange,
  itemId,
  warehouses,
  getAvailability,
  items,
  onSubmit,
}: StockTransferModalProps) {
  const [formData, setFormData] = useState({
    itemId: itemId || "",
    sourceBranchId: "",
    destinationBranchId: "",
    quantity: "",
    notes: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);
  // Stock at the chosen source warehouse. null means it is not shown to this user.
  const [available, setAvailable] = useState<number | null>(null);
  const [checkingStock, setCheckingStock] = useState(false);
  const [itemPickerOpen, setItemPickerOpen] = useState(false);
  const stockRequest = useRef(0);

  // Start from the item picked in the table (or empty) each time the form opens.
  useEffect(() => {
    if (open) {
      setFormData({
        itemId: itemId || "",
        sourceBranchId: "",
        destinationBranchId: "",
        quantity: "",
        notes: "",
      });
      setErrors({});
    }
  }, [open, itemId]);

  // Look up stock at the source warehouse for the chosen item.
  useEffect(() => {
    setAvailable(null);
    if (!open || !getAvailability || !formData.itemId || !formData.sourceBranchId) {
      setCheckingStock(false);
      return;
    }
    const request = ++stockRequest.current;
    setCheckingStock(true);
    getAvailability(formData.itemId, formData.sourceBranchId)
      .then((value) => {
        if (request === stockRequest.current) setAvailable(value);
      })
      .catch(() => {
        if (request === stockRequest.current) setAvailable(null);
      })
      .finally(() => {
        if (request === stockRequest.current) setCheckingStock(false);
      });
  }, [open, formData.itemId, formData.sourceBranchId, getAvailability]);

  const handleInputChange = (field: string, value: string) => {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
      ...(field === "sourceBranchId" && prev.destinationBranchId === value
        ? { destinationBranchId: "" }
        : {}),
    }));
    if (errors[field]) {
      setErrors((prev) => {
        const newErrors = { ...prev };
        delete newErrors[field];
        return newErrors;
      });
    }
  };

  const validateForm = () => {
    const newErrors: Record<string, string> = {};

    if (!formData.itemId) newErrors.itemId = "Item is required";
    if (!formData.sourceBranchId) newErrors.sourceBranchId = "Source warehouse is required";
    if (!formData.destinationBranchId)
      newErrors.destinationBranchId = "Destination warehouse is required";
    if (!formData.quantity) newErrors.quantity = "Quantity is required";
    if (formData.sourceBranchId === formData.destinationBranchId) {
      newErrors.destinationBranchId = "Source and destination must be different";
    }

    const qty = parseInt(formData.quantity, 10);
    if (isNaN(qty) || qty <= 0) {
      newErrors.quantity = "Quantity must be a positive number";
    }

    // Only block when the stock figure is known. Otherwise the approver checks it.
    if (available !== null && qty > available) {
      newErrors.quantity = `Quantity cannot exceed available stock at the source warehouse (${available})`;
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async () => {
    if (!validateForm()) return;

    try {
      setIsLoading(true);
      await onSubmit?.({
        itemId: formData.itemId,
        sourceBranchId: formData.sourceBranchId,
        destinationBranchId: formData.destinationBranchId,
        quantity: parseInt(formData.quantity, 10),
        notes: formData.notes,
      });
      onOpenChange(false);
      setFormData({
        itemId: itemId || "",
        sourceBranchId: "",
        destinationBranchId: "",
        quantity: "",
        notes: "",
      });
    } catch {
      // The caller shows the error. Keep the form open so nothing is re-entered.
    } finally {
      setIsLoading(false);
    }
  };

  const quantityNum = parseInt(formData.quantity, 10) || 0;
  const remainingStock = (available ?? 0) - quantityNum;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px] bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
            <Truck className="h-5 w-5" />
            Initiate Stock Transfer
          </DialogTitle>
          <DialogDescription>
            Request a stock transfer between warehouses. Stock is held once the request is approved
            and tracked as in transit until it is received.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Item Selection */}
          <div className="space-y-2">
            <Label htmlFor="item" className="font-semibold">
              Item <span className="text-red-600">*</span>
            </Label>
            <Popover open={itemPickerOpen} onOpenChange={setItemPickerOpen}>
              <PopoverTrigger asChild>
                <Button
                  id="item"
                  type="button"
                  variant="outline"
                  role="combobox"
                  aria-expanded={itemPickerOpen}
                  className={`w-full justify-between font-normal ${errors.itemId ? "border-red-600" : ""}`}
                >
                  {items.find((item) => item.id === formData.itemId)
                    ? `${items.find((item) => item.id === formData.itemId)?.sku} - ${items.find((item) => item.id === formData.itemId)?.name}`
                    : "Search and select an item..."}
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Search by item name or SKU..." />
                  <CommandList>
                    <CommandEmpty>No matching items found.</CommandEmpty>
                    {items.map((item) => (
                      <CommandItem
                        key={item.id}
                        value={`${item.sku} ${item.name}`}
                        onSelect={() => {
                          handleInputChange("itemId", item.id);
                          setItemPickerOpen(false);
                        }}
                      >
                        <Check className={`h-4 w-4 ${formData.itemId === item.id ? "opacity-100" : "opacity-0"}`} />
                        {item.sku} - {item.name}
                      </CommandItem>
                    ))}
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {errors.itemId && (
              <p className="text-sm text-red-600 dark:text-red-400">{errors.itemId}</p>
            )}
          </div>

          {/* Source Branch */}
          <div className="space-y-2">
            <Label htmlFor="source" className="font-semibold">
              Source Warehouse <span className="text-red-600">*</span>
            </Label>
            <Select
              value={formData.sourceBranchId}
              onValueChange={(val) => handleInputChange("sourceBranchId", val)}
            >
              <SelectTrigger id="source" className={errors.sourceBranchId ? "border-red-600" : ""}>
                <SelectValue placeholder="Select source warehouse..." />
              </SelectTrigger>
              <SelectContent>
                {warehouses.map((warehouse) => (
                  <SelectItem key={warehouse.id} value={warehouse.id}>
                    {warehouse.code || warehouse.name} - {warehouse.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.sourceBranchId && (
              <p className="text-sm text-red-600 dark:text-red-400">{errors.sourceBranchId}</p>
            )}
          </div>

          {/* Destination Branch */}
          <div className="space-y-2">
            <Label htmlFor="destination" className="font-semibold">
              Destination Warehouse <span className="text-red-600">*</span>
            </Label>
            <Select
              value={formData.destinationBranchId}
              onValueChange={(val) => handleInputChange("destinationBranchId", val)}
            >
              <SelectTrigger
                id="destination"
                className={errors.destinationBranchId ? "border-red-600" : ""}
              >
                <SelectValue placeholder="Select destination warehouse..." />
              </SelectTrigger>
              <SelectContent>
                {warehouses.filter((warehouse) => warehouse.id !== formData.sourceBranchId).map((warehouse) => (
                  <SelectItem key={warehouse.id} value={warehouse.id}>
                    {warehouse.code || warehouse.name} - {warehouse.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.destinationBranchId && (
              <p className="text-sm text-red-600 dark:text-red-400">{errors.destinationBranchId}</p>
            )}
          </div>

          {/* Stock Summary Card */}
          {formData.itemId && formData.sourceBranchId && (
            <Card className="bg-blue-50 dark:bg-blue-950 border-blue-200 dark:border-blue-800">
              <CardContent className="pt-6">
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      Available Stock:
                    </span>
                    <span className="font-bold text-lg text-blue-600 dark:text-blue-400">
                      {checkingStock
                        ? "Checking..."
                        : available === null
                          ? "Not shown"
                          : available.toLocaleString()}
                    </span>
                  </div>
                  {quantityNum > 0 && available !== null && (
                    <>
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                          Transfer Quantity:
                        </span>
                        <span className="font-bold text-blue-600 dark:text-blue-400">
                          {quantityNum.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between items-center pt-2 border-t border-blue-200 dark:border-blue-800">
                        <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                          Remaining Stock:
                        </span>
                        <span
                          className={`font-bold text-lg ${
                            remainingStock < 0
                              ? "text-red-600 dark:text-red-400"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {remainingStock.toLocaleString()}
                        </span>
                      </div>
                    </>
                  )}
                  {!checkingStock && available === null && (
                    <p className="text-xs text-muted-foreground">
                      Stock at this warehouse is not shown from your account. It is checked when
                      the request is approved.
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Quantity Input */}
          <div className="space-y-2">
            <Label htmlFor="quantity" className="font-semibold">
              Quantity <span className="text-red-600">*</span>
            </Label>
            <Input
              id="quantity"
              type="number"
              min="1"
              placeholder="Enter quantity to transfer"
              value={formData.quantity}
              onChange={(e) => handleInputChange("quantity", e.target.value)}
              className={`${errors.quantity ? "border-red-600" : ""} dark:bg-slate-700 dark:border-slate-600`}
            />
            {errors.quantity && (
              <p className="text-sm text-red-600 dark:text-red-400">{errors.quantity}</p>
            )}
          </div>

          {/* Notes */}
          <div className="space-y-2">
            <Label htmlFor="notes" className="font-semibold">
              Notes (Optional)
            </Label>
            <Textarea
              id="notes"
              placeholder="Add transfer notes, reference numbers, or special handling instructions..."
              value={formData.notes}
              onChange={(e) => handleInputChange("notes", e.target.value)}
              className="min-h-20 dark:bg-slate-700 dark:border-slate-600"
            />
          </div>

          {/* Info Alert */}
          <Alert className="bg-emerald-50 dark:bg-emerald-950 border-emerald-200 dark:border-emerald-800">
            <Truck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <AlertDescription className="text-emerald-800 dark:text-emerald-300">
              This stock will be marked as "In-Transit" and tracked until received at the
              destination branch.
            </AlertDescription>
          </Alert>
        </div>

        <DialogFooter className="flex gap-3">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isLoading}
            className="dark:bg-slate-700 dark:border-slate-600"
          >
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isLoading}
            className="bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-700 dark:hover:bg-emerald-800 text-white"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Initiating Transfer...
              </>
            ) : (
              <>
                <Truck className="h-4 w-4 mr-2" />
                Initiate Transfer
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
