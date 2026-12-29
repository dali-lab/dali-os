-- Core membership lives in CoreAssignment; levels on the system Core domain are leftovers of the project history import.
DELETE FROM "DomainEligibility"
WHERE "domainId" IN (SELECT "id" FROM "Domain" WHERE "code" = 'CORE' AND "isSystem");
