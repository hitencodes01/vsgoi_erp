import { prisma } from './prisma.js';

const DEFAULTS = { attendanceThreshold: 75, passPercent: 40 };

export async function getSettings() {
  const rows = await prisma.setting.findMany();
  // Working days: 1 = Monday ... 7 = Sunday. Lectures are only generated on these days.
  const out = { ...DEFAULTS, workingDays: [1, 2, 3, 4, 5, 6] };
  for (const r of rows) {
    if (r.key === 'workingDays') {
      const days = [...new Set(r.value.split(',').map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))].sort();
      if (days.length) out.workingDays = days;
    } else if (r.key in DEFAULTS && Number.isFinite(Number(r.value))) out[r.key] = Number(r.value);
  }
  return out;
}

export const currentSession = () => prisma.session.findFirst({ where: { isCurrent: true } });
