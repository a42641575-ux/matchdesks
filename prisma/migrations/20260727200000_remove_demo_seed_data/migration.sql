-- Remove demo/fake seeded jobs and companies from production.
--
-- The original seed file (prisma/seed.ts) created 14 fake companies with
-- .example.com websites (Arctic Fox Software, Northwind Digital, Prairie Steel
-- Works, etc.) and ~33 demo job postings with non-functioning apply URLs.
-- These were meant for local development but were accidentally seeded into
-- the production database.
--
-- Google for Jobs explicitly prohibits: fake jobs, misrepresentation of
-- employers, and jobs without a functioning way to apply. The .example.com
-- URLs violate all three. Removing them all.
--
-- NOTE: This does NOT remove CSV-imported jobs (real employers like HB Studios,
-- Instacart, etc.) — those have real company records with real websites.
-- This also does NOT remove Job Bank bulk imports (separate quality decision).

-- 1. Delete all jobs whose company has an .example.com website (the demo employers).
DELETE FROM "Job"
WHERE "companyId" IN (
  SELECT id FROM "Company" WHERE website LIKE '%.example.com'
);

-- 2. Delete the demo companies themselves (no jobs remain referencing them).
DELETE FROM "Company" WHERE website LIKE '%.example.com';

-- FraudReports cascade-delete with their jobs (onDelete: Cascade in schema),
-- so no orphaned reports remain.
