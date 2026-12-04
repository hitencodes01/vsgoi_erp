-- AlterTable
ALTER TABLE `Holiday` ADD COLUMN `courseId` INTEGER NULL;

-- AddForeignKey
ALTER TABLE `Holiday` ADD CONSTRAINT `Holiday_courseId_fkey` FOREIGN KEY (`courseId`) REFERENCES `Course`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
