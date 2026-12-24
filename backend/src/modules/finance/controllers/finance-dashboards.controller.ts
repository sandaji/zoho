import { Request, Response, NextFunction } from "express";
import { AppError, ErrorCode } from "@core/errors/errors";
import { FinanceDashboardsService } from "../services/finance-dashboards.service";

const MS_DAY = 86_400_000;
const MAX_DAYS = 800;

function parseDate(value: unknown, fallback: Date): Date {
  if (typeof value !== "string" || value.trim() === "") return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, 400, `Invalid date: ${value}`);
  }
  return d;
}

/** The period asked for: month to date unless startDate / endDate are given. */
function parseRange(req: Request) {
  const now = new Date();
  const startDate = parseDate(req.query.startDate, new Date(now.getFullYear(), now.getMonth(), 1));
  const endDate = parseDate(req.query.endDate, now);
  if (endDate.getTime() < startDate.getTime()) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "The end date must not be before the start date");
  }
  if ((endDate.getTime() - startDate.getTime()) / MS_DAY > MAX_DAYS) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "Choose a period of up to about two years");
  }
  return { startDate, endDate };
}

/**
 * Branches the figures may cover. A person limited to some branches sees only
 * those (all of them when no branch is chosen); everyone else can pick any
 * branch or leave it open for the whole business.
 */
function branchScope(req: Request): string[] | undefined {
  const authorized = (req as unknown as { authorizedBranchIds?: string[] }).authorizedBranchIds;
  const requested =
    typeof req.query.branchId === "string" && req.query.branchId.trim() !== ""
      ? req.query.branchId.trim()
      : undefined;

  if (requested) {
    if (authorized && authorized.length > 0 && !authorized.includes(requested)) {
      throw new AppError(ErrorCode.FORBIDDEN, 403, "You do not have access to that branch");
    }
    return [requested];
  }
  return authorized && authorized.length > 0 ? authorized : undefined;
}

class FinanceDashboardsController {
  async cashFlow(req: Request, res: Response, next: NextFunction) {
    try {
      const { startDate, endDate } = parseRange(req);
      const target = Number(req.query.targetCash);
      const data = await FinanceDashboardsService.getCashFlowDashboard({
        startDate,
        endDate,
        branchIds: branchScope(req),
        targetCash: Number.isFinite(target) && target > 0 ? target : null,
      });
      res.json({ success: true, status: "success", data });
    } catch (error) {
      next(error);
    }
  }

  async profitLoss(req: Request, res: Response, next: NextFunction) {
    try {
      const { startDate, endDate } = parseRange(req);
      const threshold = Number(req.query.thresholdPct);
      const data = await FinanceDashboardsService.getProfitLossDashboard({
        startDate,
        endDate,
        branchIds: branchScope(req),
        thresholdPct: Number.isFinite(threshold) && threshold > 0 ? threshold : undefined,
      });
      res.json({ success: true, status: "success", data });
    } catch (error) {
      next(error);
    }
  }

  async accountActivity(req: Request, res: Response, next: NextFunction) {
    try {
      const accountId = typeof req.query.accountId === "string" ? req.query.accountId : "";
      if (!accountId) {
        throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "accountId is required");
      }
      const { startDate, endDate } = parseRange(req);
      const limit = Number(req.query.limit);
      const data = await FinanceDashboardsService.getAccountActivity({
        accountId,
        startDate,
        endDate,
        branchIds: branchScope(req),
        limit: Number.isFinite(limit) ? limit : undefined,
      });
      res.json({ success: true, status: "success", data });
    } catch (error) {
      next(error);
    }
  }
}

export default new FinanceDashboardsController();
