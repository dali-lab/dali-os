/*
  Warnings:

  - You are about to drop the `EducationMilestone` table. All the data in the table will be lost.
  - You are about to drop the `EducationPeriod` table. All the data in the table will be lost.
  - You are about to drop the `EducationTask` table. All the data in the table will be lost.
  - You are about to drop the `EducationTaskboardSettings` table. All the data in the table will be lost.

  The Education taskboard now runs on Task and Epic (see 20261202100100_education_board_copy).
*/
-- DropForeignKey
ALTER TABLE "EducationPeriod" DROP CONSTRAINT "EducationPeriod_termId_fkey";

-- DropForeignKey
ALTER TABLE "EducationMilestone" DROP CONSTRAINT "EducationMilestone_periodId_fkey";

-- DropForeignKey
ALTER TABLE "EducationTask" DROP CONSTRAINT "EducationTask_periodId_fkey";

-- DropForeignKey
ALTER TABLE "EducationTask" DROP CONSTRAINT "EducationTask_milestoneId_fkey";

-- DropForeignKey
ALTER TABLE "EducationTask" DROP CONSTRAINT "EducationTask_createdById_fkey";

-- DropTable
DROP TABLE "EducationPeriod";

-- DropTable
DROP TABLE "EducationMilestone";

-- DropTable
DROP TABLE "EducationTask";

-- DropTable
DROP TABLE "EducationTaskboardSettings";

-- DropEnum
DROP TYPE "EducationPeriodKind";

-- DropEnum
DROP TYPE "EducationTaskStatus";
