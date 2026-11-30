import type { User } from "@/lib/types/admin";
import type { NavigationModule, NavigationPage, NavigationStats } from "@/lib/navigation";

export interface SwitcherBranch {
  id: string;
  name: string;
  code: string;
}

export interface SearchResult {
  id: string;
  label: string;
  href: string;
  type: "product" | "customer";
}

/** A navigation module after its pages have been filtered by what the user may see. */
export type VisibleModule = NavigationModule & { pages: NavigationPage[] };

export interface SidebarProps {
  user: User;
  logout: () => void;
  switchBranch: (branchId: string) => Promise<void>;
}

export type { NavigationModule, NavigationPage, NavigationStats };
