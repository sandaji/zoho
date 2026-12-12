import { redirect } from "next/navigation";

// Stock transfers live in one place: /dashboard/inventory/stock-transfer.
// This old path is kept only so existing links and bookmarks keep working.
export default function LegacyTransfersRedirect() {
  redirect("/dashboard/inventory/stock-transfer");
}
