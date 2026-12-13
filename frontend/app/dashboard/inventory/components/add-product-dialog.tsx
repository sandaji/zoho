"use client";

import { useState, useEffect } from "react";
import { Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/lib/auth-context";
import { WarehouseSelect } from "@/components/ui/warehouse-select";
import { VendorSelect } from "@/components/ui/vendor-select";
import { BranchSelect } from "@/components/ui/branch-select";

import { createProduct, updateProduct, ProductPayload } from "@/lib/admin-api";
import { authFetch } from "@/lib/api-client";
import { frontendEnv } from "@/lib/env";

/** Small square version of a Cloudinary image for previews (other links are left as they are). */
const thumbUrl = (url: string) =>
  url.includes("res.cloudinary.com") && url.includes("/image/upload/")
    ? url.replace("/image/upload/", "/image/upload/c_fill,w_256,h_256,q_auto,f_auto/")
    : url;

/**
 * Edit-mode only: change reorder level / reorder quantity per branch.
 * Saves thresholds only (PATCH /v1/products/:id/reorder-levels); never touches stock.
 */
function ReorderLevelsEditor({
  productId,
  branchInventory,
  token,
  onSaved,
}: {
  productId: string;
  branchInventory: Array<{
    branchId: string;
    quantity?: number;
    reorder_level?: number;
    reorder_quantity?: number;
    branch?: { name?: string };
  }>;
  token: string | null;
  onSaved?: () => void;
}) {
  const [values, setValues] = useState<Record<string, { level: string; qty: string }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    const next: Record<string, { level: string; qty: string }> = {};
    for (const bi of branchInventory) {
      next[bi.branchId] = {
        level: String(bi.reorder_level ?? 10),
        qty: String(bi.reorder_quantity ?? 20),
      };
    }
    setValues(next);
  }, [branchInventory]);

  const save = async (branchId: string) => {
    const v = values[branchId];
    if (!v || !token) return;
    const level = Number(v.level);
    const qty = Number(v.qty);
    if (!Number.isInteger(level) || level < 0 || !Number.isInteger(qty) || qty < 0) {
      toast.error("Reorder level and quantity must be whole numbers, 0 or more");
      return;
    }
    setSavingId(branchId);
    try {
      const response = await authFetch(
        `${frontendEnv.NEXT_PUBLIC_API_URL}/v1/products/${productId}/reorder-levels`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ branchId, reorder_level: level, reorder_quantity: qty }),
        }
      );
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error?.message || error.message || "Failed to save reorder levels");
      }
      toast.success("Reorder levels saved");
      onSaved?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save reorder levels");
    } finally {
      setSavingId(null);
    }
  };

  if (branchInventory.length === 0) {
    return (
      <p className="col-span-2 text-sm text-muted-foreground">
        This product has no branch stock records yet.
      </p>
    );
  }

  return (
    <div className="col-span-2 space-y-3">
      <Label className="font-semibold">Reorder levels by branch</Label>
      {branchInventory.map((bi) => (
        <div
          key={bi.branchId}
          className="grid grid-cols-[1fr_7rem_7rem_auto] items-end gap-3 rounded-md border p-3"
        >
          <div>
            <p className="text-sm font-medium">{bi.branch?.name ?? "Branch"}</p>
            <p className="text-xs text-muted-foreground">
              In stock: {(bi.quantity ?? 0).toLocaleString()}
            </p>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Reorder level</Label>
            <Input
              type="number"
              min="0"
              value={values[bi.branchId]?.level ?? ""}
              onChange={(e) =>
                setValues((prev) => ({
                  ...prev,
                  [bi.branchId]: { ...prev[bi.branchId]!, level: e.target.value },
                }))
              }
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Reorder qty</Label>
            <Input
              type="number"
              min="0"
              value={values[bi.branchId]?.qty ?? ""}
              onChange={(e) =>
                setValues((prev) => ({
                  ...prev,
                  [bi.branchId]: { ...prev[bi.branchId]!, qty: e.target.value },
                }))
              }
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={savingId === bi.branchId}
            onClick={() => save(bi.branchId)}
          >
            {savingId === bi.branchId ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
          </Button>
        </div>
      ))}
    </div>
  );
}

/** Edit-mode only: read-only log of cost / selling price changes. */
function PriceHistory({ productId, token }: { productId: string; token: string | null }) {
  const [rows, setRows] = useState<
    Array<{
      id: string;
      oldCost: number;
      newCost: number;
      oldPrice: number;
      newPrice: number;
      changedBy: string;
      createdAt: string;
    }>
  >([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setLoading(true);
    authFetch(`${frontendEnv.NEXT_PUBLIC_API_URL}/v1/products/${productId}/price-history`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (!cancelled) setRows(body?.data ?? []);
      })
      .catch(() => {
        if (!cancelled) setRows([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [productId, token]);

  const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

  return (
    <div className="space-y-2">
      <Label className="font-semibold">Price history</Label>
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No price changes recorded yet.</p>
      ) : (
        <div className="max-h-48 overflow-y-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">Cost</th>
                <th className="px-3 py-2">Selling price</th>
                <th className="px-3 py-2">By</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="px-3 py-2">{new Date(r.createdAt).toLocaleString()}</td>
                  <td className="px-3 py-2">
                    {r.oldCost === r.newCost ? "-" : `${money(r.oldCost)} → ${money(r.newCost)}`}
                  </td>
                  <td className="px-3 py-2">
                    {r.oldPrice === r.newPrice ? "-" : `${money(r.oldPrice)} → ${money(r.newPrice)}`}
                  </td>
                  <td className="px-3 py-2">{r.changedBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

interface AddProductDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onProductAdded?: () => void;
  editProduct?: any;
}

type ProductFormData = Omit<
  ProductPayload,
  | "image_url"
  | "cost_price"
  | "unit_price"
  | "tax_rate"
  | "quantity"
  | "reorder_level"
  | "reorder_quantity"
  | "weight"
  | "length"
  | "width"
  | "height"
  | "lead_time_days"
  | "upc"
  | "barcode"
  | "description"
  | "category"
  | "subcategory"
  | "weight_unit"
  | "dimension_unit"
  | "supplier_name"
  | "supplier_part_number"
  | "warehouseId"
> & {
  cost_price: string;
  unit_price: string;
  tax_rate: string;
  quantity: string;
  reorder_level: string;
  reorder_quantity: string;
  weight: string;
  length: string;
  width: string;
  height: string;
  lead_time_days: string;
  upc: string;
  barcode: string;
  description: string;
  category: string;
  subcategory: string;
  weight_unit: string;
  dimension_unit: string;
  vendorId: string;
  branchId: string;
  supplier_part_number: string;
  warehouseId: string;
};

const initialFormData: ProductFormData = {
  sku: "",
  upc: "",
  barcode: "",
  name: "",
  description: "",
  category: "",
  subcategory: "",
  product_type: "physical",
  cost_price: "",
  unit_price: "",
  tax_rate: "16",
  quantity: "0",
  reorder_level: "10",
  reorder_quantity: "20",
  unit_of_measurement: "pcs",
  weight: "",
  weight_unit: "kg",
  length: "",
  width: "",
  height: "",
  dimension_unit: "cm",
  vendorId: "",
  branchId: "",
  supplier_part_number: "",
  lead_time_days: "",
  warehouseId: "",
  status: "active",
};

export function AddProductDialog({ open, onOpenChange, onProductAdded, editProduct }: AddProductDialogProps) {
  const [formData, setFormData] = useState<ProductFormData>(initialFormData);
  const [isLoading, setIsLoading] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [vendorNote, setVendorNote] = useState("");
  const [requestingVendor, setRequestingVendor] = useState(false);
  const { token } = useAuth();

  const isEditMode = !!editProduct;

  // Categories come from the category tables (Manage Categories), not free text.
  const [categoryOptions, setCategoryOptions] = useState<
    Array<{ id: string; name: string; subcategories?: Array<{ id: string; name: string }> }>
  >([]);
  useEffect(() => {
    if (!open || !token) return;
    let cancelled = false;
    authFetch(`${frontendEnv.NEXT_PUBLIC_API_URL}/v1/products/categories`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (!cancelled && body) setCategoryOptions(body.data?.categories ?? []);
      })
      .catch(() => {
        if (!cancelled) setCategoryOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, token]);

  const NO_VALUE = "__none__";
  const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const selectedCategory = categoryOptions.find((c) => sameText(c.name, formData.category));
  const subcategoryOptions = selectedCategory?.subcategories ?? [];

  // Pre-populate form when editing
  useEffect(() => {
    if (editProduct) {
      setFormData({
        sku: editProduct.sku ?? "",
        upc: editProduct.upc ?? "",
        barcode: editProduct.barcode ?? "",
        name: editProduct.name ?? "",
        description: editProduct.description ?? "",
        category: editProduct.category ?? "",
        subcategory: editProduct.subcategory ?? "",
        product_type: editProduct.product_type ?? "physical",
        cost_price: editProduct.cost_price != null ? String(editProduct.cost_price) : "",
        unit_price: editProduct.unit_price != null ? String(editProduct.unit_price) : "",
        tax_rate: editProduct.tax_rate != null ? String(Number(editProduct.tax_rate) * 100) : "16",
        quantity: editProduct.quantity != null ? String(editProduct.quantity) : "0",
        reorder_level: editProduct.reorder_level != null ? String(editProduct.reorder_level) : "10",
        reorder_quantity: editProduct.reorder_quantity != null ? String(editProduct.reorder_quantity) : "20",
        unit_of_measurement: editProduct.unit_of_measurement ?? "pcs",
        weight: editProduct.weight != null ? String(editProduct.weight) : "",
        weight_unit: editProduct.weight_unit ?? "kg",
        length: editProduct.length != null ? String(editProduct.length) : "",
        width: editProduct.width != null ? String(editProduct.width) : "",
        height: editProduct.height != null ? String(editProduct.height) : "",
        dimension_unit: editProduct.dimension_unit ?? "cm",
        vendorId: editProduct.vendorId ?? "",
        branchId: editProduct.branchId ?? "",
        supplier_part_number: editProduct.supplier_part_number ?? "",
        lead_time_days: editProduct.lead_time_days != null ? String(editProduct.lead_time_days) : "",
        warehouseId: editProduct.warehouseId ?? "",
        status: editProduct.status ?? "active",
      });
      setImagePreview(editProduct.image_url ?? null);
    } else {
      setFormData(initialFormData);
      setImagePreview(null);
    }
  }, [editProduct]);

  const handleInputChange = (field: keyof ProductFormData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  // The browser uploads straight to Cloudinary using a signature from our server;
  // only the resulting https link is saved on the product.
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // lets the same file be picked again after an error
    if (!file || !token) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Use a JPG, PNG or WebP image");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("The image is larger than 5 MB");
      return;
    }

    setUploadingImage(true);
    try {
      const signatureResponse = await authFetch(
        `${frontendEnv.NEXT_PUBLIC_API_URL}/v1/products/image-signature`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: "{}",
        }
      );
      const signatureBody = await signatureResponse.json().catch(() => ({}));
      if (!signatureResponse.ok) {
        throw new Error(
          signatureBody.error?.message || signatureBody.message || "Image uploads are not available"
        );
      }
      const sig = signatureBody.data;

      const form = new FormData();
      form.append("file", file);
      form.append("api_key", sig.apiKey);
      form.append("timestamp", String(sig.timestamp));
      form.append("signature", sig.signature);
      form.append("folder", sig.folder);
      form.append("allowed_formats", sig.allowedFormats);

      const uploadResponse = await fetch(
        `https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`,
        { method: "POST", body: form }
      );
      const uploaded = await uploadResponse.json().catch(() => ({}));
      if (!uploadResponse.ok || !uploaded.secure_url) {
        throw new Error(uploaded.error?.message || "Image upload failed");
      }
      setImagePreview(uploaded.secure_url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Image upload failed");
    } finally {
      setUploadingImage(false);
    }
  };

  const removeImage = () => {
    setImagePreview(null);
  };

  // A product's vendor is locked; changing it is a request that someone else approves.
  const vendorChangePending = isEditMode && !!formData.vendorId && formData.vendorId !== editProduct?.vendorId;

  const requestVendorChange = async () => {
    if (!token || !editProduct?.id || !vendorChangePending) return;
    setRequestingVendor(true);
    try {
      const response = await authFetch(
        `${frontendEnv.NEXT_PUBLIC_API_URL}/v1/products/${editProduct.id}/vendor-change`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ vendorId: formData.vendorId, notes: vendorNote.trim() || undefined }),
        }
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.error?.message || body.message || "Could not send the vendor change for approval");
      }
      toast.success("Vendor change sent for approval. The vendor changes once it is approved.");
      setFormData((prev) => ({ ...prev, vendorId: editProduct.vendorId ?? "" }));
      setVendorNote("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send the vendor change for approval");
    } finally {
      setRequestingVendor(false);
    }
  };

  const validateForm = (): boolean => {
    if (!formData.sku.trim()) {
      toast.error("SKU is required");
      return false;
    }
    if (!formData.name.trim()) {
      toast.error("Product name is required");
      return false;
    }
    if (!formData.cost_price || parseFloat(formData.cost_price) <= 0) {
      toast.error("Valid cost price is required");
      return false;
    }
    if (!formData.unit_price || parseFloat(formData.unit_price) <= 0) {
      toast.error("Valid selling price is required");
      return false;
    }
    if (!Number.isInteger(parseFloat(formData.unit_price))) {
      toast.error("Selling price is in whole shillings (no cents)");
      return false;
    }
    if (!formData.vendorId && !isEditMode) {
      toast.error("Vendor is mandatory for product creation");
      return false;
    }
    // Branch only matters when creating (it decides where opening stock goes).
    if (!isEditMode && !formData.branchId) {
      toast.error("Branch assignment is mandatory");
      return false;
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm() || !token) return;

    setIsLoading(true);

    try {
      // Build the common numeric payload fields
      const basePayload = {
        ...formData,
        upc: formData.upc || null,
        barcode: formData.barcode || null,
        description: formData.description || null,
        category: formData.category || null,
        subcategory: formData.subcategory || null,
        cost_price: parseFloat(formData.cost_price),
        unit_price: parseFloat(formData.unit_price),
        // Empty means "use the default"; an explicit 0 is kept (0% tax, 0 reorder level).
        tax_rate: formData.tax_rate.trim() === "" ? 0.16 : parseFloat(formData.tax_rate) / 100,
        quantity: parseInt(formData.quantity) || 0,
        reorder_level: formData.reorder_level.trim() === "" ? 10 : parseInt(formData.reorder_level),
        reorder_quantity:
          formData.reorder_quantity.trim() === "" ? 20 : parseInt(formData.reorder_quantity),
        weight: formData.weight ? parseFloat(formData.weight) : null,
        weight_unit: formData.weight_unit || null,
        length: formData.length ? parseFloat(formData.length) : null,
        width: formData.width ? parseFloat(formData.width) : null,
        height: formData.height ? parseFloat(formData.height) : null,
        dimension_unit: formData.dimension_unit || null,
        vendorId: formData.vendorId,
        branchId: formData.branchId,
        supplier_part_number: formData.supplier_part_number || null,
        lead_time_days: formData.lead_time_days ? parseInt(formData.lead_time_days) : null,
        warehouseId: formData.warehouseId || undefined,
      };

      if (isEditMode && editProduct?.id) {
        // UPDATE — PATCH /v1/products/:id
        // Only send image_url if it changed and is not a base64 string
        // (base64 images belong in a dedicated upload endpoint, not the product record)
        const imageChanged = imagePreview !== (editProduct.image_url ?? null);
        const isBase64 = imagePreview?.startsWith("data:") ?? false;

        const updatePayload: any = {
          ...basePayload,
          // Only include image_url if it changed AND it's a real URL (not base64)
          ...(imageChanged && !isBase64 && { image_url: imagePreview }),
          // Allow clearing the image
          ...(imageChanged && imagePreview === null && { image_url: null }),
        };

        // The vendor is never saved from here: the server blocks direct changes.
        // A different vendor goes through "Request vendor change" on the Supplier tab.
        delete updatePayload.vendorId;

        // BranchId is not on the Product model but is used for inventory sync
        // So we should keep it if provided in the form.
        
        delete updatePayload.sku; // SKU is always immutable after creation

        // Editing a product changes master data only. Stock and reorder levels are
        // never sent from here: the edit form does not load them, so sending them
        // would overwrite real stock with the form's defaults. Stock changes go
        // through Adjust Stock, receiving, and transfers.
        delete updatePayload.quantity;
        delete updatePayload.reorder_level;
        delete updatePayload.reorder_quantity;
        delete updatePayload.branchId;
        delete updatePayload.warehouseId;

        await updateProduct(token, editProduct.id, updatePayload);
        toast.success("Product updated successfully!");
      } else {
        // CREATE — POST /v1/products
        const createPayload: ProductPayload = {
          ...basePayload,
          // Strip base64 images — send null until upload endpoint exists
          image_url: imagePreview && !imagePreview.startsWith("data:")
            ? imagePreview
            : null,
        };

        await createProduct(token, createPayload);
        toast.success("Product created successfully!");
      }

      setFormData(initialFormData);
      setImagePreview(null);
      onOpenChange(false);
      onProductAdded?.();
    } catch (error) {
      console.error(isEditMode ? "Error updating product:" : "Error creating product:", error);
      toast.error(error instanceof Error ? error.message : isEditMode ? "Failed to update product" : "Failed to create product");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEditMode ? "Edit Product" : "Add New Product"}</DialogTitle>
          <DialogDescription>
            {isEditMode
              ? "Update the product details below."
              : "Fill in the product details. Fields marked with * are required."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit}>
          <Tabs defaultValue="basic" className="w-full">
            <TabsList className="grid w-full grid-cols-5">
              <TabsTrigger value="basic">Basic Info</TabsTrigger>
              <TabsTrigger value="classification">Classification</TabsTrigger>
              <TabsTrigger value="inventory">Inventory</TabsTrigger>
              <TabsTrigger value="physical">Physical</TabsTrigger>
              <TabsTrigger value="supplier">Supplier</TabsTrigger>
            </TabsList>

            {/* Basic Information */}
            <TabsContent value="basic" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="sku">
                    SKU <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="sku"
                    placeholder="e.g., PROD-001"
                    value={formData.sku}
                    onChange={(e) => handleInputChange("sku", e.target.value)}
                    required
                    disabled={isEditMode}
                    title={isEditMode ? "SKU cannot be changed after creation" : undefined}
                    className={isEditMode ? "bg-muted cursor-not-allowed" : ""}
                  />
                  {isEditMode && (
                    <p className="text-xs text-muted-foreground">SKU is locked after creation.</p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="name">
                    Product Name <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="name"
                    placeholder="e.g., Laptop Dell XPS 13"
                    value={formData.name}
                    onChange={(e) => handleInputChange("name", e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="upc">UPC (Barcode)</Label>
                  <Input
                    id="upc"
                    placeholder="e.g., 012345678905"
                    value={formData.upc}
                    onChange={(e) => handleInputChange("upc", e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="barcode">Additional Barcode</Label>
                  <Input
                    id="barcode"
                    placeholder="Alternative barcode"
                    value={formData.barcode}
                    onChange={(e) => handleInputChange("barcode", e.target.value)}
                  />
                </div>

                <div className="col-span-2 space-y-2">
                  <Label htmlFor="description">Description</Label>
                  <Textarea
                    id="description"
                    placeholder="Detailed product description..."
                    value={formData.description}
                    onChange={(e) => handleInputChange("description", e.target.value)}
                    rows={3}
                  />
                </div>

                <div className="col-span-2 space-y-2">
                  <Label>Product Image</Label>
                  <div className="flex items-center gap-4">
                    {imagePreview ? (
                      <div className="relative">
                        <img
                          src={thumbUrl(imagePreview)}
                          alt="Preview"
                          className="w-32 h-32 object-cover rounded-lg border"
                        />
                        <button
                          type="button"
                          onClick={removeImage}
                          className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 hover:bg-red-600"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <label className="flex flex-col items-center justify-center w-32 h-32 border-2 border-dashed rounded-lg cursor-pointer hover:border-blue-500 transition-colors">
                        {uploadingImage ? (
                          <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
                        ) : (
                          <Upload className="h-8 w-8 text-gray-400" />
                        )}
                        <span className="text-xs text-gray-500 mt-2">
                          {uploadingImage ? "Uploading..." : "Upload"}
                        </span>
                        <input
                          type="file"
                          className="hidden"
                          accept="image/jpeg,image/png,image/webp"
                          disabled={uploadingImage}
                          onChange={handleImageUpload}
                        />
                      </label>
                    )}
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* Classification */}
            <TabsContent value="classification" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="category">Category</Label>
                  <Select
                    value={formData.category || NO_VALUE}
                    onValueChange={(value) =>
                      setFormData((prev) => ({
                        ...prev,
                        category: value === NO_VALUE ? "" : value,
                        // A subcategory belongs to one category, so changing it clears the subcategory.
                        subcategory: "",
                      }))
                    }
                  >
                    <SelectTrigger id="category">
                      <SelectValue placeholder="Select a category" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_VALUE}>No category</SelectItem>
                      {categoryOptions.map((c) => (
                        <SelectItem key={c.id} value={c.name}>
                          {c.name}
                        </SelectItem>
                      ))}
                      {/* An older product may carry a category that is not in the list yet. */}
                      {formData.category && !selectedCategory && (
                        <SelectItem value={formData.category}>
                          {formData.category} (not in list)
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Add new categories from Manage Categories.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="subcategory">Subcategory</Label>
                  <Select
                    value={formData.subcategory || NO_VALUE}
                    onValueChange={(value) =>
                      handleInputChange("subcategory", value === NO_VALUE ? "" : value)
                    }
                    disabled={!formData.category}
                  >
                    <SelectTrigger id="subcategory">
                      <SelectValue placeholder="Select a subcategory" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_VALUE}>No subcategory</SelectItem>
                      {subcategoryOptions.map((s) => (
                        <SelectItem key={s.id} value={s.name}>
                          {s.name}
                        </SelectItem>
                      ))}
                      {formData.subcategory &&
                        !subcategoryOptions.some((s) => sameText(s.name, formData.subcategory)) && (
                          <SelectItem value={formData.subcategory}>
                            {formData.subcategory} (not in list)
                          </SelectItem>
                        )}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="product_type">Product Type</Label>
                  <Select
                    value={formData.product_type}
                    onValueChange={(value: "physical" | "digital" | "service") =>
                      handleInputChange("product_type", value)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="physical">Physical</SelectItem>
                      <SelectItem value="digital">Digital</SelectItem>
                      <SelectItem value="service">Service</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="status">Status</Label>
                  <Select
                    value={formData.status}
                    onValueChange={(value: "active" | "inactive" | "discontinued") =>
                      handleInputChange("status", value)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="inactive">Inactive</SelectItem>
                      <SelectItem value="discontinued">Discontinued</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="cost_price">
                    Cost Price <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="cost_price"
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={formData.cost_price}
                    onChange={(e) => handleInputChange("cost_price", e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="unit_price">
                    Selling Price (incl. VAT) <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="unit_price"
                    type="number"
                    step="1"
                    placeholder="0.00"
                    value={formData.unit_price}
                    onChange={(e) => handleInputChange("unit_price", e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="tax_rate">Tax Rate (%)</Label>
                  <Input
                    id="tax_rate"
                    type="number"
                    step="0.01"
                    placeholder="16"
                    value={formData.tax_rate}
                    onChange={(e) => handleInputChange("tax_rate", e.target.value)}
                  />
                </div>
                <div className={isEditMode ? "hidden" : "space-y-2"}>
                  <Label htmlFor="branchId">
                    Branch Assignment <span className="text-red-500">*</span>
                  </Label>
                  <BranchSelect
                    value={formData.branchId}
                    onValueChange={(value) => handleInputChange("branchId", value)}
                  />
                </div>
              </div>
              {isEditMode && editProduct?.id && (
                <PriceHistory productId={editProduct.id} token={token} />
              )}
            </TabsContent>

            {/* Inventory Management */}
            <TabsContent value="inventory" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                {isEditMode && (
                  <p className="col-span-2 rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
                    Stock quantities are not edited here. Use Adjust Stock, goods receiving, or stock
                    transfers so every change is recorded. Reorder levels are saved separately below.
                  </p>
                )}
                {isEditMode && editProduct?.id && (
                  <ReorderLevelsEditor
                    productId={editProduct.id}
                    branchInventory={editProduct.branchInventory ?? []}
                    token={token}
                    onSaved={onProductAdded}
                  />
                )}
                <div className={isEditMode ? "hidden" : "col-span-2 space-y-2"}>
                  <Label htmlFor="warehouse">Initial Warehouse Location</Label>
                  <WarehouseSelect
                    value={formData.warehouseId}
                    onValueChange={(value) => handleInputChange("warehouseId", value)}
                  />
                  <p className="text-xs text-gray-500">
                    Must belong to the selected branch. Leave empty to use the branch's first warehouse.
                  </p>
                </div>

                <div className={isEditMode ? "hidden" : "space-y-2"}>
                  <Label htmlFor="quantity">Current Quantity</Label>
                  <Input
                    id="quantity"
                    type="number"
                    placeholder="0"
                    value={formData.quantity}
                    onChange={(e) => handleInputChange("quantity", e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="unit_of_measurement">Unit of Measurement</Label>
                  <Input
                    id="unit_of_measurement"
                    placeholder="e.g., pcs, kg, lbs"
                    value={formData.unit_of_measurement}
                    onChange={(e) => handleInputChange("unit_of_measurement", e.target.value)}
                  />
                </div>

                <div className={isEditMode ? "hidden" : "space-y-2"}>
                  <Label htmlFor="reorder_level">Reorder Level</Label>
                  <Input
                    id="reorder_level"
                    type="number"
                    placeholder="10"
                    value={formData.reorder_level}
                    onChange={(e) => handleInputChange("reorder_level", e.target.value)}
                  />
                </div>

                <div className={isEditMode ? "hidden" : "space-y-2"}>
                  <Label htmlFor="reorder_quantity">Reorder Quantity</Label>
                  <Input
                    id="reorder_quantity"
                    type="number"
                    placeholder="20"
                    value={formData.reorder_quantity}
                    onChange={(e) => handleInputChange("reorder_quantity", e.target.value)}
                  />
                </div>
              </div>
            </TabsContent>

            {/* Physical Properties */}
            <TabsContent value="physical" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="weight">Weight</Label>
                  <Input
                    id="weight"
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={formData.weight}
                    onChange={(e) => handleInputChange("weight", e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="weight_unit">Weight Unit</Label>
                  <Select
                    value={formData.weight_unit}
                    onValueChange={(value) => handleInputChange("weight_unit", value)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="kg">Kilograms (kg)</SelectItem>
                      <SelectItem value="lbs">Pounds (lbs)</SelectItem>
                      <SelectItem value="g">Grams (g)</SelectItem>
                      <SelectItem value="oz">Ounces (oz)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="length">Length</Label>
                  <Input
                    id="length"
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={formData.length}
                    onChange={(e) => handleInputChange("length", e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="width">Width</Label>
                  <Input
                    id="width"
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={formData.width}
                    onChange={(e) => handleInputChange("width", e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="height">Height</Label>
                  <Input
                    id="height"
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={formData.height}
                    onChange={(e) => handleInputChange("height", e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="dimension_unit">Dimension Unit</Label>
                  <Select
                    value={formData.dimension_unit}
                    onValueChange={(value) => handleInputChange("dimension_unit", value)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="mm">Millimeters (mm)</SelectItem>
                      <SelectItem value="cm">Centimeters (cm)</SelectItem>
                      <SelectItem value="inches">Inches (in)</SelectItem>
                      <SelectItem value="m">Meters (m)</SelectItem>
                      <SelectItem value="ft">Feet (ft)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </TabsContent>

            {/* Supplier Information */}
            <TabsContent value="supplier" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="vendorId">
                    {isEditMode ? "Vendor" : "Mandatory Vendor"} {!isEditMode && <span className="text-red-500">*</span>}
                  </Label>
                  <VendorSelect
                    value={formData.vendorId}
                    onValueChange={(value) => handleInputChange("vendorId", value)}
                  />
                  {isEditMode && !vendorChangePending && (
                    <p className="text-xs text-muted-foreground">
                      The vendor is locked. Pick a different one to request a change.
                    </p>
                  )}
                </div>

                {vendorChangePending && (
                  <div className="col-span-2 space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 dark:bg-amber-950/20">
                    <p className="text-sm">
                      Changing the vendor needs approval. It does not change until someone else approves it
                      on the Approvals page.
                    </p>
                    <Input
                      placeholder="Why is the vendor changing? (optional)"
                      value={vendorNote}
                      onChange={(e) => setVendorNote(e.target.value)}
                    />
                    <div className="flex gap-2">
                      <Button type="button" size="sm" onClick={requestVendorChange} disabled={requestingVendor}>
                        {requestingVendor && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Request vendor change
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setFormData((prev) => ({ ...prev, vendorId: editProduct?.vendorId ?? "" }))}
                      >
                        Keep current vendor
                      </Button>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="supplier_part_number">Supplier Part Number</Label>
                  <Input
                    id="supplier_part_number"
                    placeholder="Supplier's product code"
                    value={formData.supplier_part_number}
                    onChange={(e) => handleInputChange("supplier_part_number", e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="lead_time_days">Lead Time (Days)</Label>
                  <Input
                    id="lead_time_days"
                    type="number"
                    placeholder="e.g., 7"
                    value={formData.lead_time_days}
                    onChange={(e) => handleInputChange("lead_time_days", e.target.value)}
                  />
                </div>
              </div>
            </TabsContent>
          </Tabs>

          <DialogFooter className="mt-6">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading || uploadingImage}>
              {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEditMode ? "Update Product" : "Create Product"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
