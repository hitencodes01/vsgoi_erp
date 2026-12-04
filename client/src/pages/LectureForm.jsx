import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useFetch } from '../useFetch.js';
import { Card, Status } from '../components/ui.jsx';
import { Feedback, numOrNull, useSaver } from '../components/forms.jsx';

const BLANK = { assignmentId: '', date: '', periodId: '', startTime: '', endTime: '', room: '', topic: '', repeatWeeks: '0' };

// An extra or make-up lecture. Regular lectures come from the timetable on their own; this is for the exceptions.
// The time is chosen from the course's periods (the day structure), or typed in for a special slot.
export default function LectureForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const options = useFetch('/lectures/options');
  const existing = useFetch(editing ? `/lectures/${id}` : null);
  const [form, setForm] = useState(BLANK);
  const [marked, setMarked] = useState(false);
  const suspended = Boolean(existing.data?.item?.suspended);
  const s = useSaver();

  const courseId = options.data?.options.find((o) => String(o.id) === String(form.assignmentId))?.courseId;
  const structure = useFetch(courseId ? `/timetable/structure?courseId=${courseId}` : null);
  const periods = (structure.data?.periods ?? []).filter((p) => !p.isBreak);
  const typeTimes = periods.length === 0 || form.periodId === 'custom';

  useEffect(() => {
    const it = existing.data?.item;
    if (!it) return;
    setForm({ ...BLANK, assignmentId: it.assignmentId, date: it.date, startTime: it.startTime, endTime: it.endTime, room: it.room, topic: it.topic });
    setMarked(it.marked);
  }, [existing.data]);

  // When editing, show which period the saved time belongs to (or custom).
  useEffect(() => {
    if (!periods.length || !form.startTime || form.periodId !== '') return;
    const p = periods.find((x) => x.startTime === form.startTime && x.endTime === form.endTime);
    setForm((f) => ({ ...f, periodId: p ? String(p.id) : 'custom' }));
  }, [structure.data, form.startTime]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const pickSubject = (e) => setForm({ ...form, assignmentId: e.target.value, periodId: '', startTime: '', endTime: '' });
  const pickPeriod = (e) => {
    const v = e.target.value;
    const p = periods.find((x) => String(x.id) === v);
    setForm({ ...form, periodId: v, ...(p ? { startTime: p.startTime, endTime: p.endTime } : {}) });
  };
  const body = () => ({
    assignmentId: numOrNull(form.assignmentId) ?? undefined, date: form.date, startTime: form.startTime, endTime: form.endTime,
    room: form.room, topic: form.topic, ...(editing ? {} : { repeatWeeks: Number(form.repeatWeeks) || 0 }),
  });

  const submit = (e) => {
    e.preventDefault();
    s.run(async () => {
      if (!form.startTime || !form.endTime) throw new Error('Choose a period, or enter the start and end time.');
      if (editing) {
        await api(`/lectures/${id}`, { method: 'PUT', body: body() });
        s.setOk('Changes saved.');
      } else {
        await api('/lectures', { method: 'POST', body: body() });
        navigate('/lectures');
      }
    });
  };
  const remove = () => {
    if (!window.confirm('Delete this lecture?')) return;
    s.run(async () => {
      await api(`/lectures/${id}`, { method: 'DELETE' });
      navigate('/lectures');
    });
  };

  return (
    <>
      <p><Link to="/lectures">← Back to lectures</Link></p>
      <h1>{editing ? 'Edit lecture' : 'Add extra lecture'}</h1>
      <Status loading={options.loading || existing.loading} error={options.error || existing.error}>
        {options.data && (
          <Card note={editing ? undefined : 'Regular lectures are created automatically from the timetable. Use this for an extra or make-up class.'}>
            {options.data.options.length === 0 && <p className="alert">No subjects are assigned yet. Faculty must be assigned to subjects first (Faculty assignment).</p>}
            <form onSubmit={submit} noValidate>
              {suspended && <p className="alert">This lecture is suspended. Resume it from the lectures list when it is back on.</p>}
              {marked && <p className="alert">Attendance is already marked, so the subject and date are locked. You can still change the time, room or topic.</p>}
              <div className="form-grid">
                <div className="field wide"><label htmlFor="assign">Subject and class</label>
                  <select id="assign" value={form.assignmentId} onChange={pickSubject} disabled={marked}>
                    <option value="">Choose…</option>
                    {options.data.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </div>
                <div className="field"><label htmlFor="date">Date</label><input id="date" type="date" value={form.date} onChange={set('date')} disabled={marked} /></div>
                {periods.length > 0 && (
                  <div className="field"><label htmlFor="period">Period</label>
                    <select id="period" value={form.periodId} onChange={pickPeriod}>
                      <option value="">Choose…</option>
                      {periods.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.startTime}–{p.endTime})</option>)}
                      <option value="custom">Other time…</option>
                    </select>
                  </div>
                )}
                {typeTimes && (
                  <>
                    <div className="field"><label htmlFor="start">Starts</label><input id="start" type="time" value={form.startTime} onChange={set('startTime')} /></div>
                    <div className="field"><label htmlFor="end">Ends</label><input id="end" type="time" value={form.endTime} onChange={set('endTime')} /></div>
                  </>
                )}
                <div className="field"><label htmlFor="room">Room</label><input id="room" value={form.room} onChange={set('room')} /></div>
                <div className="field"><label htmlFor="topic">Topic (optional)</label><input id="topic" value={form.topic} onChange={set('topic')} /></div>
                {!editing && (
                  <div className="field"><label htmlFor="rep">Repeat weekly for</label>
                    <select id="rep" value={form.repeatWeeks} onChange={set('repeatWeeks')}>
                      <option value="0">Just this once</option>
                      {[4, 8, 12, 16, 20].map((n) => <option key={n} value={n}>{n} more weeks</option>)}
                    </select>
                    <div className="hint">Same weekday and time each week. Nothing is saved if any week clashes with a holiday, an exam or another lecture.</div>
                  </div>
                )}
              </div>
              <Feedback error={s.error} ok={s.ok} />
              <div className="toolbar">
                <button className="btn" disabled={s.busy}>{s.busy ? 'Saving…' : editing ? 'Save changes' : 'Add lecture'}</button>
                <Link className="btn ghost" to="/lectures">Cancel</Link>
                {editing && <button type="button" className="btn danger" onClick={remove} disabled={s.busy}>Delete</button>}
              </div>
            </form>
          </Card>
        )}
      </Status>
    </>
  );
}
