-- Data only. User.role belongs to the auth library's admin plugin; the app
-- authorizes on AdminMembership and never reads this column.
UPDATE "User" SET "role" = 'user' WHERE "role" LIKE '%admin%';
