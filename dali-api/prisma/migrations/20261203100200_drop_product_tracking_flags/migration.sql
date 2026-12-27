-- Product tracking is unconditional now and the Education Taskboard tab is
-- role-gated in code, so these keys have no registry entry left. Drop their
-- rows so Admin -> Feature Flags doesn't carry orphaned config.
DELETE FROM "FeatureFlag" WHERE "key" IN ('product-tracking', 'education-taskboard');
