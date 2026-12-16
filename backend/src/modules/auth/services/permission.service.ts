/**
 * Permission Service
 * Handles resolving and checking permissions for users based on their roles
 */

import { prisma } from "@core/database/db";
import { logger } from "@core/utils/logger";
import { AccessScope } from "../../../generated";
import { departmentAllows } from "../../../config/department-modules";

export interface ResolvedPermission {
  code: string;
  scope: AccessScope;
}

const SCOPE_PRIORITY: Record<AccessScope, number> = {
  GLOBAL: 3,
  BRANCH: 2,
  OWN: 1,
};

// Keep older permission codes mapped to their current feature checks so
// existing role assignments continue to work with scoped route middleware.
const PERMISSION_ALIASES: Record<string, string[]> = {
  "finance.reports.view": ["finance.report.aging", "admin.user.manage"],
  "purchasing.vendor.view": ["procurement.vendor.view"],
  "purchasing.vendor.manage": ["procurement.vendor.manage"],
  "purchasing.order.create": ["procurement.order.create"],
  "purchasing.order.view_all": ["procurement.order.view"],
  "purchasing.order.approve_standard": ["procurement.order.approve"],
};

function permissionCodesFor(code: string): string[] {
  const aliases = PERMISSION_ALIASES[code] ?? [];
  const canonical = Object.entries(PERMISSION_ALIASES)
    .filter(([, legacyCodes]) => legacyCodes.includes(code))
    .map(([canonicalCode]) => canonicalCode);

  return [...new Set([code, ...aliases, ...canonical])];
}

// Reached through RoleAssignment so branch isolation on User cannot hide the row.
// Someone with no role assignment has no permissions to filter anyway.
async function getDepartmentModules(userId: string): Promise<string[]> {
  const row = await prisma.roleAssignment.findFirst({
    where: { userId },
    select: { user: { select: { department: { select: { modules: true } } } } },
  });
  return row?.user?.department?.modules ?? [];
}

export class PermissionService {
  /**
   * 🔹 Get all unique permission codes for a user across all assigned roles
   * Used mainly for UI toggles / feature visibility
   */
  static async getUserPermissions(userId: string): Promise<string[]> {
    try {
      const rows = await prisma.roleAssignment.findMany({
        where: { userId },
        select: {
          role: {
            select: {
              permissions: {
                select: {
                  permission: {
                    select: { code: true },
                  },
                },
              },
            },
          },
        },
      });

      if (rows.length === 0) return [];

      const permissionSet = new Set<string>();

      for (const assignment of rows) {
        for (const rp of assignment.role.permissions) {
          permissionSet.add(rp.permission.code);
          for (const alias of permissionCodesFor(rp.permission.code)) {
            permissionSet.add(alias);
          }
        }
      }

      const modules = await getDepartmentModules(userId);
      return [...permissionSet].filter((code) => departmentAllows(modules, code));
    } catch (error) {
      logger.error(
        { userId, error: error as Error },
        "Failed to get user permissions",
      );
      return [];
    }
  }

  /**
   * 🔹 Get all role codes assigned to a user
   */
  static async getUserRoles(userId: string): Promise<string[]> {
    try {
      const rows = await prisma.roleAssignment.findMany({
        where: { userId },
        select: {
          role: {
            select: { code: true },
          },
        },
      });

      return rows.map((r) => r.role.code);
    } catch (error) {
      logger.error(
        { userId, error: error as Error },
        "Failed to get user roles",
      );
      return [];
    }
  }

  /**
   * 🔹 Get all permissions with their MAXIMUM resolved scopes
   * (GLOBAL > BRANCH > OWN)
   */
  static async getUserPermissionsWithScopes(
    userId: string,
  ): Promise<ResolvedPermission[]> {
    try {
      const rows = await prisma.roleAssignment.findMany({
        where: { userId },
        select: {
          role: {
            select: {
              permissions: {
                select: {
                  scope: true,
                  permission: {
                    select: { code: true },
                  },
                },
              },
            },
          },
        },
      });

      if (rows.length === 0) return [];

      const scopeMap = new Map<string, AccessScope>();

      for (const assignment of rows) {
        for (const rp of assignment.role.permissions) {
          const code = rp.permission.code;
          const incomingScope = rp.scope as AccessScope;
          const existingScope = scopeMap.get(code);

          if (
            !existingScope ||
            SCOPE_PRIORITY[incomingScope] > SCOPE_PRIORITY[existingScope]
          ) {
            scopeMap.set(code, incomingScope);
          }
        }
      }

      const modules = await getDepartmentModules(userId);
      return Array.from(scopeMap.entries())
        .filter(([code]) => departmentAllows(modules, code))
        .map(([code, scope]) => ({ code, scope }));
    } catch (error) {
      logger.error(
        { userId, error: error as Error },
        "Failed to get user permissions with scopes",
      );
      return [];
    }
  }

  /**
   * 🔹 Resolve scope for ONE permission
   * Optimized: single DB hit, no array scanning
   */
  static async getResolvedScope(
    userId: string,
    permissionCode: string,
  ): Promise<AccessScope | null> {
    try {
      const modules = await getDepartmentModules(userId);
      if (!departmentAllows(modules, permissionCode)) return null;

      const rows = await prisma.roleAssignment.findMany({
        where: {
          userId,
          role: {
            permissions: {
              some: {
                permission: {
                  code: { in: permissionCodesFor(permissionCode) },
                },
              },
            },
          },
        },
        select: {
          role: {
            select: {
              permissions: {
                where: {
                  permission: {
                    code: { in: permissionCodesFor(permissionCode) },
                  },
                },
                select: {
                  scope: true,
                },
              },
            },
          },
        },
      });

      if (rows.length === 0) return null;

      let resolvedScope: AccessScope | null = null;

      for (const assignment of rows) {
        for (const rp of assignment.role.permissions) {
          if (
            !resolvedScope ||
            SCOPE_PRIORITY[rp.scope] > SCOPE_PRIORITY[resolvedScope]
          ) {
            resolvedScope = rp.scope;
          }
        }
      }

      return resolvedScope;
    } catch (error) {
      logger.error(
        { userId, permissionCode, error: error as Error },
        "Failed to resolve permission scope",
      );
      return null;
    }
  }

  /**
   * 🔹 Boolean permission check (scope-agnostic)
   * ⚠️ Do NOT use for protected routes
   */
  static async hasPermission(
    userId: string,
    permissionCode: string,
  ): Promise<boolean> {
    try {
      const modules = await getDepartmentModules(userId);
      if (!departmentAllows(modules, permissionCode)) return false;

      const count = await prisma.roleAssignment.count({
        where: {
          userId,
          role: {
            permissions: {
              some: {
                permission: {
                  code: permissionCode,
                },
              },
            },
          },
        },
      });

      return count > 0;
    } catch (error) {
      logger.error(
        { userId, permissionCode, error: error as Error },
        "Failed to check permission",
      );
      return false;
    }
  }
}
