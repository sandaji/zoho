# User Accounts

Source: `backend/prisma/seed.ts`

This file documents the seeded application users and how they sign in. If users were created manually in the app or the database has been changed since seeding, live data may differ.

## Password

All seeded users share the same password:

- If `SEED_DEFAULT_PASSWORD` is set in `backend/.env`, use that value.
- Otherwise, the development fallback password is `123456`.
- Re-running the seed preserves existing passwords unless `SEED_RESET_PASSWORDS=true` is set.

Do not use the development fallback password in production.

## Sign-in methods

### Web app: `/auth/login`

Default sign-in:

- Department ID + Access ID + password

Alternative sign-in:

- Email + password, using the "Sign in with email instead" option

Email login is disabled when `REQUIRE_ACCESS_ID_LOGIN=true`.

### POS app: `/auth/pos-login`

- Username = Access ID
- Password = shared seed password

POS sign-in is only available to `sales_rep` and `sales_manager` roles.

## Department IDs

| Department ID | Department |
|---|---|
| `admin01` | Administration |
| `sales01` | Sales & POS |
| `accounts01` | Accounts & Finance |
| `ops01` | Warehouse & Logistics |
| `proc01` | Procurement |
| `hr01` | Human Resources |

## Users

Password column shows the development fallback `123456`. If `SEED_DEFAULT_PASSWORD` is set, use that value for every user instead.

| Name | Email | Role | Branch | Department | Dept ID | Access ID | Password | Employee Code | System Access | POS Username |
|---|---|---|---|---|---|---|---|---|---|---|
| Ijamy Vincent | `admin@swift.com` | `admin` | Main Warehouse | Administration | `admin01` | `adm01` | `123456` | `AD001` | Yes | - |
| Grace Wanjiku | `ceo@swift.com` | `ceo` | Main Warehouse | Administration | `admin01` | `ceo01` | `123456` | `AD002` | Yes | - |
| Daniel Kiprop | `auditor@swift.com` | `auditor` | Main Warehouse | Administration | `admin01` | `aud01` | `123456` | `AD003` | Yes | - |
| SwiftPos Sandaji | `manager@swift.com` | `branch_manager` | Westlands Branch | Sales & POS | `sales01` | `mgr01` | `123456` | `SL001` | Yes | - |
| Alice Mideva | `cashier@swift.com` | `cashier` | Westlands Branch | Sales & POS | `sales01` | `csh01` | `123456` | `SL002` | Yes | - |
| David Rodriguez | `sales@swift.com` | `sales_rep` | Westlands Branch | Sales & POS | `sales01` | `sls01` | `123456` | `SL003` | Yes | `sls01` |
| Faith Mutua | `sales.msa@swift.com` | `sales_rep` | Mombasa Branch | Sales & POS | `sales01` | `sls02` | `123456` | `SL004` | Yes | `sls02` |
| James Donovan | `finance@swift.com` | `finance_manager` | Main Warehouse | Accounts & Finance | `accounts01` | `fin01` | `123456` | `AC001` | Yes | - |
| Beatrice Achieng | `custodian@swift.com` | `petty_cash_custodian` | Westlands Branch | Accounts & Finance | `accounts01` | `pty01` | `123456` | `AC002` | Yes | - |
| Maxwell Omenya | `max@swift.com` | `store_clerk` | Main Warehouse | Warehouse & Logistics | `ops01` | `whs01` | `123456` | `WH001` | Yes | - |
| Peter Kamau | `warehouse@swift.com` | `warehouse_manager` | Main Warehouse | Warehouse & Logistics | `ops01` | `whm01` | `123456` | `WH002` | Yes | - |
| Michael Brown | `driver@swift.com` | `driver` | Westlands Branch | Warehouse & Logistics | `ops01` | - | - | `WH003` | No | - |
| Priya Patel | `procurement@swift.com` | `purchasing_officer` | Main Warehouse | Procurement | `proc01` | `prc01` | `123456` | `PR001` | Yes | - |
| Sarah Jenkins | `hr@swift.com` | `hr_manager` | Main Warehouse | Human Resources | `hr01` | `hrm01` | `123456` | `HR001` | Yes | - |

## Notes

- `driver@swift.com` has `hasSystemAccess=false`; it is an employee record and cannot sign in when `ENFORCE_SYSTEM_ACCESS=true`.
- Access IDs and Department IDs are matched case-insensitively.
- For live user data, use Prisma Studio from `backend/` with `npm run db:studio`.
