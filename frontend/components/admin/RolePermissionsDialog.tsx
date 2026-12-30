"use client";

import { useEffect, useState } from "react";
import { 
  Role, 
  Module, 
  fetchPermissions, 
  fetchRoleDetails, 
  syncRolePermissions 
} from "@/lib/rbac-api";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";

interface RolePermissionsDialogProps {
  role: Role | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated: () => void;
}

export function RolePermissionsDialog({
  role,
  open,
  onOpenChange,
  onUpdated,
}: RolePermissionsDialogProps) {
  const { token } = useAuth();
  const { toast } = useToast();
  const [allModules, setAllModules] = useState<Module[]>([]);
  const [selectedPermissionIds, setSelectedPermissionIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (open && token && role) {
      loadPermissions();
    }
  }, [open, token, role]);

  const loadPermissions = async () => {
    if (!token || !role) return;
    try {
      setLoading(true);
      const [modules, roleDetails] = await Promise.all([
        fetchPermissions(token),
        fetchRoleDetails(token, role.id)
      ]);
      setAllModules(modules);
      const activeIds = roleDetails.permissions?.map(p => p.permission.id) || [];
      setSelectedPermissionIds(activeIds);
    } catch (error) {
      toast("Failed to load permissions", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleTogglePermission = (id: string) => {
    setSelectedPermissionIds(prev => 
      prev.includes(id) ? prev.filter(pId => pId !== id) : [...prev, id]
    );
  };

  const handleSelectModuleAll = (module: Module, select: boolean) => {
    const modulePermissionIds = module.permissions.map(p => p.id);
    if (select) {
        setSelectedPermissionIds(prev => Array.from(new Set([...prev, ...modulePermissionIds])));
    } else {
        setSelectedPermissionIds(prev => prev.filter(id => !modulePermissionIds.includes(id)));
    }
  };

  const handleSave = async () => {
    if (!token || !role) return;
    try {
      setSaving(true);
      await syncRolePermissions(token, role.id, selectedPermissionIds);
      toast("Permissions updated successfully", "success");
      onUpdated();
      onOpenChange(false);
    } catch (error) {
      toast("Failed to update permissions", "error");
    } finally {
      setSaving(false);
    }
  };

  const filteredModules = allModules.map(m => ({
    ...m,
    permissions: m.permissions.filter(p => 
        p.name.toLowerCase().includes(search.toLowerCase()) || 
        p.code.toLowerCase().includes(search.toLowerCase()) ||
        m.name.toLowerCase().includes(search.toLowerCase())
    )
  })).filter(m => m.permissions.length > 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[700px] h-[80vh] flex flex-col p-0">
        <DialogHeader className="p-6 pb-2">
          <DialogTitle className="text-xl">{role?.name} permissions</DialogTitle>
          <DialogDescription className="sr-only">
            Choose what people with this role can do.
          </DialogDescription>
        </DialogHeader>

        <div className="px-6 py-2 border-b border-border">
            <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <Input 
                    placeholder="Filter permissions..." 
                    aria-label="Filter permissions"
                    className="pl-10 h-9"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
            </div>
        </div>

        <div className="flex-1 overflow-hidden relative">
          {loading ? (
            <div className="absolute inset-0 flex items-center justify-center z-10">
              <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <ScrollArea className="h-full px-6 py-4">
              <div className="space-y-8 pb-8">
                {filteredModules.map((module) => {
                    const allSelected = module.permissions.every(p => selectedPermissionIds.includes(p.id));
                    const someSelected = module.permissions.some(p => selectedPermissionIds.includes(p.id)) && !allSelected;
                    
                    return (
                        <div key={module.id} className="group">
                            <div className="flex items-center justify-between mb-3 pb-2 border-b border-border">
                                <h3 className="text-sm font-semibold">{module.name}</h3>
                                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                                    Select all
                                    <Checkbox 
                                        checked={allSelected ? true : (someSelected ? "indeterminate" : false)}
                                        onCheckedChange={(checked: boolean | "indeterminate") => handleSelectModuleAll(module, !!checked)}
                                        className="h-4 w-4"
                                    />
                                </label>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
                                {module.permissions.map((permission) => (
                                    <div 
                                        key={permission.id} 
                                        className="flex items-start space-x-3 p-2 rounded-lg hover:bg-accent"
                                    >
                                        <Checkbox 
                                            id={permission.id}
                                            checked={selectedPermissionIds.includes(permission.id)}
                                            onCheckedChange={() => handleTogglePermission(permission.id)}
                                            className="mt-0.5"
                                        />
                                        <label 
                                            htmlFor={permission.id}
                                            className="text-sm cursor-pointer select-none flex-1"
                                        >
                                            <div className="font-medium leading-none mb-1">{permission.name}</div>
                                            <div className="text-[11px] text-muted-foreground font-mono">{permission.code}</div>
                                        </label>
                                    </div>
                                ))}
                            </div>
                        </div>
                    );
                })}
              </div>
            </ScrollArea>
          )}
        </div>

        <DialogFooter className="p-6 pt-2 border-t border-border">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button 
            onClick={handleSave} 
            disabled={saving || loading}
            className="min-w-[120px]"
          >
            {saving ? (
                <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Saving...
                </>
            ) : "Save Changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
