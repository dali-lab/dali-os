-- AlterTable
ALTER TABLE "PixelAvatar" ADD COLUMN "items" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Carry each avatar's single accessory into the list
UPDATE "PixelAvatar" SET "items" = ARRAY["item"] WHERE "item" <> 'none';
