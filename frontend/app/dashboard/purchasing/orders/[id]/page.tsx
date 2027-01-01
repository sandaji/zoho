"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, Download, Package, CheckCircle, Loader2 } from "lucide-react";
import { ErrorPanel } from "@/components/common/load-state";
import ReceiveGoodsModal from "./receive-goods-modal";
import { formatCurrency } from "@/lib/utils";

import { frontendEnv } from "@/lib/env";
import { authFetch } from "@/lib/api-client";
import { hasAdminRole } from "@/lib/role-routing";
const API_URL = frontendEnv.NEXT_PUBLIC_API_URL;

interface PurchaseOrderDetail {
  id: string;
  poNumber: string;
  status:
    | "DRAFT"
    | "SUBMITTED"
    | "ACKNOWLEDGED"
    | "APPROVED"
    | "PARTIALLY_RECEIVED"
    | "RECEIVED"
    | "CLOSED"
    | "CANCELLED";
  vendor: { id: string; name: string; email?: string; phone?: string };
  branch: { id: string; name: string };
  requestedBy: { id: string; email: string; name: string };
  acknowledgedBy?: { id: string; email: string; name: string };
  approvedBy?: { id: string; email: string; name: string };
  subtotal: number;
  tax: number;
  total: number;
  items: Array<{
    id: string;
    product?: { id: string; name: string; sku: string } | null;
    productId?: string | null;
    description: string;
    lineType: "STOCKED" | "NON_STOCK";
    quantity: number;
    unitPrice: number;
    subtotal: number;
    receivedQuantity: number;
    grnItems: Array<{
      id: string;
      qtyReceived: number;
      goodsReceiptNote: { grnNumber: string; receivedAt: string };
    }>;
  }>;
  grns: Array<{
    id: string;
    grnNumber: string;
    status: string;
    receivedAt: string;
    receivedBy: { id: string; email: string; name: string };
    items: Array<{
      id: string;
      product?: { name: string } | null;
      purchaseOrderItem?: { description: string } | null;
      qtyReceived: number;
    }>;
  }>;
  notes?: string;
  expectedDeliveryDate?: string;
  submittedAt?: string;
  acknowledgedAt?: string;
  approvedAt?: string;
  closedAt?: string;
  createdAt: string;
  updatedAt: string;
}

const statusColors: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-800",
  SUBMITTED: "bg-blue-100 text-blue-800",
  ACKNOWLEDGED: "bg-violet-100 text-violet-800",
  APPROVED: "bg-emerald-100 text-emerald-800",
  PARTIALLY_RECEIVED: "bg-amber-100 text-amber-800",
  RECEIVED: "bg-green-100 text-green-800",
  CLOSED: "bg-gray-100 text-gray-800",
  CANCELLED: "bg-red-100 text-red-800",
};

export default function PurchaseOrderDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { token, user } = useAuth();
  const { showToast } = useToast();
  const [po, setPO] = useState<PurchaseOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  // Kept apart from "not found": a failed load must not claim the order does not exist
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [approving, setApproving] = useState(false);
  const [acknowledging, setAcknowledging] = useState(false);
  const [returning, setReturning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [showReceiveModal, setShowReceiveModal] = useState(false);

  useEffect(() => {
    const fetchPO = async () => {
      try {
        if (!token) {
          showToast("error", "Authentication required");
          router.push("/auth/login");
          return;
        }

        const response = await authFetch(`${API_URL}/v1/purchasing/orders/${params.id}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          cache: "default",
        });

        if (!response.ok) {
          throw new Error("Failed to fetch purchase order details");
        }

        const data = await response.json();
        setPO(data.data || data);
        setLoadError(null);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to load purchase order";
        setLoadError(message);
        showToast("error", message);
      } finally {
        setLoading(false);
      }
    };

    setLoading(true);
    fetchPO();
  }, [params.id, token, reloadKey]);

  const handleReceiveSuccess = (updatedPO: PurchaseOrderDetail) => {
    setPO(updatedPO);
    setShowReceiveModal(false);
    showToast("success", "Goods received successfully");
  };

  const handleApprove = async () => {
    if (!token || !po || approving) return;
    // Approving commits the business to this spend, so confirm the amount first
    if (
      !window.confirm(
        `Approve ${po.poNumber} for ${formatCurrency(po.total)} to ${po.vendor.name}?`,
      )
    ) {
      return;
    }

    try {
      setApproving(true);
      const response = await authFetch(`${API_URL}/v1/purchasing/orders/${po.id}/approve`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error?.message || data.message || "Failed to approve purchase order");
      }

      showToast("success", "Purchase Order approved successfully");
      setPO((prev) =>
        prev
          ? {
              ...prev,
              status: "APPROVED",
              approvedBy: data.data?.approvedBy ?? prev.approvedBy,
              approvedAt: data.data?.approvedAt ?? new Date().toISOString(),
            }
          : null
      );
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Approval failed");
    } finally {
      setApproving(false);
    }
  };

  // Finance step: acknowledge a submitted LPO so the MD / admin can approve it
  const handleAcknowledge = async () => {
    if (!token || !po) return;

    try {
      setAcknowledging(true);
      const response = await authFetch(`${API_URL}/v1/purchasing/orders/${po.id}/acknowledge`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error?.message || data.message || "Failed to acknowledge purchase order"
        );
      }

      showToast("success", "Purchase Order acknowledged — it's now waiting for approval");
      setPO((prev) =>
        prev
          ? {
              ...prev,
              status: "ACKNOWLEDGED",
              acknowledgedBy: data.data?.acknowledgedBy,
              acknowledgedAt: data.data?.acknowledgedAt ?? new Date().toISOString(),
            }
          : null
      );
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Acknowledgement failed");
    } finally {
      setAcknowledging(false);
    }
  };

  // Send the LPO back to the requester to be changed and re-submitted
  const handleReturnToDraft = async () => {
    if (!token || !po) return;
    if (
      !window.confirm(
        "Return this LPO to draft? It will have to be submitted to Finance again."
      )
    ) {
      return;
    }

    try {
      setReturning(true);
      const response = await authFetch(`${API_URL}/v1/purchasing/orders/${po.id}/status`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status: "DRAFT" }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error?.message || data.message || "Failed to return purchase order");
      }

      showToast("success", "Purchase Order returned to draft");
      setPO((prev) =>
        prev
          ? {
              ...prev,
              status: "DRAFT",
              submittedAt: undefined,
              acknowledgedAt: undefined,
              acknowledgedBy: undefined,
            }
          : null
      );
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Could not return the order");
    } finally {
      setReturning(false);
    }
  };

  // The PDF route needs the Authorization header, so fetch the file and save
  // it from a temporary URL instead of linking to the endpoint directly.
  const handleDownloadPdf = async () => {
    if (!token || !po) return;

    try {
      setDownloading(true);
      const response = await authFetch(`${API_URL}/v1/purchasing/orders/${po.id}/pdf`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error?.message || data?.message || "Failed to download PDF");
      }

      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `LPO-${po.poNumber}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Give the browser a moment to start the download before releasing it.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Failed to download PDF");
    } finally {
      setDownloading(false);
    }
  };

  const handleSubmitForApproval = async () => {
    if (!token || !po) return;

    try {
      setSubmitting(true);
      const response = await authFetch(`${API_URL}/v1/purchasing/orders/${po.id}/status`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status: "SUBMITTED" }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error?.message || data.message || "Failed to submit purchase order");
      }

      showToast("success", "Purchase Order submitted to Finance");
      setPO((prev) =>
        prev ? { ...prev, status: "SUBMITTED", submittedAt: new Date().toISOString() } : null
      );
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-slate-600">Loading purchase order...</div>
      </div>
    );
  }

  if (!po && loadError) {
    return (
      <ErrorPanel
        title="This purchase order could not be loaded"
        message={loadError}
        onRetry={() => setReloadKey((k) => k + 1)}
        loading={loading}
      />
    );
  }

  if (!po) {
    return (
      <div className="min-h-screen bg-slate-50 p-8">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-slate-900 mb-4">Purchase Order Not Found</h1>
          <Button onClick={() => router.back()} variant="outline">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Go Back
          </Button>
        </div>
      </div>
    );
  }

  const canReceiveGoods = ["APPROVED", "PARTIALLY_RECEIVED"].includes(po.status);
  // Workflow: procurement submits -> Finance acknowledges -> MD / admin approves.
  // These mirror the backend rules (which are the real enforcement).
  const permissions = user?.permissions || [];
  const isAdminRole = hasAdminRole(user);
  const isRequester = po.requestedBy?.id === user?.id;
  // Same KSH amount tiers as the backend
  const approvalLevel =
    po.total < 10000 ? "standard" : po.total < 100000 ? "high_value" : "executive";
  const hasApprovePermission =
    isAdminRole ||
    permissions.includes(`purchasing.order.approve_${approvalLevel}`) ||
    permissions.includes("purchasing.order.approve_executive");

  const canSubmit =
    po.status === "DRAFT" &&
    (isRequester || isAdminRole || permissions.includes("purchasing.order.submit"));
  const canAcknowledge =
    po.status === "SUBMITTED" &&
    !isRequester &&
    (isAdminRole || permissions.includes("purchasing.order.acknowledge"));
  const canApprove =
    po.status === "ACKNOWLEDGED" &&
    !isRequester &&
    po.acknowledgedBy?.id !== user?.id &&
    hasApprovePermission;
  const canReturn = canAcknowledge || canApprove;

  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 rounded-lg shadow-sm border border-slate-200">
          <div className="flex items-center gap-4">
            <Button variant="outline" size="sm" onClick={() => router.back()}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-bold text-slate-900">{po.poNumber}</h1>
                <Badge className={statusColors[po.status]}>{po.status.replace(/_/g, " ")}</Badge>
              </div>
              <p className="text-sm text-slate-600 mt-1">
                Created on {new Date(po.createdAt).toLocaleDateString()}
              </p>
            </div>
          </div>

          {/* Inline Timeline & Actions */}
          <div className="flex flex-col md:flex-row items-start md:items-center gap-6">
            {/* Timeline */}
            <div className="flex items-center gap-4 text-xs">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-emerald-600"></div>
                <div>
                  <div className="font-medium text-slate-900">Created</div>
                  <div className="text-slate-500">{new Date(po.createdAt).toLocaleDateString()}</div>
                </div>
              </div>
              {po.submittedAt && (
                <>
                  <div className="w-4 h-px bg-slate-300"></div>
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-emerald-600"></div>
                    <div>
                      <div className="font-medium text-slate-900">Submitted</div>
                      <div className="text-slate-500">{new Date(po.submittedAt).toLocaleDateString()}</div>
                    </div>
                  </div>
                </>
              )}
              {po.acknowledgedAt && (
                <>
                  <div className="w-4 h-px bg-slate-300"></div>
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-emerald-600"></div>
                    <div>
                      <div className="font-medium text-slate-900">Acknowledged</div>
                      <div className="text-slate-500">{new Date(po.acknowledgedAt).toLocaleDateString()}</div>
                    </div>
                  </div>
                </>
              )}
              {po.approvedAt && (
                <>
                  <div className="w-4 h-px bg-slate-300"></div>
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-emerald-600"></div>
                    <div>
                      <div className="font-medium text-slate-900">Approved</div>
                      <div className="text-slate-500">{new Date(po.approvedAt).toLocaleDateString()}</div>
                    </div>
                  </div>
                </>
              )}
              {po.closedAt && (
                <>
                  <div className="w-4 h-px bg-slate-300"></div>
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-slate-400"></div>
                    <div>
                      <div className="font-medium text-slate-900">Closed</div>
                      <div className="text-slate-500">{new Date(po.closedAt).toLocaleDateString()}</div>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2">
              {canSubmit && (
                <Link href={`/dashboard/purchasing/orders/${po.id}/edit`}>
                  <Button variant="outline" size="sm">Edit</Button>
                </Link>
              )}
              {canSubmit && (
                <Button
                  onClick={handleSubmitForApproval}
                  disabled={submitting}
                  size="sm"
                  className="bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle className="mr-2 h-4 w-4" />}
                  Submit to Finance
                </Button>
              )}
              {canAcknowledge && (
                <Button
                  onClick={handleAcknowledge}
                  disabled={acknowledging}
                  size="sm"
                  className="bg-violet-600 hover:bg-violet-700 text-white"
                >
                  {acknowledging ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle className="mr-2 h-4 w-4" />}
                  Acknowledge
                </Button>
              )}
              {canReturn && (
                <Button
                  onClick={handleReturnToDraft}
                  disabled={returning}
                  variant="outline"
                  size="sm"
                  className="border-red-300 text-red-700 hover:bg-red-50"
                >
                  {returning && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Return to Draft
                </Button>
              )}
              {canApprove && (
                <Button
                  onClick={handleApprove}
                  disabled={approving}
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {approving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle className="mr-2 h-4 w-4" />}
                  Approve
                </Button>
              )}
              {canReceiveGoods && (
                <Button
                  onClick={() => setShowReceiveModal(true)}
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  <Package className="mr-2 h-4 w-4" />
                  Receive
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadPdf}
                disabled={downloading}
              >
                {downloading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                Download PDF
              </Button>
            </div>
          </div>
        </div>

        {/* Order Details Card - Reduced Size */}
        <Card>
          <CardContent className="p-4">
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              <div>
                <div className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1">Vendor</div>
                <div className="text-sm font-semibold text-slate-900">{po.vendor.name}</div>
                {po.vendor.email && <div className="text-xs text-slate-600">{po.vendor.email}</div>}
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1">Branch</div>
                <div className="text-sm font-semibold text-slate-900">{po.branch.name}</div>
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1">Requested By</div>
                <div className="text-sm font-semibold text-slate-900">{po.requestedBy.name}</div>
                <div className="text-xs text-slate-600">{po.requestedBy.email}</div>
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1">Acknowledged By</div>
                <div className="text-sm font-semibold text-slate-900">
                  {po.acknowledgedBy?.name || (po.status === "SUBMITTED" ? "Awaiting Finance" : "-")}
                </div>
                {po.acknowledgedBy?.email && <div className="text-xs text-slate-600">{po.acknowledgedBy.email}</div>}
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1">Approved By</div>
                <div className="text-sm font-semibold text-slate-900">{po.approvedBy?.name || "Pending"}</div>
                {po.approvedBy?.email && <div className="text-xs text-slate-600">{po.approvedBy.email}</div>}
              </div>
            </div>
            {(po.expectedDeliveryDate || po.notes) && (
              <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4">
                {po.expectedDeliveryDate && (
                  <div>
                    <div className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1">Expected Delivery</div>
                    <div className="text-sm font-semibold text-slate-900">{new Date(po.expectedDeliveryDate).toLocaleDateString()}</div>
                  </div>
                )}
                {po.notes && (
                  <div className="md:col-span-2">
                    <div className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1">Notes</div>
                    <div className="text-sm text-slate-700">{po.notes}</div>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Line Items - Full Width */}
        <Card>
          <CardHeader className="bg-slate-50 border-b py-4">
            <CardTitle className="text-lg">Line Items</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 p-0">
            <Table numbered>
              <TableHeader>
                <TableRow className="border-slate-200 hover:bg-transparent">
                  <TableHead className="h-12 text-slate-700 font-semibold pl-6">Product</TableHead>
                  <TableHead className="h-12 text-right text-slate-700 font-semibold">Qty Ordered</TableHead>
                  <TableHead className="h-12 text-right text-slate-700 font-semibold">Unit Price</TableHead>
                  <TableHead className="h-12 text-right text-slate-700 font-semibold">Received</TableHead>
                  <TableHead className="h-12 text-right text-slate-700 font-semibold pr-6">Subtotal</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {po.items.map((item) => (
                  <TableRow key={item.id} className="hover:bg-slate-50">
                    <TableCell className="py-4 pl-6">
                      <div>
                        <div className="font-medium text-slate-900">{item.product?.name ?? item.description}</div>
                        <div className="text-sm text-slate-600">{item.lineType === "NON_STOCK" ? "Internal use" : `SKU: ${item.product?.sku ?? "—"}`}</div>
                      </div>
                    </TableCell>
                    <TableCell className="text-right py-4">{item.quantity}</TableCell>
                    <TableCell className="text-right py-4">{formatCurrency(item.unitPrice)}</TableCell>
                    <TableCell className="text-right py-4">
                      <Badge
                        variant={item.receivedQuantity === item.quantity ? "default" : "secondary"}
                        className={
                          item.receivedQuantity === item.quantity
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }
                      >
                        {item.receivedQuantity}/{item.quantity}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right py-4 font-medium pr-6">
                      {formatCurrency(item.subtotal)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Summary - Below Line Items, Aligned Right */}
        <div className="flex justify-end">
          <Card className="w-full md:w-1/2 lg:w-1/3">
            <CardHeader className="bg-slate-50 border-b py-4">
              <CardTitle className="text-lg">Summary</CardTitle>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="space-y-4">
                <div className="flex justify-between">
                  <span className="text-slate-600">Subtotal:</span>
                  <span className="font-semibold text-slate-900">{formatCurrency(po.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Tax:</span>
                  <span className="font-semibold text-slate-900">{formatCurrency(po.tax)}</span>
                </div>
                <div className="h-px bg-slate-200 my-4"></div>
                <div className="flex justify-between text-lg">
                  <span className="font-semibold text-slate-900">Total:</span>
                  <span className="font-bold text-emerald-600">{formatCurrency(po.total)}</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* GRN History */}
        {po.grns && po.grns.length > 0 && (
          <Card>
            <CardHeader className="bg-slate-50 border-b py-4">
              <CardTitle className="text-lg">Goods Receipt History</CardTitle>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="space-y-4">
                {po.grns.map((grn) => (
                  <div key={grn.id} className="border border-slate-200 rounded-lg p-4 hover:bg-slate-50">
                    <div className="flex items-start justify-between mb-3">
                      <div>
                        <div className="font-semibold text-slate-900">{grn.grnNumber}</div>
                        <div className="text-sm text-slate-600 mt-1">
                          Received by {grn.receivedBy.name} on {new Date(grn.receivedAt).toLocaleDateString()}
                        </div>
                      </div>
                      <Badge className="bg-green-100 text-green-800">{grn.status}</Badge>
                    </div>
                    <div className="text-sm text-slate-700">
                      <div className="font-medium mb-2">Items received:</div>
                      <ul className="space-y-1 ml-4">
                        {grn.items.map((item) => (
                          <li key={item.id} className="text-slate-600">
                            {item.product?.name ?? item.purchaseOrderItem?.description ?? "Received item"}: {item.qtyReceived} units
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Receive Goods Modal */}
      {showReceiveModal && (
        <ReceiveGoodsModal
          purchaseOrder={po}
          onClose={() => setShowReceiveModal(false)}
          onSuccess={handleReceiveSuccess}
        />
      )}
    </div>
  );
}
