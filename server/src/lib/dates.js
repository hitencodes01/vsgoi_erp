// Dates are stored as calendar days (UTC midnight) to match MySQL DATE columns.
// "Today" is the calendar day in the college's time zone (TIMEZONE in .env, default India), not the server's, so a host in
// another country cannot shift lectures and attendance by a day.
const TIMEZONE = process.env.TIMEZONE || 'Asia/Kolkata';
export const today = () => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
export const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
export const iso = (d) => d.toISOString().slice(0, 10);
export const parseDate = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? new Date(`${s}T00:00:00Z`) : null);

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// 1 = Monday ... 7 = Sunday
export const weekdayOf = (d) => ((d.getUTCDay() + 6) % 7) + 1;
