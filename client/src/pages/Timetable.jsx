import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useFetch } from '../useFetch.js';
import { Card, Status, fmtDate } from '../components/ui.jsx';
import ClassPicker, { classReady } from '../components/ClassPicker.jsx';
import WeekGrid, { DAY_NAMES } from '../components/WeekGrid.jsx';
import { Feedback, useSaver } from '../components/forms.jsx';

// Upcoming holidays, visible to everyone next to the timetable.
function UpcomingHolidays({ admin }) {
  const { data } = useFetch('/holidays?upcoming=1');
  if (!data?.rows.length) return null;
  return (
    <Card title="Upcoming holidays" note={admin ? undefined : 'Lectures are suspended automatically on these days'}>
      <ul className="plain">
        {data.rows.slice(0, 6).map((h) => (
          <li key={h.id}><strong>{h.title}</strong> <span className="muted">{fmtDate(h.startDate)}{h.days > 1 ? ` – ${fmtDate(h.endDate)} (${h.days} days)` : ''}{admin ? ` · ${h.course}` : ''}</span></li>
        ))}
      </ul>
      {admin && <Link to="/holidays">Manage holidays</Link>}
    </Card>
  );
}

// Faculty and students: their own week.
export function MyTimetable() {
  const { user } = useAuth();
  const { data, loading, error } = useFetch('/timetable/mine');
  return (
    <>
      <h1>{user.role === 'TEACHER' ? 'My timetable' : 'Timetable'}</h1>
      <Card title="Weekly timetable" note="Lectures appear on your schedule automatically from this timetable">
        <Status loading={loading} error={error}>{data && <WeekGrid days={data.days} slots={data.slots} showClass={user.role === 'TEACHER'} showTeacher={user.role === 'STUDENT'} />}</Status>
      </Card>
      <UpcomingHolidays />
      <p><Link to="/lectures">See dated lectures</Link></p>
    </>
  );
}

// ---------- the grid: one cell per period and day ----------
function Cell({ slot, assignments, busy, onPick, onRoom }) {
  const [room, setRoom] = useState(slot?.room ?? '');
  useEffect(() => setRoom(slot?.room ?? ''), [slot?.id, slot?.room]);
  return (
    <td>
      <select value={slot ? String(slot.assignmentId) : ''} disabled={busy} onChange={(e) => onPick(slot, e.target.value, room)} aria-label="Subject">
        <option value="">free</option>
        {assignments.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
      </select>
      {slot && <input className="room" placeholder="Room" value={room} disabled={busy} onChange={(e) => setRoom(e.target.value)} onBlur={() => room !== slot.room && onRoom(slot, room)} aria-label="Room" />}
    </td>
  );
}

// Admin and head of department: fill the day structure of one section with subjects. Lectures are created automatically.
function TimetableEditor() {
  const { user } = useAuth();
  const meta = useFetch('/meta');
  const [cls, setCls] = useState({ courseId: '', departmentId: '', semester: '', section: '' });
  const s = useSaver();
  // The common first-year view is for the admin (and a course-wide head); a department head works within the department.
  const canCommon = !meta.data?.hod || meta.data.hod.scopes.some((x) => x.departmentId === null);
  const ready = meta.data && classReady(meta.data, cls, { common: canCommon }) && cls.section;
  const qs = new URLSearchParams(Object.entries(cls).filter(([, v]) => v)).toString();
  const grid = useFetch(ready ? `/timetable/class?${qs}` : '');
  const d = grid.data;

  const write = (fn) => s.run(async () => { await fn(); s.setOk('Saved. Upcoming lectures were updated.'); grid.reload(); });
  const body = (slot, assignmentId, room, period, day) => ({ assignmentId: Number(assignmentId), weekday: day, periodId: period.id, room });
  const pick = (period, day) => (slot, assignmentId, room) => write(async () => {
    if (!assignmentId) {
      if (slot) await api(`/timetable/${slot.id}`, { method: 'DELETE' });
    } else await api(slot ? `/timetable/${slot.id}` : '/timetable', { method: slot ? 'PUT' : 'POST', body: body(slot, assignmentId, room, period, day) });
  });
  const roomChange = (period, day) => (slot, room) => write(() => api(`/timetable/${slot.id}`, { method: 'PUT', body: body(slot, slot.assignmentId, room, period, day) }));
  const removeLoose = (slot) => {
    if (window.confirm(`Delete ${slot.code} on ${DAY_NAMES[slot.weekday - 1]} ${slot.startTime}?`)) write(() => api(`/timetable/${slot.id}`, { method: 'DELETE' }));
  };

  return (
    <>
      <h1>{user.role === 'ADMIN' ? 'Timetable' : 'Department timetable'}</h1>
      <Card title="Choose a section" note="Pick a class and fill its week below. Each change updates the upcoming lectures right away.">
        {meta.data && <div className="form-grid"><ClassPicker meta={meta.data} value={cls} onChange={setCls} withSection common={canCommon} /></div>}
      </Card>
      {ready && (
        <Status loading={grid.loading && !d} error={grid.error}>
          {d && (d.periods.length === 0 ? (
            <Card title="This course has no day structure yet">
              {user.role === 'ADMIN'
                ? <p>First define the periods and breaks of its day. <Link className="btn" to="/timetable/structure">Set up the day structure</Link></p>
                : <p className="state">The admin has not defined the periods for this course yet.</p>}
            </Card>
          ) : (
            <Card title="Weekly timetable" note={d.assignments.length ? 'Choose a subject for each period. “free” leaves it empty.' : undefined}>
              {d.assignments.length === 0 && <p className="state">No faculty are assigned to this section’s subjects yet. Use Faculty assignment first.</p>}
              <Feedback error={s.error} ok={s.ok} />
              <div className="table-wrap">
                <table className="tbl tt">
                  <thead><tr><th>Period</th>{d.days.map((x) => <th key={x}>{DAY_NAMES[x - 1]}</th>)}</tr></thead>
                  <tbody>
                    {d.periods.map((p) => (
                      <tr key={p.id} className={p.isBreak ? 'break' : ''}>
                        <th scope="row">{p.label}<div className="muted">{p.startTime}–{p.endTime}</div></th>
                        {p.isBreak
                          ? <td colSpan={d.days.length} className="muted">Break</td>
                          : d.days.map((day) => <Cell key={day} slot={d.slots.find((x) => x.periodId === p.id && x.weekday === day)} assignments={d.assignments} busy={s.busy} onPick={pick(p, day)} onRoom={roomChange(p, day)} />)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {d.slots.some((x) => !x.periodId) && (
                <>
                  <h3>Entries outside the day structure</h3>
                  <p className="muted">These were made before the structure existed. Delete them and add the subject in the grid.</p>
                  <WeekGrid days={d.days} slots={d.slots.filter((x) => !x.periodId)} showTeacher onDelete={removeLoose} />
                </>
              )}
            </Card>
          ))}
        </Status>
      )}
      <UpcomingHolidays admin={user.role === 'ADMIN'} />
    </>
  );
}

export default function Timetable() {
  const { user } = useAuth();
  return user.role === 'ADMIN' || user.isHod ? <TimetableEditor /> : <MyTimetable />;
}

// ---------- admin: the structure of the day, per course ----------
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function TimetableStructure() {
  const meta = useFetch('/meta');
  const [courseId, setCourseId] = useState('');
  const q = useFetch(courseId ? `/timetable/structure?courseId=${courseId}` : '');
  const [rows, setRows] = useState([]);
  const [gen, setGen] = useState({ start: '09:00', length: '50', count: '7', breakAfter: '3', breakLength: '30' });
  const [from, setFrom] = useState('');
  const s = useSaver();

  useEffect(() => { if (q.data) setRows(q.data.periods.map((p) => ({ ...p }))); }, [q.data]);
  const hasSaved = rows.some((r) => r.id);
  const set = (i, patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const generate = () => {
    if (hasSaved && !window.confirm('This replaces the current periods and removes the timetable entries placed in them. Continue?')) return;
    const len = Number(gen.length);
    const out = [];
    let t = toMin(gen.start);
    for (let n = 1; n <= Number(gen.count); n += 1) {
      out.push({ label: `Period ${n}`, startTime: fromMin(t), endTime: fromMin(t + len), isBreak: false });
      t += len;
      if (Number(gen.breakAfter) === n && Number(gen.breakLength) > 0) {
        out.push({ label: 'Break', startTime: fromMin(t), endTime: fromMin(t + Number(gen.breakLength)), isBreak: true });
        t += Number(gen.breakLength);
      }
    }
    setRows(out);
  };
  const add = () => {
    const last = rows[rows.length - 1];
    const start = last ? last.endTime : '09:00';
    setRows([...rows, { label: `Period ${rows.filter((r) => !r.isBreak).length + 1}`, startTime: start, endTime: fromMin(toMin(start) + 50), isBreak: false }]);
  };
  const save = () => s.run(async () => {
    const periods = [...rows].sort((a, b) => a.startTime.localeCompare(b.startTime)).map(({ id, label, startTime, endTime, isBreak }) => ({ id, label, startTime, endTime, isBreak }));
    await api(`/timetable/structure/${courseId}`, { method: 'PUT', body: { periods } });
    s.setOk('Day structure saved. Timetable entries and upcoming lectures follow the new times.');
    q.reload();
  });
  const copy = () => s.run(async () => { await api(`/timetable/structure/${courseId}/copy`, { method: 'POST', body: { fromCourseId: Number(from) } }); s.setOk('Copied.'); q.reload(); });

  return (
    <>
      <h1>Day structure</h1>
      <Card title="Course" note="The periods and breaks of a college day, set once per course. The timetable then only needs subjects placed in them.">
        <div className="filters">
          <label>Course
            <select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">Choose…</option>
              {meta.data?.courses.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
            </select>
          </label>
        </div>
      </Card>
      {courseId && (
        <Status loading={q.loading && !q.data} error={q.error}>
          {q.data && (
            <>
              {rows.length === 0 && (
                <Card title="Copy another course’s structure">
                  <div className="filters">
                    <label>From
                      <select value={from} onChange={(e) => setFrom(e.target.value)}>
                        <option value="">Choose…</option>
                        {meta.data.courses.filter((c) => String(c.id) !== courseId).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
                      </select>
                    </label>
                    <button type="button" className="btn" disabled={!from || s.busy} onClick={copy}>Copy structure</button>
                  </div>
                </Card>
              )}
              <Card title="Quick start" note="Fills the periods below. You can edit every row afterwards.">
                <div className="filters">
                  <label>First period starts<input type="time" value={gen.start} onChange={(e) => setGen({ ...gen, start: e.target.value })} /></label>
                  <label>Minutes per period<input type="number" min="10" max="240" value={gen.length} onChange={(e) => setGen({ ...gen, length: e.target.value })} /></label>
                  <label>Periods<input type="number" min="1" max="12" value={gen.count} onChange={(e) => setGen({ ...gen, count: e.target.value })} /></label>
                  <label>Break after period<input type="number" min="0" max="12" value={gen.breakAfter} onChange={(e) => setGen({ ...gen, breakAfter: e.target.value })} /></label>
                  <label>Break minutes<input type="number" min="0" max="120" value={gen.breakLength} onChange={(e) => setGen({ ...gen, breakLength: e.target.value })} /></label>
                  <button type="button" className="btn ghost" onClick={generate}>Fill periods</button>
                </div>
              </Card>
              <Card title="Periods and breaks">
                {rows.length === 0 ? <p className="state">No periods yet. Use Quick start or add one.</p> : (
                  <div className="table-wrap">
                    <table className="tbl">
                      <thead><tr><th>Name</th><th>Starts</th><th>Ends</th><th>Break</th><th /></tr></thead>
                      <tbody>
                        {rows.map((r, i) => (
                          <tr key={r.id ?? `n${i}`}>
                            <td><input value={r.label} onChange={(e) => set(i, { label: e.target.value })} /></td>
                            <td><input type="time" value={r.startTime} onChange={(e) => set(i, { startTime: e.target.value })} /></td>
                            <td><input type="time" value={r.endTime} onChange={(e) => set(i, { endTime: e.target.value })} /></td>
                            <td><input type="checkbox" checked={r.isBreak} onChange={(e) => set(i, { isBreak: e.target.checked })} aria-label="Break" /></td>
                            <td><button type="button" className="link" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <Feedback error={s.error} ok={s.ok} />
                <div className="toolbar">
                  <button type="button" className="btn ghost" onClick={add}>Add a period</button>
                  <button type="button" className="btn" disabled={s.busy || rows.length === 0} onClick={save}>{s.busy ? 'Saving…' : 'Save structure'}</button>
                </div>
                <p className="muted">Changing a period’s time moves every timetable entry placed in it. Removing a period removes those entries; lectures already held stay.</p>
              </Card>
            </>
          )}
        </Status>
      )}
    </>
  );
}
