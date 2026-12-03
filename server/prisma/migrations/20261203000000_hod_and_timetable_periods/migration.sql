-- AlterTable
ALTER TABLE `Course` ADD COLUMN `commonSemesters` INTEGER NOT NULL DEFAULT 2;

-- AlterTable
ALTER TABLE `Teacher` ADD COLUMN `courseId` INTEGER NULL,
    ADD COLUMN `departmentId` INTEGER NULL,
    ADD COLUMN `isHod` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `TimetableSlot` ADD COLUMN `periodId` INTEGER NULL;

-- CreateTable
CREATE TABLE `TimetablePeriod` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `courseId` INTEGER NOT NULL,
    `position` INTEGER NOT NULL,
    `label` VARCHAR(40) NOT NULL,
    `startTime` VARCHAR(191) NOT NULL,
    `endTime` VARCHAR(191) NOT NULL,
    `isBreak` BOOLEAN NOT NULL DEFAULT false,

    INDEX `TimetablePeriod_courseId_position_idx`(`courseId`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Teacher` ADD CONSTRAINT `Teacher_courseId_fkey` FOREIGN KEY (`courseId`) REFERENCES `Course`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Teacher` ADD CONSTRAINT `Teacher_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `Department`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TimetablePeriod` ADD CONSTRAINT `TimetablePeriod_courseId_fkey` FOREIGN KEY (`courseId`) REFERENCES `Course`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TimetableSlot` ADD CONSTRAINT `TimetableSlot_periodId_fkey` FOREIGN KEY (`periodId`) REFERENCES `TimetablePeriod`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
