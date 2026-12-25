// backend/src/modules/finance/services/period.service.ts
import { prisma } from '@core/database/db';
import { AppError, ErrorCode } from '@core/errors/errors';
import { FiscalStatus } from "../../../generated/enums.js";
import type { Prisma } from "../../../generated";
import { logger } from '@core/utils/logger';

export class PeriodService {
  /**
   * Get the active fiscal period for a given date.
   *
   * Fiscal years used to be created by hand (scripts/init-fiscal-year.ts), so the
   * first transaction of a new year found nothing to post into. When the date is in
   * a calendar year that has no fiscal year at all, the year is created here, with
   * the same 12 open monthly periods the script makes.
   */
  static async getActivePeriod(date: Date = new Date()) {
    const findOpen = () =>
      prisma.fiscalPeriod.findFirst({
        where: {
          startDate: { lte: date },
          endDate: { gte: date },
          status: "open",
        },
      });

    let period = await findOpen();
    if (!period) {
      // Look again either way: a request that lost the race to create the year finds it now.
      await this.ensureFiscalYearFor(date);
      period = await findOpen();
    }

    if (!period) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR as any,
        400,
        "No open fiscal period found for the specified date",
      );
    }

    return period;
  }

  /**
   * Validate if a period is open for posting
   */
  static async ensurePeriodOpen(periodId: string) {
    const period = await prisma.fiscalPeriod.findUnique({
      where: { id: periodId },
    });

    if (!period || period.status !== FiscalStatus.open) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR as any,
        400,
        "Fiscal period is closed or locked for posting",
      );
    }

    return period;
  }

  /**
   * Initialize a standard fiscal year with 12 periods
   */
  static async initializeFiscalYear(year: number) {
    return await prisma.$transaction((tx) => this.createFiscalYear(tx, year));
  }

  private static async createFiscalYear(tx: Prisma.TransactionClient, year: number) {
    const startDate = new Date(year, 0, 1); // Jan 1st
    const endDate = new Date(year, 11, 31, 23, 59, 59); // Dec 31st

    const fiscalYear = await tx.fiscalYear.create({
      data: {
        name: year.toString(),
        startDate,
        endDate,
        status: FiscalStatus.open,
      },
    });

    const periods: Array<{
      fiscalYearId: string;
      name: string;
      startDate: Date;
      endDate: Date;
      status: typeof FiscalStatus.open;
    }> = [];
    for (let month = 0; month < 12; month++) {
      const pStartDate = new Date(year, month, 1);
      const pEndDate = new Date(year, month + 1, 0, 23, 59, 59);

      periods.push({
        fiscalYearId: fiscalYear.id,
        name: pStartDate.toLocaleString("default", {
          month: "short",
          year: "numeric",
        }),
        startDate: pStartDate,
        endDate: pEndDate,
        status: FiscalStatus.open,
      });
    }

    await tx.fiscalPeriod.createMany({ data: periods });
    return fiscalYear;
  }

  /**
   * Creates the fiscal year for the calendar year of `date` when none exists.
   * Returns true only when it created one.
   *
   * It does nothing when the year exists (a period that is closed or locked there
   * was closed on purpose and stays closed), and never creates a year more than one
   * year from today, so a mistyped date cannot generate a fiscal year. Two requests
   * arriving together are serialised with a database lock, so only one creates it.
   */
  static async ensureFiscalYearFor(date: Date): Promise<boolean> {
    const year = date.getFullYear();
    const thisYear = new Date().getFullYear();
    if (year < thisYear - 1 || year > thisYear + 1) return false;

    const name = year.toString();
    if (await prisma.fiscalYear.findFirst({ where: { name }, select: { id: true } })) return false;

    try {
      let created = false;
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('fiscal-year-init'))`;
        const again = await tx.fiscalYear.findFirst({ where: { name }, select: { id: true } });
        if (again) return;
        await this.createFiscalYear(tx, year);
        created = true;
      });
      if (created) {
        logger.warn(
          { year },
          `No fiscal year existed for ${year}, so it was created automatically with 12 open monthly periods`,
        );
      }
      return created;
    } catch (err) {
      logger.error({ err, year }, "Could not create the fiscal year automatically");
      return false;
    }
  }

  /**
   * Lock a fiscal period to prevent further transactions.
   */
  static async lock(periodId: string, userId: string) {
    await this.ensurePeriodOpen(periodId);

    return prisma.$transaction(async (tx) => {
      const updatedPeriod = await tx.fiscalPeriod.update({
        where: { id: periodId },
        data: {
          isLocked: true,
          lockedAt: new Date(),
          lockedById: userId,
          status: FiscalStatus.locked,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "FiscalPeriod",
          entityId: periodId,
          action: "UPDATE",
          ...(userId
            ? {
                user: {
                  connect: { id: userId },
                },
              }
            : {}),
          changes: { action: "LOCK", reason: "Admin Action", status: "LOCKED" },
          timestamp: new Date(),
        },
      });

      return updatedPeriod;
    });
  }

  /**
   * Unlock a fiscal period to allow transactions.
   */
  static async unlock(periodId: string, userId?: string) {
    const period = await prisma.fiscalPeriod.findUnique({
      where: { id: periodId },
    });

    if (!period) {
      throw new AppError(
        ErrorCode.NOT_FOUND as any,
        404,
        "Fiscal period not found",
      );
    }

    return prisma.$transaction(async (tx) => {
      const updatedPeriod = await tx.fiscalPeriod.update({
        where: { id: periodId },
        data: {
          isLocked: false,
          lockedAt: null,
          lockedById: null,
          status: FiscalStatus.open,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "FiscalPeriod",
          entityId: periodId,
          action: "UPDATE",
          ...(userId
            ? {
                user: {
                  connect: { id: userId },
                },
              }
            : {}),
          changes: { action: "UNLOCK", reason: "Admin Action", status: "OPEN" },
          timestamp: new Date(),
        },
      });

      return updatedPeriod;
    });
  }

  /**
   * Get all fiscal periods for a given year.
   */
  static async getFiscalPeriods(year?: number) {
    const targetYear = year || new Date().getFullYear();

    return prisma.fiscalPeriod.findMany({
      where: {
        fiscalYear: {
          name: targetYear.toString(),
        },
      },
      orderBy: {
        startDate: "asc",
      },
      include: {
        lockedBy: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });
  }
}
