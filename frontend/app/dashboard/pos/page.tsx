"use client";
// frontend/app/dashboard/pos/page.tsx
import React, { useEffect, useState, useRef, Suspense } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { AutocompleteProductSearch } from "@/components/pos/AutocompleteProductSearch";
import { POSCart } from "@/components/pos/POSCart";
import { POSPayment } from "@/components/pos/POSPayment";
import { POSSaleSuccess } from "@/components/pos/POSSaleSuccess";
import { POSCustomerSelect, Customer } from "@/components/pos/POSCustomerSelect";
import type { POSCustomerSelectHandle } from "@/components/pos/POSCustomerSelect";
import { useCashierSession } from "@/hooks/cashier/useCashierSession";
import { SessionOpenDialog } from "@/components/cashier/SessionOpenDialog";
import { CloseSessionDialog } from "@/components/pos/CloseSessionDialog";

import { POSMenuBar } from "@/components/pos/POSMenuBar";
import { getApiUrl, API_ENDPOINTS } from "@/lib/api-config";
import { getAuthHeadersWithToken } from "@/lib/api-utils";
import { computeCartTotals, lineDiscount } from "@/lib/sales-calculator";
import { POSCashier } from "@/components/pos/POSCashier";
import { POSMpesaStk } from "@/components/pos/POSMpesaStk";
import { authFetch } from "@/lib/api-client";
import { hasAdminRole } from "@/lib/role-routing";
import { useHasPermission } from "@/hooks/use-permissions";
import { workflowService, type WfInstance } from "@/lib/workflow.service";
import { PriceOverrideDialog } from "@/components/pos/PriceOverrideDialog";

// ------------------ Types ------------------
type PaymentMethod = "cash" | "card" | "mpesa" | "cheque" | "bank_transfer" | "credit";

export interface CartItem {
  productId: string;
  sku: string;
  name: string;
  unit_price: number;
  quantity: number;
  discount: number;
  discount_percent: number;
  available: number;
  tax_rate: number;
  /** Catalogue price when the line was added; a lower unit_price on a draft/quote needs approval. */
  catalog_price?: number;
  /** Server-calculated receipt values, present on completed sales. */
  subtotal?: number;
  tax_amount?: number;
  amount?: number;
}

export interface SaleData {
  id: string;
  invoice_no: string;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  amount_paid: number;
  payment_method: PaymentMethod;
  payment_reference?: string;
  items: CartItem[];
  created_at: string;
  branch?: {
    id: string;
    name: string;
    address: string | null;
    phone: string | null;
    city: string;
  } | null;
  customer?: {
    name: string;
    email?: string;
    phone?: string;
  };
}

export default function POSPage() {
  const router = useRouter();
  const { user, token, isAuthenticated, isLoading } = useAuth();
  const { toast } = useToast();
  const { hasPermission } = useHasPermission();
  const canOverridePrice = hasPermission("sales.price.override");

  // Cashier session management
  const {
    session,
    isLoading: sessionLoading,
    error: sessionError,
    openSession,
    closeSession,
    refetch: refetchSession,
  } = useCashierSession();

  // Main states
  const [cart, setCart] = useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [amountTendered, setAmountTendered] = useState<number>(0);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [orderDiscount, setOrderDiscount] = useState<number>(0);
  // Promotions the server would apply to this cart (preview only; the server re-evaluates at sale time)
  const [promoByProduct, setPromoByProduct] = useState<Record<string, { amount: number; name: string }>>({});

  // Document mode state
  const [docMode, setDocMode] = useState<"SALE" | "DRAFT" | "QUOTE">("SALE");
  const [editingDocId, setEditingDocId] = useState<string | null>(null);

  // The user's price-override requests (drafts and quotes only)
  const [overrides, setOverrides] = useState<WfInstance[]>([]);
  const [overrideItem, setOverrideItem] = useState<CartItem | null>(null);
  const [orderRequestAmount, setOrderRequestAmount] = useState<number | null>(null);

  const loadOverrides = async () => {
    try {
      const mine = await workflowService.mine();
      setOverrides(mine.filter((w) => w.entityType === "PRICE_OVERRIDE" || w.entityType === "DISCOUNT_APPROVAL"));
    } catch {
      setOverrides([]);
    }
  };

  // Every manual discount needs approval, in sales as well as drafts and quotes. Refresh now and
  // every 20s so an approval shows up without reloading the screen.
  useEffect(() => {
    if (canOverridePrice) return;
    void loadOverrides();
    const t = setInterval(() => void loadOverrides(), 20000);
    return () => clearInterval(t);
  }, [docMode, canOverridePrice]);

  /** What the customer pays for the line after its manual discount (promotions are the system's, not counted). */
  const lineNetValue = (c: CartItem) => Math.floor(c.quantity * c.unit_price) - Math.max(0, Math.floor(c.discount || 0));

  /** Open (unused) overrides that cover this line, split by state. */
  const matchingOverride = (c: CartItem, status: "APPROVED" | "PENDING") =>
    overrides.find((w) => {
      const p = (w.payload || {}) as Record<string, any>;
      return (
        w.status === status &&
        !p.consumedAt &&
        p.productId === c.productId &&
        lineNetValue(c) >= Number(p.requestedPrice) * c.quantity - 1 &&
        c.quantity <= Number(p.quantity)
      );
    });

  /** A lower price or any manual discount on a line needs approval (the server enforces this too). */
  const priceStatusFor = (c: CartItem): "none" | "needed" | "pending" | "approved" => {
    if (canOverridePrice) return "none";
    if (c.catalog_price == null || lineNetValue(c) >= Math.floor(c.quantity * c.catalog_price)) return "none";
    if (matchingOverride(c, "APPROVED")) return "approved";
    if (matchingOverride(c, "PENDING")) return "pending";
    return "needed";
  };

  /** The whole-order discount: same states, matched against an ORDER_DISCOUNT request. */
  const orderDiscountWanted = Math.floor(orderDiscount || 0);
  const orderApproval = (status: "APPROVED" | "PENDING") =>
    overrides.find((w) => {
      const p = (w.payload || {}) as Record<string, any>;
      return w.status === status && p.kind === "ORDER_DISCOUNT" && !p.consumedAt && Number(p.discount) >= orderDiscountWanted;
    });
  const orderDiscountStatus: "none" | "needed" | "pending" | "approved" =
    canOverridePrice || orderDiscountWanted <= 0
      ? "none"
      : orderApproval("APPROVED")
        ? "approved"
        : orderApproval("PENDING")
          ? "pending"
          : "needed";

  const approvedOverrideIds = (): string[] =>
    Array.from(
      new Set([
        ...cart
          .filter((c) => priceStatusFor(c) === "approved")
          .map((c) => matchingOverride(c, "APPROVED")?.id)
          .filter((id): id is string => !!id),
        ...(orderDiscountStatus === "approved" ? [orderApproval("APPROVED")?.id].filter((id): id is string => !!id) : []),
      ])
    );

  const priceBlocker = (): string | null => {
    const blocked = cart.filter((c) => {
      const s = priceStatusFor(c);
      return s === "needed" || s === "pending";
    });
    const orderBlocked = orderDiscountStatus === "needed" || orderDiscountStatus === "pending";
    if (!blocked.length && !orderBlocked) return null;
    const parts: string[] = [];
    if (blocked.length) parts.push(`${blocked.map((c) => c.name).join(", ")}: price or discount needs an approved request`);
    if (orderBlocked) parts.push("the order discount needs an approved request");
    return parts.join("; ") + ".";
  };

  const updatePrice = (productId: string, price: number) => {
    setCart((prev) =>
      prev.map((c) => {
        if (c.productId !== productId) return c;
        const lineValue = Math.floor(c.quantity * price);
        const discount =
          c.discount_percent > 0
            ? Math.floor((lineValue * c.discount_percent) / 100)
            : Math.min(c.discount, lineValue);
        return { ...c, unit_price: price, discount };
      })
    );
  };

  // Cashier session dialogs
  const [showOpenDialog, setShowOpenDialog] = useState(false);
  const [showCloseDialog, setShowCloseDialog] = useState(false);

  // Active tab
  const [activeTab] = useState("sale");

  // Post-sale modal state
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [lastSale, setLastSale] = useState<SaleData | null>(null);

  // Reference for auto-focus
  const searchInputRef = useRef<HTMLInputElement>(null);
  const customerSelectRef = useRef<POSCustomerSelectHandle>(null);

  // One idempotency key per checkout attempt. It is reused when the same sale is
  // retried (e.g. after a timeout) so the server can de-duplicate it, and is
  // cleared whenever sale contents change or the sale succeeds. Tender edits
  // are intentionally excluded so an uncertain checkout can be retried safely.
  const idempotencyKeyRef = useRef<string | null>(null);

  // ------------------ Auth Guard ------------------
  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.push("/auth/pos-login");
  }, [isAuthenticated, isLoading, router]);

  // Links from the transactions list: ?new=quote, ?new=draft or ?edit=<document id>.
  // Read from the address bar once, then clear it so a refresh does not repeat it.
  useEffect(() => {
    if (isLoading || !isAuthenticated) return;
    const params = new URLSearchParams(window.location.search);
    const edit = params.get("edit");
    const create = params.get("new");
    if (!edit && !create) return;
    router.replace("/dashboard/pos");
    if (edit) void onEditDocument(edit);
    else if (create === "quote") onNewQuote();
    else if (create === "draft") onNewDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, isAuthenticated]);

  // Auto-focus search on mount
  useEffect(() => {
    if (searchInputRef.current && activeTab === "sale") {
      searchInputRef.current.focus();
    }
  }, [activeTab]);

  // Any change to what is being sold invalidates the pending idempotency key.
  useEffect(() => {
    idempotencyKeyRef.current = null;
  }, [cart, orderDiscount, paymentMethod, paymentReference, paymentConfirmed, selectedCustomer, notes]);

  useEffect(() => {
    setPaymentReference("");
    setPaymentConfirmed(paymentMethod === "cash" || paymentMethod === "credit");
  }, [paymentMethod]);

  // Ask the server which promotions apply to the cart (sale mode only; quotes and drafts are not promoted).
  useEffect(() => {
    if (!token || cart.length === 0 || docMode !== "SALE") {
      setPromoByProduct({});
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await authFetch(getApiUrl("/v1/promotions/preview"), {
          method: "POST",
          headers: getAuthHeadersWithToken(token),
          body: JSON.stringify({
            branchId: user?.branchId ?? null,
            items: cart.map((c) => ({ productId: c.productId, quantity: c.quantity, discount: lineDiscount(c) })),
          }),
        });
        const json = await res.json();
        if (cancelled || !res.ok || !Array.isArray(json.data)) return;
        const next: Record<string, { amount: number; name: string }> = {};
        for (const r of json.data) {
          if (r?.promotion?.amount > 0) next[r.productId] = { amount: r.promotion.amount, name: r.promotion.name };
        }
        setPromoByProduct(next);
      } catch {
        if (!cancelled) setPromoByProduct({});
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [cart, token, docMode, user?.branchId]);

  // ------------------ Totals ------------------
  // Same rules as the backend (see lib/sales-calculator.ts) so the total shown
  // here is the total the server charges. Plain computation, no hooks, so it is
  // safe above the early returns.
  // Promotion discounts are added to the lines for DISPLAY only. The sale request below still sends the
  // cashier's own discounts from `cart`; the server adds the promotion itself, so nothing is counted twice.
  const calcLines = cart.map((c) => ({ ...c, discount: lineDiscount(c) + (promoByProduct[c.productId]?.amount ?? 0) }));
  const promoTotal = cart.reduce((s, c) => s + (promoByProduct[c.productId]?.amount ?? 0), 0);
  const totals = computeCartTotals(calcLines, orderDiscount);
  const { subtotal, tax, grandTotal } = totals;
  const totalDiscount = totals.itemDiscount;
  const clampedOrderDiscount = totals.orderDiscountApplied;
  const changeAmount = amountTendered - grandTotal;

  // ------------------ Cart Logic ------------------
  const addToCart = (product: any) => {
    const existing = cart.find((c) => c.productId === product.id);

    if (existing) {
      if (existing.quantity + 1 > product.available) {
        toast("Insufficient inventory", "error");
        return;
      }
      updateQuantity(product.id, existing.quantity + 1);
    } else {
      setCart((prev) => [
        ...prev,
        {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          unit_price: product.unit_price,
          catalog_price: product.unit_price,
          quantity: 1,
          discount: 0,
          discount_percent: 0,
          available: product.available,
          tax_rate: product.tax_rate ?? 0.16, // Use product's tax rate, default to 16% if not provided
        },
      ]);
    }

    toast(`${product.name} added to cart`, "success");
  };

  const updateQuantity = (productId: string, qty: number) => {
    const item = cart.find((c) => c.productId === productId);
    if (!item) return;

    if (qty <= 0) {
      removeFromCart(productId);
      return;
    }

    if (qty > item.available) {
      toast("Insufficient inventory", "error");
      return;
    }

    setCart((prev) =>
      prev.map((c) => {
        if (c.productId !== productId) return c;
        const lineValue = Math.floor(qty * c.unit_price);
        // Percentage discounts follow the new quantity; fixed ones are clamped.
        const discount =
          c.discount_percent > 0
            ? Math.floor((lineValue * c.discount_percent) / 100)
            : Math.min(c.discount, lineValue);
        return { ...c, quantity: qty, discount };
      })
    );
  };

  const updateDiscount = (productId: string, discount: number, isPercent: boolean = false) => {
    setCart((prev) =>
      prev.map((c) => {
        if (c.productId === productId) {
          const lineValue = Math.floor(c.quantity * c.unit_price);
          const value = Number.isFinite(discount) ? discount : 0;
          if (isPercent) {
            const pct = Math.max(0, Math.min(value, 100));
            return {
              ...c,
              discount_percent: pct,
              discount: Math.floor((lineValue * pct) / 100),
            };
          } else {
            const amount = Math.max(0, Math.min(Math.floor(value), lineValue));
            return {
              ...c,
              discount: amount,
              discount_percent: lineValue > 0 ? (amount / lineValue) * 100 : 0,
            };
          }
        }
        return c;
      })
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((c) => c.productId !== productId));
    toast("Item removed", "info");
  };

  // Empties the till without a message; used after a sale or document is finished.
  const resetSale = () => {
    setCart([]);
    setSelectedCustomer(null);
    setNotes("");
    setAmountTendered(0);
    setPaymentMethod("cash");
    setPaymentReference("");
    setPaymentConfirmed(false);
    setOrderDiscount(0);
  };

  // The cashier's own "Clear cart" action.
  const clearCart = () => {
    resetSale();
    toast("Cart cleared", "info");
  };

  // ------------------ Checkout ------------------
  const handleCheckout = async () => {
    if (!cart.length) {
      toast("Cart is empty", "warning");
      return;
    }

    const blocker = priceBlocker();
    if (blocker) {
      toast(blocker, "warning");
      return;
    }

    // Non-admin users must have an open cashier session (the server enforces
    // this too); stop early with a clear message and the way forward.
    const isAdminUser = hasAdminRole(user);
    if (!isAdminUser && !sessionLoading && !session) {
      toast("Open a cashier session before making a sale", "warning");
      setShowOpenDialog(true);
      return;
    }

    if (paymentMethod === "cash" && amountTendered < grandTotal) {
      toast("Insufficient amount tendered", "warning");
      return;
    }

    if (
      paymentMethod !== "cash" &&
      (!paymentConfirmed || !paymentReference.trim())
    ) {
      toast("Confirm the payment and enter its reference before checkout", "warning");
      return;
    }

    setLoading(true);

    // Reuse the same key for retries of an unchanged sale so a timeout followed
    // by a retry can't create a duplicate sale.
    if (!idempotencyKeyRef.current) idempotencyKeyRef.current = crypto.randomUUID();
    const idempotencyKey = idempotencyKeyRef.current;

    try {
      const authHeaders = getAuthHeadersWithToken(token || "");
      const headers = new Headers(authHeaders);
      headers.set("Idempotency-Key", idempotencyKey);

      const res = await authFetch(getApiUrl(API_ENDPOINTS.POS_SALES), {
        method: "POST",
        headers,
        // Identity (user, branch) comes from the auth token and prices come
        // from the product catalogue on the server - only quantities, discounts
        // and payment details are sent.
        body: JSON.stringify({
          items: cart.map((c) => ({
            productId: c.productId,
            quantity: c.quantity,
            discount: lineDiscount(c),
          })),
          discount: clampedOrderDiscount,
          payment_method: paymentMethod,
          priceOverrideApprovalIds: approvedOverrideIds(),
          expected_total: grandTotal,
          amount_paid: paymentMethod === "cash" ? amountTendered : grandTotal,
          payment_reference: paymentMethod === "cash" ? undefined : paymentReference.trim(),
          payment_confirmed: paymentMethod === "cash" ? undefined : paymentConfirmed,
          customerId: selectedCustomer?.id || undefined,
          notes: notes || undefined,
        }),
      });

      const json = await res.json();

      if (!res.ok || !json.success) {
        // Server faults carry internal details (queries, file paths) that are no use to a cashier.
        if (res.status >= 500) console.error("Checkout failed:", json.error?.message || json.message);
        toast(
          res.status >= 500
            ? "Couldn't complete the sale. Try again, and tell your administrator if it keeps failing."
            : json.error?.message || json.message || "Checkout failed",
          "error",
        );
        return;
      }

      // Store sale data and show success modal
      setLastSale({
        id: json.data.id,
        invoice_no: json.data.invoice_no,
        // Show what the server actually recorded, falling back to local figures.
        subtotal: json.data.subtotal ?? subtotal,
        discount: json.data.discount ?? totalDiscount + clampedOrderDiscount,
        tax: json.data.tax ?? tax,
        total: json.data.grand_total ?? grandTotal,
        amount_paid:
          json.data.amount_paid ?? (paymentMethod === "cash" ? amountTendered : grandTotal),
        payment_method: paymentMethod,
        payment_reference: paymentMethod === "cash" ? undefined : paymentReference.trim(),
        items: Array.isArray(json.data.sales_items)
          ? json.data.sales_items.map((line: any) => {
              const original = cart.find((item) => item.productId === line.productId);
              return {
                productId: line.productId,
                sku: original?.sku ?? "",
                name: original?.name ?? line.product?.name ?? "Item",
                unit_price: Number(line.unit_price) || 0,
                quantity: Number(line.quantity) || 0,
                discount: Number(line.discount) || 0,
                discount_percent: 0,
                available: original?.available ?? 0,
                tax_rate: Number(line.tax_rate) || 0,
                subtotal: Number(line.subtotal) || 0,
                tax_amount: Number(line.tax_amount) || 0,
                amount: Number(line.amount) || 0,
              };
            })
          : cart,
        created_at: json.data.created_date || new Date().toISOString(),
        branch: json.data.branch,
        customer: selectedCustomer
          ? {
              name: selectedCustomer.name,
              phone: selectedCustomer.phone || undefined,
            }
          : undefined,
      });
      idempotencyKeyRef.current = null;
      setShowSuccessModal(true);
      void loadOverrides();
      void refetchSession();
    } catch (error) {
      toast("Checkout failed. Please try again.", "error");
      console.error("Checkout error:", error);
    } finally {
      setLoading(false);
    }
  };

  // Handle new sale after success modal
  const handleNewSale = () => {
    setShowSuccessModal(false);
    setLastSale(null);
    resetSale();

    // Auto-focus search input for next customer
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 100);
  };

  // ------------------ Document Mode Handlers ------------------
  const onNewDraft = () => {
    setDocMode("DRAFT");
    setEditingDocId(null);
    toast("Draft mode activated", "info");
  };

  const onNewQuote = () => {
    setDocMode("QUOTE");
    setEditingDocId(null);
    toast("Quotation mode activated", "info");
  };

  const onEditDocument = async (docId: string) => {
    try {
      setLoading(true);
      const res = await authFetch(getApiUrl(API_ENDPOINTS.SALES_DOCUMENT_BY_ID(docId)), {
        headers: getAuthHeadersWithToken(token || ""),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        toast(json.error?.message || json.message || "Failed to load document", "error");
        return;
      }

      const doc = json.data;
      setDocMode(doc.type === "DRAFT" ? "DRAFT" : "QUOTE");
      setEditingDocId(docId);
      setAmountTendered(0);
      setPaymentMethod("cash");

      // Populate cart from document items
      const cartItems: CartItem[] = doc.items.map((item: any) => ({
        productId: item.productId,
        sku: item.product?.sku || "",
        name: item.product?.name || item.description || "Unknown",
        unit_price: Number(item.unitPrice),
        catalog_price: Number(item.product?.unit_price ?? item.product?.sellingPrice ?? item.unitPrice),
        quantity: item.quantity,
        discount: item.discount || 0,
        discount_percent: 0,
        available: item.product?.available || 999, // TODO: fetch actual availability
        tax_rate: item.taxRate || 0.16,
      }));
      setCart(cartItems);
      const itemDiscountTotal = doc.items.reduce(
        (sum: number, item: any) => sum + (Number(item.discount) || 0),
        0,
      );
      setOrderDiscount(
        Math.max(0, (Number(doc.discount) || 0) - itemDiscountTotal),
      );

      // Set customer
      if (doc.customer) {
        setSelectedCustomer({
          id: doc.customer.id,
          name: doc.customer.name,
          phone: doc.customer.phone,
          email: doc.customer.email,
        });
      }

      // Set notes
      setNotes(doc.notes || "");

      toast(`Loaded ${doc.type.toLowerCase()}: ${doc.documentId}`, "success");
    } catch (error) {
      toast("Failed to load document", "error");
      console.error("Load document error:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveDocument = async () => {
    if (!cart.length) {
      toast("Cart is empty", "warning");
      return;
    }

    const blocker = priceBlocker();
    if (blocker) {
      toast(blocker, "warning");
      return;
    }

    try {
      setLoading(true);

      const items = cart.map((c) => ({
        productId: c.productId,
        quantity: c.quantity,
        unitPrice: c.unit_price,
        taxRate: c.tax_rate,
        discount: c.discount,
      }));
      const priceOverrideApprovalIds = approvedOverrideIds();

      const endpoint = editingDocId
        ? API_ENDPOINTS.SALES_DOCUMENT_UPDATE_ITEMS(editingDocId)
        : API_ENDPOINTS.SALES_DOCUMENTS;

      const method = editingDocId ? "PATCH" : "POST";
      const body = editingDocId
        ? {
            items,
            discount: clampedOrderDiscount,
            customerId: selectedCustomer?.id || undefined,
            notes: notes || undefined,
            priceOverrideApprovalIds,
          }
        : {
            type: docMode,
            status: "DRAFT",
            discount: clampedOrderDiscount,
            customerId: selectedCustomer?.id || undefined,
            notes: notes || undefined,
            items,
            priceOverrideApprovalIds,
          };

      const res = await authFetch(getApiUrl(endpoint), {
        method,
        headers: getAuthHeadersWithToken(token || ""),
        body: JSON.stringify(body),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        toast(
          json.error?.message ||
            json.message ||
            `Failed to ${editingDocId ? "update" : "create"} document`,
          "error"
        );
        return;
      }

      const savedDoc = json.data;
      setEditingDocId(savedDoc.id);
      toast(`${docMode === "DRAFT" ? "Draft" : "Quotation"} saved`, "success");

      // Exit document mode and return to normal sale mode
      setDocMode("SALE");
      setEditingDocId(null);
      resetSale();
    } catch (error) {
      toast(`Failed to ${editingDocId ? "update" : "create"} document`, "error");
      console.error("Save document error:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleConvertDocument = async () => {
    if (!editingDocId || !cart.length) return;
    if (
      amountTendered > 0 &&
      paymentMethod !== "cash" &&
      paymentMethod !== "credit" &&
      (!paymentConfirmed || !paymentReference.trim())
    ) {
      toast("Confirm the payment and enter its reference before converting", "warning");
      return;
    }
    const blocker = priceBlocker();
    if (blocker) {
      toast(blocker, "warning");
      return;
    }
    setLoading(true);
    try {
      const items = cart.map((c) => ({
        productId: c.productId,
        quantity: c.quantity,
        unitPrice: c.unit_price,
        taxRate: c.tax_rate,
        discount: c.discount,
      }));
      const priceOverrideApprovalIds = approvedOverrideIds();
      const received = paymentMethod === "credit" ? 0 : Math.max(0, amountTendered);
      if (received < grandTotal && !selectedCustomer) {
        toast("Select a customer: an invoice that is not paid in full is owed by someone", "warning");
        return;
      }
      const headers = getAuthHeadersWithToken(token || "");
      const saved = await authFetch(
        getApiUrl(API_ENDPOINTS.SALES_DOCUMENT_UPDATE_ITEMS(editingDocId)),
        {
          method: "PATCH",
          headers,
          body: JSON.stringify({
            items,
            discount: clampedOrderDiscount,
            customerId: selectedCustomer?.id || null,
            notes,
            priceOverrideApprovalIds,
          }),
        }
      );
      const savedJson = await saved.json();
      if (!saved.ok || !savedJson.success) {
        toast(
          savedJson.error?.message || savedJson.message || "Unable to save invoice changes",
          "error"
        );
        return;
      }
      const converted = await authFetch(getApiUrl(API_ENDPOINTS.SALES_DOCUMENT_CONVERT(editingDocId)), {
        method: "POST",
        headers,
        body: JSON.stringify({
          customerId: selectedCustomer?.id || null,
          notes,
          amountPaid: paymentMethod === "credit" ? 0 : Math.max(0, amountTendered),
          paymentMethod,
          paymentReference: paymentReference.trim() || undefined,
          paymentConfirmed,
        }),
      });
      const convertedJson = await converted.json();
      if (!converted.ok || !convertedJson.success) {
        toast(
          convertedJson.error?.message || convertedJson.message || "Unable to convert to invoice",
          "error"
        );
        return;
      }
      // A salesman's bank/M-Pesa/card payment goes to accounts, and a credit sale over the limit
      // goes to a manager. The invoice is created once they approve.
      if (convertedJson.pendingApproval) {
        const reasons: string[] = convertedJson.pendingApproval.reasons ?? [];
        toast(
          [convertedJson.message || "Sent for approval. The invoice is created once it is approved.", ...reasons].join(" "),
          "success",
        );
        setDocMode("SALE");
        setEditingDocId(null);
        resetSale();
        router.push("/dashboard/pos/transactions");
        return;
      }
      toast(`Invoice created: ${convertedJson.data.documentId}`, "success");
      void refetchSession();
      setDocMode("SALE");
      setEditingDocId(null);
      resetSale();
      router.push(`/dashboard/pos/documents/${convertedJson.data.id}`);
    } catch (error) {
      toast("Unable to convert to invoice", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleCancelDocumentMode = () => {
    setDocMode("SALE");
    setEditingDocId(null);
    resetSale();
  };

  // ------------------ Keyboard Shortcuts ------------------
  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      // F9: Convert the loaded quote/draft to an invoice only when conversion is available.
      if (e.key === "F9" && editingDocId && !loading && cart.length > 0) {
        e.preventDefault();
        handleConvertDocument();
      }
      // F4: Clear Cart
      if (e.key === "F4" && cart.length > 0) {
        e.preventDefault();
        clearCart();
      }
      // F3: Focus product search (Alt+A adds the highlighted match — see
      // AutocompleteProductSearch's own global shortcut handling)
      if (e.key === "F3") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      // F2: Open customer search
      if (e.key === "F2") {
        e.preventDefault();
        customerSelectRef.current?.openSearch();
      }
      // ESC: Focus search - but never fight a dialog/menu that is handling
      // Escape itself (it would steal focus the moment the dialog closes).
      if (e.key === "Escape" && activeTab === "sale") {
        const target = e.target as HTMLElement | null;
        const insideOverlay = !!target?.closest?.(
          '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]'
        );
        const overlayOpen = !!document.querySelector(
          '[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]'
        );
        if (!e.defaultPrevented && !insideOverlay && !overlayOpen) {
          e.preventDefault();
          searchInputRef.current?.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyPress);
    return () => window.removeEventListener("keydown", handleKeyPress);
  }, [cart, loading, grandTotal, activeTab, editingDocId, amountTendered, paymentMethod, selectedCustomer, notes, overrides, docMode, canOverridePrice]);
  // (Hooks above must stay above the early returns below.)

  // ------------------ UI ------------------
  // Early returns live AFTER every hook above so the hook order never changes.
  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-primary" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="min-h-screen bg-muted/30 px-3 py-2">
      <div className="mx-auto max-w-[1700px] space-y-4">
        {/* ================= MENU BAR ================= */}
        <Suspense fallback={null}>
          <POSMenuBar
            token={token || ""}
            branchId={user.branchId}
            onCustomerCreated={setSelectedCustomer}
            onNewDraft={onNewDraft}
            onNewQuote={onNewQuote}
            onEditDocument={onEditDocument}
          />
        </Suspense>

        {/* ================= SESSION WARNING ================= */}
        {!sessionLoading && !session && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-border bg-warning-muted px-4 py-2">
            <p className="text-sm text-foreground">Open a cashier session to start selling.</p>
            <button
              onClick={() => setShowOpenDialog(true)}
              className="whitespace-nowrap rounded-md bg-warning px-4 py-1.5 text-sm font-medium text-warning-foreground transition hover:opacity-90"
            >
              Open session
            </button>
          </div>
        )}

        {/* ================= MAIN RESPONSIVE GRID LAYOUT ================= */}
        <div className="grid grid-cols-1 lg:grid-cols-10  gap-4 items-start">
          {/* ================= LEFT SIDE (70% - 7 Cols out of 10) ================= */}
          <div className="lg:col-span-7 space-y-4">
            {/* Customer and product search */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-4">
                {docMode !== "SALE" && (
                  <div className="flex items-center gap-3">
                    <h2 className="text-lg font-semibold text-foreground">
                      {docMode === "DRAFT" ? "Draft" : "Quotation"}
                    </h2>
                    <button
                      type="button"
                      onClick={handleCancelDocumentMode}
                      className="rounded-md border border-border px-3 py-1 text-sm text-muted-foreground hover:bg-accent"
                    >
                      Cancel {docMode === "DRAFT" ? "draft" : "quotation"}
                    </button>
                  </div>
                )}
                <POSCustomerSelect
                  ref={customerSelectRef}
                  token={token || ""}
                  selectedCustomer={selectedCustomer}
                  onCustomerSelect={setSelectedCustomer}
                />
              </div>
              <AutocompleteProductSearch
                branchId={user.branchId || ""}
                token={token || ""}
                searchInputRef={searchInputRef}
                onSelect={addToCart}
                enableGlobalShortcuts
              />
            </div>

            {promoTotal > 0 && (
              <div className="rounded-xl border border-emerald-300/60 bg-emerald-50 px-4 py-2 text-sm text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">
                <div className="font-medium">Promotions applied: -KSh {promoTotal.toLocaleString()}</div>
                <ul className="mt-1 space-y-0.5 text-xs">
                  {cart
                    .filter((c) => promoByProduct[c.productId])
                    .map((c) => (
                      <li key={c.productId}>
                        {c.name}: {promoByProduct[c.productId]!.name} (-{promoByProduct[c.productId]!.amount.toLocaleString()})
                      </li>
                    ))}
                </ul>
              </div>
            )}

            {/* Cart */}
            <div>
              <POSCart
                cart={cart}
                onUpdateQuantity={updateQuantity}
                onUpdateDiscount={updateDiscount}
                onRemove={removeFromCart}
                onClear={clearCart}
                docMode={docMode}
                editingDocId={editingDocId}
                onUpdatePrice={updatePrice}
                priceStatusFor={priceStatusFor}
                onRequestOverride={setOverrideItem}
              />
              <PriceOverrideDialog
                item={overrideItem}
                orderAmount={orderRequestAmount}
                onClose={() => {
                  setOverrideItem(null);
                  setOrderRequestAmount(null);
                }}
                onRequested={() => void loadOverrides()}
              />
            </div>
          </div>

          {/* ================= RIGHT SIDE (30% - 3 Cols out of 10) ================= */}
          <div className="lg:col-span-3 space-y-4">
            {/* Payment - Emerald tint */}
            <div className="space-y-4 rounded-xl border border-primary/15 bg-card p-4 shadow-sm">
              {paymentMethod === "mpesa" && docMode === "SALE" && cart.length > 0 && (
                <POSMpesaStk
                  amount={grandTotal}
                  defaultPhone={selectedCustomer?.phone || undefined}
                  onPaid={(code) => {
                    setPaymentReference(code);
                    setPaymentConfirmed(true);
                    toast(`M-Pesa payment received: ${code}`, "success");
                  }}
                  onReset={() => {
                    setPaymentReference("");
                    setPaymentConfirmed(false);
                  }}
                />
              )}
              <POSPayment
                subtotal={subtotal}
                tax={tax}
                totalDiscount={totalDiscount}
                orderDiscount={orderDiscount}
                setOrderDiscount={setOrderDiscount}
                grandTotal={grandTotal}
                paymentMethod={paymentMethod}
                setPaymentMethod={setPaymentMethod}
                amountTendered={amountTendered}
                setAmountTendered={setAmountTendered}
                paymentReference={paymentReference}
                setPaymentReference={setPaymentReference}
                paymentConfirmed={paymentConfirmed}
                setPaymentConfirmed={setPaymentConfirmed}
                changeAmount={changeAmount}
                onCheckout={handleCheckout}
                loading={loading}
                cartCount={cart.length}
                notes={notes}
                setNotes={setNotes}
                docMode={docMode}
                onSaveDocument={handleSaveDocument}
                onConvertDocument={handleConvertDocument}
                canConvertDocument={!!editingDocId && docMode !== "SALE"}
                orderDiscountStatus={orderDiscountStatus}
                onRequestOrderDiscount={() => setOrderRequestAmount(orderDiscountWanted)}
              />
            </div>
            {!sessionLoading && session && (
              <div className="flex justify-end">
                <button
                  onClick={() => setShowCloseDialog(true)}
                  className="rounded-md border border-border bg-card px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted"
                >
                  Close cashier session
                </button>
              </div>
            )}
            {/* <POSCashier user={user} /> */}
          </div>
        </div>
      </div>

      {/* ================= SUCCESS MODAL ================= */}
      {lastSale && (
        <POSSaleSuccess
          isOpen={showSuccessModal}
          sale={lastSale}
          changeAmount={changeAmount}
          onNewSale={handleNewSale}
        />
      )}

      {/* ================= SESSION OPEN ================= */}
      <SessionOpenDialog
        isOpen={showOpenDialog}
        onOpenChange={setShowOpenDialog}
        onOpenSession={async (openingBalance, notes) => {
          try {
            const newSession = await openSession(openingBalance, notes);
            toast("Session opened successfully", "success");
            return newSession;
          } catch (err) {
            toast(err instanceof Error ? err.message : "Failed to open session", "error");
            throw err;
          }
        }}
        isLoading={sessionLoading}
        error={sessionError}
      />

      {/* ================= CLOSE SESSION ================= */}
      {session && (
        <CloseSessionDialog
          open={showCloseDialog}
          expectedCash={session.expectedCash || 0}
          onClose={() => setShowCloseDialog(false)}
          onSubmit={async (actualCash: number, notes?: string) => {
            try {
              await closeSession(actualCash, notes || undefined);
              toast("Session closed successfully", "success");
              setShowCloseDialog(false);
            } catch (err) {
              toast(err instanceof Error ? err.message : "Failed to close session", "error");
            }
          }}
        />
      )}
    </div>
  );
}
