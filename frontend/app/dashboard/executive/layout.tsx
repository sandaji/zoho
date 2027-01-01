import type { ReactNode } from "react";
import { ExecutiveSubnavShell } from "@/components/executive/executive-shell";

export default function ExecutiveLayout({ children }: { children: ReactNode }) {
  return <ExecutiveSubnavShell>{children}</ExecutiveSubnavShell>;
}
