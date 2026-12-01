// Sets the default password (Student@123) for students that already exist.
//
//   npm run db:reset-student-passwords              preview: only students who never chose their own password
//   npm run db:reset-student-passwords -- --yes     apply to those students
//   add --all to include students who already changed their password (they will be signed out and reset too)
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const DEFAULT_STUDENT_PASSWORD = 'Student@123';
const prisma = new PrismaClient();
const all = process.argv.includes('--all');
const confirmed = process.argv.includes('--yes');
const where = { role: 'STUDENT', ...(all ? {} : { mustChangePassword: true }) };

async function main() {
  const n = await prisma.user.count({ where });
  console.log(`${n} students ${all ? '' : 'who have not chosen their own password '}would get the password ${DEFAULT_STUDENT_PASSWORD}.`);
  if (!confirmed) return console.log('Nothing was changed. Run again with --yes to apply.');
  const r = await prisma.user.updateMany({
    where,
    data: { passwordHash: await bcrypt.hash(DEFAULT_STUDENT_PASSWORD, 10), mustChangePassword: false, tokenVersion: { increment: 1 } },
  });
  console.log(`Done: ${r.count} students updated.`);
}

main().finally(() => prisma.$disconnect());
