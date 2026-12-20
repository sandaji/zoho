/**
 * Authentication Service
 * Handles login, registration, and user management
 */

import type { LoginRequestDTO, RegisterRequestDTO } from "../dtos";
import { prisma } from "@core/database/db";
import { AppError, ErrorCode } from "@core/errors/errors";
import { hashPassword, verifyPassword } from "@core/utils/password";
import {
  generateToken,
  generateRefreshToken,
  verifyRefreshToken,
} from "@core/utils/jwt";
import { TokenPayload } from "../../../types";
import { logger } from "@core/utils/logger";
import { PermissionService } from "./permission.service";
import { hasAdminRole } from "@core/utils/role.helper";

// Public self-registration always receives this least-privileged role.
const DEFAULT_REGISTRATION_ROLE = "cashier";

// Roles that may use the POS sign-in (username + password only):
// salesmen, and the overview account that can see every salesman.
const POS_LOGIN_ROLES = ["sales_rep", "sales_manager"];

/**
 * Deactivated accounts can never sign in or refresh a session.
 *
 * hasSystemAccess marks employees who are only records (for example drivers
 * who appear as names on deliveries) rather than people who use the app. It is
 * enforced only when ENFORCE_SYSTEM_ACCESS=true, so it can be switched on after
 * the flag has been set correctly for everyone who should be able to sign in.
 */
function assertAccountCanSignIn(user: {
  isActive: boolean;
  hasSystemAccess: boolean;
}): void {
  if (!user.isActive) {
    throw new AppError(
      ErrorCode.FORBIDDEN,
      403,
      "This account is deactivated. Please contact your administrator.",
    );
  }
  if (process.env.ENFORCE_SYSTEM_ACCESS === "true" && !user.hasSystemAccess) {
    throw new AppError(
      ErrorCode.FORBIDDEN,
      403,
      "This account does not have system access. Please contact your administrator.",
    );
  }
}

export class AuthService {
  /**
   * Login with Department ID + Access ID + password, or email + password.
   * The POS sign-in is Access ID (the salesman's username) + password only.
   */
  async login(request: LoginRequestDTO) {
    const { email, password, departmentCode, accessId, pos } = request;
    const byDepartment = Boolean(accessId && departmentCode);
    const byPos = Boolean(pos && accessId && !departmentCode);
    const byAccessId = byDepartment || byPos;

    // Validate input
    if (!password || (!byAccessId && !email)) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        byPos || pos
          ? "Username and password are required"
          : "Department ID, Access ID and password are required",
      );
    }

    // Switch on once every web and POS user has an Access ID
    if (!byAccessId && process.env.REQUIRE_ACCESS_ID_LOGIN === "true") {
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        401,
        "Sign in with your Department ID and Access ID",
      );
    }

    // One message for every wrong value, so none can be probed separately
    const invalid = byAccessId ? "Invalid credentials" : "Invalid email or password";

    // Find user by email. Case-insensitive on purpose: emails saved by other
    // code paths (e.g. createEmployee, before it normalised them) may contain
    // uppercase letters, and lowercasing only the input made those accounts
    // impossible to find ("Invalid email or password").
    const user = await prisma.user.findFirst({
      where: byAccessId
        ? { accessId: { equals: accessId!.trim(), mode: "insensitive" } }
        : { email: { equals: email!.trim().toLowerCase(), mode: "insensitive" } },
      include: {
        branch: true,
        department: {
          select: { code: true, name: true, modules: true, isActive: true },
        },
      },
    });

    if (!user) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 401, invalid);
    }

    // Check if user has a password hash
    if (!user.passwordHash) {
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        401,
        "Account not properly configured. Please contact administrator.",
      );
    }

    // Verify password
    const isPasswordValid = await verifyPassword(password, user.passwordHash);
    if (!isPasswordValid) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 401, invalid);
    }

    // The Department ID must be the one on this person's record
    if (
      byDepartment &&
      (!user.department?.isActive ||
        user.department.code?.toLowerCase() !== departmentCode!.trim().toLowerCase())
    ) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 401, invalid);
    }

    // Checked after the password so the message cannot be used to discover
    // which emails have accounts.
    assertAccountCanSignIn(user);

    // Get user permissions and roles
    const permissions = await PermissionService.getUserPermissions(user.id);
    const roles = await PermissionService.getUserRoles(user.id);

    // Add primary role to roles list if not present (legacy support)
    if (user.role && !roles.includes(user.role)) {
      roles.push(user.role);
    }

    // The POS sign-in is only for salesmen and the overview account. The
    // password was already verified, so a specific message is safe here.
    if (byPos && !roles.some((r) => POS_LOGIN_ROLES.includes(r))) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        403,
        "This account cannot sign in to the POS.",
      );
    }

    const token = generateToken({
      userId: user.id,
      email: user.email,
      role: user.role as any,
      roles,
      branchId: user.branchId,
    });

    const refreshToken = generateRefreshToken(user.id);

    logger.info(
      { userId: user.id, email: user.email, pos: byPos },
      "User logged in",
    );

    return {
      token,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role as any,
        roles,
        branchId: user.branchId,
        branch: user.branch,
        department: user.department,
        permissions,
      },
    };
  }

  /**
   * Register new user
   */
  async register(request: RegisterRequestDTO) {
    const { email, password, name, phone, branchId } = request;

    // Validate input
    if (!email || !password || !name) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "Email, password, and name are required",
      );
    }

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    if (existingUser) {
      throw new AppError(
        ErrorCode.ALREADY_EXISTS,
        409,
        "User with this email already exists",
      );
    }

    // The role is never taken from the request: public registration always
    // gets the least-privileged role. Elevation needs an admin workflow.
    const roleCode = DEFAULT_REGISTRATION_ROLE;
    const roleToAssign = await prisma.role.findUnique({
      where: { code: roleCode },
    });

    if (!roleToAssign) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        404,
        `Role '${roleCode}' not found`,
      );
    }

    // Hash password
    const passwordHash = await hashPassword(password);

    // Create user and assign role in a transaction
    const user = await prisma.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          email: email.toLowerCase(),
          passwordHash: passwordHash,
          name,
          phone,
          role: roleCode,
          branchId,
        },
      });

      await tx.roleAssignment.create({
        data: {
          userId: newUser.id,
          roleId: roleToAssign.id,
        },
      });

      return newUser;
    });

    logger.info({ userId: user.id, email: user.email }, "User registered");

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role as any,
      roles: [roleCode], // Newly registered user has one role
    };
  }

  /**
   * Get user by ID
   */
  async getUserById(userId: string) {
    if (!userId) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "User ID is required",
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        404,
        `User with ID ${userId} not found`,
      );
    }

    // Get user permissions and roles
    const permissions = await PermissionService.getUserPermissions(user.id);
    const roles = await PermissionService.getUserRoles(user.id);

    // Add primary role to roles list if not present (legacy support)
    if (user.role && !roles.includes(user.role)) {
      roles.push(user.role);
    }

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: (user.role || "user") as any,
      roles,
      branchId: user.branchId,
      permissions,
      createdAt: user.createdAt.toISOString(),
    };
  }

  /**
   * Update user profile
   */
  async updateUser(userId: string, data: { name?: string }) {
    if (!userId) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "User ID is required",
      );
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.name && { name: data.name }),
      },
    });

    logger.info({ userId: user.id }, "User updated");

    // Get permissions and roles
    const permissions = await PermissionService.getUserPermissions(user.id);
    const roles = await PermissionService.getUserRoles(user.id);

    // Add primary role to roles list if not present (legacy support)
    if (user.role && !roles.includes(user.role)) {
      roles.push(user.role);
    }

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role || "user",
      roles,
      branchId: user.branchId,
      permissions,
    };
  }

  /**
   * Verify token payload
   */
  async verifyTokenPayload(payload: TokenPayload) {
    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
    });

    if (!user) {
      throw new AppError(ErrorCode.NOT_FOUND, 404, "User not found");
    }

    // Get permissions and roles
    const permissions = await PermissionService.getUserPermissions(user.id);
    const roles = await PermissionService.getUserRoles(user.id);

    // Add primary role to roles list if not present (legacy support)
    if (user.role && !roles.includes(user.role)) {
      roles.push(user.role);
    }

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role || "user",
      roles,
      branchId: user.branchId,
      permissions,
    };
  }

  /**
   * Switch branch context for an admin user
   * Issues a new scoped JWT with the target branchId
   */
  async switchBranch(adminUserId: string, targetBranchId: string) {
    const user = await prisma.user.findUnique({
      where: { id: adminUserId },
      include: { branch: true },
    });

    if (!user) {
      throw new AppError(ErrorCode.NOT_FOUND, 404, "User not found");
    }

    const roles = await PermissionService.getUserRoles(user.id);
    if (user.role && !roles.includes(user.role)) roles.push(user.role);
    // Same admin definition as the rest of the backend (admin, super_admin,
    // erp_admin). Checking for "admin" alone locked out super_admin accounts.
    if (!hasAdminRole({ role: user.role as any, roles })) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        403,
        "Only admin users can switch branch context",
      );
    }

    let branch = null;
    let actualTargetBranchId = null;

    if (targetBranchId !== "all") {
      branch = await prisma.branch.findUnique({
        where: { id: targetBranchId },
      });
      if (!branch) {
        throw new AppError(ErrorCode.NOT_FOUND, 404, "Target branch not found");
      }
      if (!branch.isActive) {
        throw new AppError(
          ErrorCode.OPERATION_NOT_ALLOWED,
          422,
          "Cannot switch to an inactive branch",
        );
      }
      actualTargetBranchId = targetBranchId;
    }

    const tokenPayload: TokenPayload = {
      userId: user.id,
      email: user.email,
      role: user.role as any,
      roles,
      branchId: actualTargetBranchId,
    };

    const token = generateToken(tokenPayload);
    // The refresh token remembers the chosen branch ("all" or a branch id).
    const refreshToken = generateRefreshToken(user.id, targetBranchId);
    const permissions = await PermissionService.getUserPermissions(user.id);
    logger.info(
      { adminUserId, targetBranchId },
      "Admin switched branch context",
    );

    return {
      token,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role as any,
        roles,
        branchId: actualTargetBranchId,
        branch: branch ? { id: branch.id, name: branch.name } : null,
        permissions,
      },
    };
  }

  /**
   * Refresh user token
   * Exchanges a valid refresh token for a new access token and a new refresh
   * token. This works after the access token has expired. Role, branch and
   * permissions are re-read from the database.
   */
  async refresh(refreshToken: string) {
    if (!refreshToken) {
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        401,
        "Refresh token is required",
      );
    }

    let userId: string;
    let branchContext: string | undefined;
    try {
      ({ userId, branchContext } = verifyRefreshToken(refreshToken));
    } catch {
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        401,
        "Invalid or expired refresh token",
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { branch: true },
    });

    if (!user) {
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        401,
        "Invalid or expired refresh token",
      );
    }

    assertAccountCanSignIn(user);

    // Get permissions for the new token
    const permissions = await PermissionService.getUserPermissions(user.id);
    const roles = await PermissionService.getUserRoles(user.id);

    // Add primary role if not in roles list
    if (user.role && !roles.includes(user.role)) {
      roles.push(user.role);
    }

    // An admin who switched branch keeps that context across refreshes.
    // Everyone else, and admins who never switched, get their home branch.
    let activeBranchId: string | null = user.branchId;
    let activeBranch = user.branch;
    let activeContext: string | undefined;
    if (branchContext && hasAdminRole({ role: user.role as any, roles })) {
      if (branchContext === "all") {
        activeBranchId = null;
        activeBranch = null;
        activeContext = "all";
      } else {
        const switched = await prisma.branch.findUnique({
          where: { id: branchContext },
        });
        if (switched?.isActive) {
          activeBranchId = switched.id;
          activeBranch = switched;
          activeContext = switched.id;
        }
      }
    }

    const tokenPayload: TokenPayload = {
      userId: user.id,
      email: user.email,
      role: (user.role || "user") as any,
      roles,
      branchId: activeBranchId,
    };

    const token = generateToken(tokenPayload);
    const newRefreshToken = generateRefreshToken(user.id, activeContext);
    logger.info({ userId: user.id }, "Token refreshed for user");

    return {
      token,
      refreshToken: newRefreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: (user.role || "user") as any,
        roles,
        branchId: activeBranchId,
        branch: activeBranch,
        permissions,
      },
    };
  }
}
