-- Infra change requests are gone: students manage their own apps in Fly and Neon, and
-- Core-only work shows up in the console from live data. No request was ever created.
DROP TABLE "InfraRequest";
DROP TYPE "InfraRequestStatus";
