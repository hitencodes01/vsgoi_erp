import { useState } from 'react';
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
          <li key={h.id}><strong>{h.title}</strong> <span className="muted">{fmtDate(h.startDate)}{h.days > 1 ? ` – ${fmtDate(h.endDate)} (${h.days} days)` : ''}</span></li>
        ))}
      </ul>
      {admin && <Link to="/holidays">Manage holidays</Link>}
    </Card>
  );
}

// Faculty and students: their own week.
function MyTimetable() {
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

const BLANK = { assignmentId: '', weekday: '', startTime: '', endTime: '', room: '' };

// Admin: build the weekly timetable of one section. Lectures are created from it automatically.
function TimetableEditor() {
  const meta = useFetch('/meta');
  const [cls, setCls] = useState({ courseId: '', departmentId: '', semester: '', section: '' });
  const [form, setForm] = useState(BLANK);
  const [editing, setEditing] = useState(null);
  const s = useSaver();
  const ready = meta.data && classReady(meta.data, cls, { common: true }) && cls.section;
  const qs = new URLSearchParams(Object.entries(cls).filter(([, v]) => v)).toString();
  const grid = useFetch(ready ? `/timetable/class?${qs}` : '');

  const reset = () => { setForm(BLANK); setEditing(null); };
  const save = (e) => {
    e.preventDefault();
    s.run(async () => {
      const body = { assignmentId: Number(form.assignmentId) || undefined, weekday: Number(form.weekday) || undefined, startTime: form.startTime, endTime: form.endTime, room: form.room };
      await api(editing ? `/timetable/${editing}` : '/timetable', { method: editing ? 'PUT' : 'POST', body });
      s.setOk(editing ? 'Timetable entry updated. Upcoming lectures were regenerated.' : 'Added. Lectures for the coming weeks were created automatically.');
      reset();
      grid.reload();
    });
  };
  const edit = (slot) => {
    setEditing(slot.id);
    setForm({ assignmentId: String(slot.assignmentId), weekday: String(slot.weekday), startTime: slot.startTime, endTime: slot.endTime, room: slot.room });
  };
  const remove = (slot) => {
    if (!window.confirm(`Delete ${slot.code} on ${DAY_NAMES[slot.weekday - 1]} ${slot.startTime}? Its upcoming lectures are removed; held lectures stay.`)) return;
    s.run(async () => { await api(`/timetable/${slot.id}`, { method: 'DELETE' }); s.setOk('Deleted.'); reset(); grid.reload(); });
  };
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      <h1>Timetable</h1>
      <Card title="Choose a section" note="The timetable repeats every week. For the first year choose “All departments” to build the common timetable shared by every department. Faculty must already be assigned (Faculty assignment).">
        {meta.data && <div className="form-grid"><ClassPicker meta={meta.data} value={cls} onChange={setCls} withSection common /></div>}
      </Card>
      {ready && (
        <Status loading={grid.loading && !grid.data} error={grid.error}>
          {grid.data && (
            <>
              <Card title="Weekly timetable" note={`Working days: ${grid.data.days.map((d) => DAY_NAMES[d - 1].slice(0, 3)).join(', ')}`}>
                <WeekGrid days={grid.data.days} slots={grid.data.slots} showTeacher onEdit={edit} onDelete={remove} />
              </Card>
              <Card title={editing ? 'Edit entry' : 'Add a lecture to the week'}>
                {grid.data.assignments.length === 0 ? (
                  <p className="state">No subjects are assigned to faculty for this section yet. Use Faculty assignment first.</p>
                ) : (
                  <form onSubmit={save} noValidate>
                    <div className="form-grid">
                      <div className="field"><label htmlFor="t-sub">Subject</label>
                        <select id="t-sub" value={form.assignmentId} onChange={set('assignmentId')} disabled={Boolean(editing)}>
                          <option value="">Choose…</option>
                          {grid.data.assignments.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                        </select>
                      </div>
                      <div className="field"><label htmlFor="t-day">Day</label>
                        <select id="t-day" value={form.weekday} onChange={set('weekday')}>
                          <option value="">Choose…</option>
                          {grid.data.days.map((d) => <option key={d} value={d}>{DAY_NAMES[d - 1]}</option>)}
                        </select>
                      </div>
                      <div className="field"><label htmlFor="t-s">Starts</label><input id="t-s" type="time" value={form.startTime} onChange={set('startTime')} /></div>
                      <div className="field"><label htmlFor="t-e">Ends</label><input id="t-e" type="time" value={form.endTime} onChange={set('endTime')} /></div>
                      <div className="field"><label htmlFor="t-r">Room (optional)</label><input id="t-r" value={form.room} onChange={set('room')} /></div>
                    </div>
                    <Feedback error={s.error} ok={s.ok} />
                    <div className="toolbar">
                      <button className="btn" disabled={s.busy}>{s.busy ? 'Saving…' : editing ? 'Save changes' : 'Add to timetable'}</button>
                      {editing && <button type="button" className="btn ghost" onClick={reset}>Cancel</button>}
                    </div>
                  </form>
                )}
              </Card>
            </>
          )}
        </Status>
      )}
      <UpcomingHolidays admin />
    </>
  );
}

export default function Timetable() {
  const { user } = useAuth();
  return user.role === 'ADMIN' ? <TimetableEditor /> : <MyTimetable />;
}
