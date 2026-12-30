export interface BankDetails {
  bankName: string;
  accountName: string;
  accountNumber: string;
  bankBranch: string;
  swiftCode: string;
  paybillNo: string;
  paybillAccount: string;
}

export interface CompanyInfo {
  name: string;
  address: string;
  phone: string[];
  email: string;
  pin: string;
  bankDetails: BankDetails;
}

/**
 * Build company info for a given branch.
 * The branch's address and phone take priority — env vars are the fallback.
 * The name is always the company's, never the branch's.
 *
 * Email, PIN and bank details have no built-in defaults: they appear on real
 * invoices, so a missing value is left off instead of printing a made-up one.
 */
export function getCompanyInfo(branch?: {
  address?: string | null;
  phone?: string | null;
}): CompanyInfo {
  const primaryPhone = branch?.phone || process.env.COMPANY_PHONE_PRIMARY || "";
  const secondaryPhone = process.env.COMPANY_PHONE_SECONDARY || "";

  return {
    name: process.env.COMPANY_NAME || "swiftpos Inc.",

    address:
      branch?.address ||
      process.env.COMPANY_ADDRESS ||
      "Enterprise Road 32, Nairobi, Kenya",

    // Skip blanks and don't print the same number twice
    phone: [...new Set([primaryPhone, secondaryPhone].filter(Boolean))],

    email: process.env.COMPANY_EMAIL || "",

    pin: process.env.COMPANY_PIN || "",

    bankDetails: {
      bankName: process.env.COMPANY_BANK_NAME || "",
      accountName:
        process.env.COMPANY_BANK_ACCOUNT_NAME || process.env.COMPANY_NAME || "",
      accountNumber: process.env.COMPANY_BANK_ACCOUNT_NUMBER || "",
      bankBranch: process.env.COMPANY_BANK_BRANCH || "",
      swiftCode: process.env.COMPANY_BANK_SWIFT || "",
      paybillNo: process.env.COMPANY_BANK_PAYBILL || "",
      paybillAccount: process.env.COMPANY_BANK_PAYBILL_ACCOUNT || "",
    },
  };
}

/** Convenience export — company defaults with no branch override */
export const defaultCompanyInfo: CompanyInfo = getCompanyInfo();
