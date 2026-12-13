-- Role keys renamed in app/lib/roles.ts: isAlumni -> hasAlumniView (the alumni view),
-- and on banners isLabMember -> isCurrentMember (isLabMember now includes alumni).
UPDATE "FeatureFlag" SET "roles" = array_replace("roles", 'isAlumni', 'hasAlumniView') WHERE 'isAlumni' = ANY("roles");

UPDATE "Activity" SET "audienceRoles" = array_replace("audienceRoles", 'isAlumni', 'hasAlumniView') WHERE 'isAlumni' = ANY("audienceRoles");

UPDATE "Banner" SET "roles" = array_replace(array_replace("roles", 'isAlumni', 'hasAlumniView'), 'isLabMember', 'isCurrentMember')
WHERE 'isAlumni' = ANY("roles") OR 'isLabMember' = ANY("roles");
