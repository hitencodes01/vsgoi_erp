import { useState } from 'react';
import { api } from '../api.js';
import { useFetch } from '../useFetch.js';
import { Card, Status, fmtDate } from '../components/ui.jsx';
import { Feedback, useSaver } from '../components/forms.jsx';

const BLANK = { title: '', startDate: '', endDate: '', courseId: '' };
const plusDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Holidays and breaks, for every course or for one course. Lectures inside them are suspended automatically
// and come back by themselves if a holiday is removed.
export default function Holidays() {
  const { data, loading, error, reload } = useFetch('/holidays');
  const meta = useFetch('/meta');
  const [form, setForm] = useState(BLANK);
  const [editing, setEditing] = useState(null);
  const [show, setShow] = useState('');
  const s = useSaver();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const reset = () => { setForm(BLANK); setEditing(null); };

  const outcome = (r) => (r?.sync ? ` ${r.sync.suspended} lectures suspended, ${r.sync.resumed} resumed.` : '');
  const save = (e) => {
    e.preventDefault();
    s.run(async () => {
      const r = await api(editing ? `/holidays/${editing}` : '/holidays', { method: editing ? 'PUT' : 'POST', body: { ...form, courseId: Number(form.courseId) || null } });
      s.setOk(`Saved.${outcome(r)}`);
      reset();
      reload();
    });
  };
  const remove = (h) => {
    if (!window.confirm(`Delete “${h.title}”? Lectures suspended for it will resume.`)) return;
    s.run(async () => { const r = await api(`/holidays/${h.id}`, { method: 'DELETE' }); s.setOk(`Deleted.${outcome(r)}`); reset(); reload(); });
  };
  const rows = (data?.rows ?? []).filter((h) => !show || (show === 'all' ? h.courseId === '' : String(h.courseId) === show));

  return (
    <>
      <h1>Holidays</h1>
      <Card title={editing ? 'Edit holiday' : 'Add a holiday or break'} note="Choose All courses for a college-wide holiday, or one course for its own break. Both dates are included.">
        <form onSubmit={save} noValidate>
          <div className="form-grid">
            <div className="field"><label htmlFor="h-t">Name</label><input id="h-t" value={form.title} onChange={set('title')} placeholder="Diwali break" /></div>
            <div className="field"><label htmlFor="h-c">Applies to</label>
              <select id="h-c" value={form.courseId} onChange={set('courseId')}>
                <option value="">All courses</option>
                {meta.data?.courses.map((c) => <option key={c.id} value={c.id}>{c.code} only</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="h-s">First day</label><input id="h-s" type="date" value={form.startDate} onChange={set('startDate')} /></div>
            <div className="field"><label htmlFor="h-e">Last day</label><input id="h-e" type="date" value={form.endDate} onChange={set('endDate')} /></div>
          </div>
          <div className="presets">
            <button type="button" className="link" disabled={!form.startDate} onClick={() => setForm({ ...form, endDate: form.startDate })}>One day</button>
            <button type="button" className="link" disabled={!form.startDate} onClick={() => setForm({ ...form, endDate: plusDays(form.startDate, 13) })}>Two weeks</button>
          </div>
          <Feedback error={s.error} ok={s.ok} />
          <div className="toolbar">
            <button className="btn" disabled={s.busy}>{s.busy ? 'Saving…' : editing ? 'Save changes' : 'Add holiday'}</button>
            {editing && <button type="button" className="btn ghost" onClick={reset}>Cancel</button>}
          </div>
        </form>
      </Card>
      <Card title="All holidays">
        <div className="filters">
          <label>Show
            <select value={show} onChange={(e) => setShow(e.target.value)}>
              <option value="">Everything</option>
              <option value="all">College-wide only</option>
              {meta.data?.courses.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
            </select>
          </label>
        </div>
        <Status loading={loading && !data} error={error}>
          {data && (rows.length === 0 ? <p className="state">No holidays to show.</p> : (
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>Name</th><th>Course</th><th>From</th><th>To</th><th>Days</th><th /></tr></thead>
                <tbody>
                  {rows.map((h) => (
                    <tr key={h.id}>
                      <td>{h.title}</td><td>{h.course}</td><td>{fmtDate(h.startDate)}</td><td>{fmtDate(h.endDate)}</td><td>{h.days}</td>
                      <td>
                        <button type="button" className="link" onClick={() => { setEditing(h.id); setForm({ title: h.title, startDate: h.startDate, endDate: h.endDate, courseId: String(h.courseId) }); }}>Edit</button>
                        {' · '}
                        <button type="button" className="link" onClick={() => remove(h)}>Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </Status>
      </Card>
    </>
  );
}
