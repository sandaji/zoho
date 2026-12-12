INSERT INTO "roles" ("id", "name", "code", "description", "isSystem", "createdAt", "updatedAt")
SELECT 'admin-' || gen_random_uuid()::text, 'Admin', 'admin', 'Full system access', true, NOW(), NOW()
WHERE NOT EXISTS (
  SELECT 1 FROM "roles" WHERE "code" = 'admin'
);

UPDATE "roles"
SET "name" = 'Admin',
    "description" = 'Full system access',
    "isSystem" = true,
    "updatedAt" = NOW()
WHERE "code" = 'admin';

UPDATE "users"
SET "role" = 'admin'
WHERE "role" IN ('super_admin', 'erp_admin');

INSERT INTO "user_roles" ("userId", "roleId")
SELECT assignments."userId", admin_role."id"
FROM "user_roles" AS assignments
JOIN "roles" AS old_role ON old_role."id" = assignments."roleId"
JOIN "roles" AS admin_role ON admin_role."code" = 'admin'
WHERE old_role."code" IN ('super_admin', 'erp_admin')
ON CONFLICT ("userId", "roleId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId", "scope")
SELECT
  admin_role."id",
  old_permissions."permissionId",
  CASE
    WHEN BOOL_OR(old_permissions."scope" = 'GLOBAL'::"AccessScope") THEN 'GLOBAL'::"AccessScope"
    WHEN BOOL_OR(old_permissions."scope" = 'BRANCH'::"AccessScope") THEN 'BRANCH'::"AccessScope"
    ELSE 'OWN'::"AccessScope"
  END
FROM "role_permissions" AS old_permissions
JOIN "roles" AS old_role ON old_role."id" = old_permissions."roleId"
JOIN "roles" AS admin_role ON admin_role."code" = 'admin'
WHERE old_role."code" IN ('super_admin', 'erp_admin')
GROUP BY admin_role."id", old_permissions."permissionId"
ON CONFLICT ("roleId", "permissionId") DO UPDATE
SET "scope" = CASE
  WHEN "role_permissions"."scope" = 'GLOBAL'::"AccessScope"
    OR EXCLUDED."scope" = 'GLOBAL'::"AccessScope"
    THEN 'GLOBAL'::"AccessScope"
  WHEN "role_permissions"."scope" = 'BRANCH'::"AccessScope"
    OR EXCLUDED."scope" = 'BRANCH'::"AccessScope"
    THEN 'BRANCH'::"AccessScope"
  ELSE 'OWN'::"AccessScope"
END;

DELETE FROM "roles"
WHERE "code" IN ('super_admin', 'erp_admin');
