"use client";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FileText, DollarSign, Upload, Plus, ChevronDown } from "lucide-react";
import Link from "next/link";

interface QuickAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  href: string;
  description: string;
}

interface QuickActionsProps {
  onActionClick?: (actionId: string) => void;
}

export const QuickActions = ({ onActionClick }: QuickActionsProps) => {
  const actions: QuickAction[] = [
    {
      id: "create-invoice",
      label: "Create Invoice",
      icon: <FileText className="h-5 w-5" />,
      href: "/dashboard/pos",
      description: "Create a new sales invoice",
    },
    {
      id: "record-payment",
      label: "Record Payment",
      icon: <DollarSign className="h-5 w-5" />,
      href: "/dashboard/finance/ar",
      description: "Record a customer payment",
    },
    {
      id: "upload-bank",
      label: "Upload Bank Statement",
      icon: <Upload className="h-5 w-5" />,
      href: "/dashboard/finance/reconciliation",
      description: "Import bank transactions",
    },
    {
      id: "journal-entry",
      label: "New Journal Entry",
      icon: <Plus className="h-5 w-5" />,
      href: "/dashboard/finance/gl",
      description: "Create a manual GL entry",
    },
  ];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="gap-2">
          <Plus className="h-4 w-4" />
          New
          <ChevronDown className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {actions.map((action) => (
          <DropdownMenuItem key={action.id} asChild>
            <Link
              href={action.href}
              onClick={() => onActionClick?.(action.id)}
              className="flex items-start gap-3"
            >
              <span className="text-muted-foreground shrink-0 mt-0.5">{action.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-foreground">{action.label}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {action.description}
                </span>
              </span>
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
