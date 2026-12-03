// Removes ALL students and ALL faculty, plus everything that hangs off them:
// faculty assignments, coordinators, lectures, attendance, exams, marks, fees and payments.
// Keeps: admin accounts, courses, departments, subjects, sessions and settings.
//
//   npm run db:clear-people                       shows what would be deleted, deletes nothing
//   npm run db:clear-people -- --yes              actually deletes students AND faculty
//   npm run db:clear-people -- --faculty --yes    only faculty (and the assignments, timetable entries, lectures and attendance tied to them)
//   npm run db:clear-people -- --students --yes   only students
//
// To also delete the subjects, add --subjects. Take a database backup first (mysqldump). This cannot be undone.
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const confirmed = process.argv.includes('--yes');
const withSubjects = process.argv.includes('--subjects');
const onlyFaculty = process.argv.includes('--faculty');
const onlyStudents = process.argv.includes('--students');
const roles = onlyFaculty ? ['TEACHER'] : onlyStudents ? ['STUDENT'] : ['STUDENT', 'TEACHER'];
const PEOPLE = { role: { in: roles } };
const withFaculty = roles.includes('TEACHER');

async function counts() {
  const [students, faculty, assignments, lectures, attendance, exams, fees, subjects, admins] = await Promise.all([
    prisma.student.count(), prisma.teacher.count(), prisma.assignment.count(), prisma.lecture.count(), prisma.attendance.count(),
    prisma.exam.count(), prisma.feeDemand.count(), prisma.subject.count(), prisma.user.count({ where: { role: 'ADMIN' } }),
  ]);
  return { students, faculty, assignments, lectures, attendance, exams, feeDemands: fees, subjects, admins };
}

async function main() {
  console.log('Before:', await counts());
  if (!confirmed) {
    console.log(`\nNothing was deleted. Run again with --yes to delete all ${roles.includes('STUDENT') ? 'students' : ''}${roles.length === 2 ? ' and ' : ''}${withFaculty ? 'faculty' : ''}${withSubjects ? ' and all subjects' : ''}.`);
    return;
  }
  await prisma.$transaction([
    // Assignments first: the database stops a faculty member from being removed while one exists.
    // Deleting them also removes their timetable entries, lectures, attendance, exams and marks.
    ...(withFaculty ? [prisma.assignment.deleteMany(), prisma.coordinator.deleteMany()] : []),
    prisma.notice.deleteMany({ where: { createdBy: PEOPLE } }),
    // Removing the user removes the student / faculty profile, coordinators, fees, payments and reset codes.
    prisma.user.deleteMany({ where: PEOPLE }),
    ...(withSubjects ? [prisma.subject.deleteMany()] : []),
  ]);
  console.log('\nAfter: ', await counts());
}

main().finally(() => prisma.$disconnect());
