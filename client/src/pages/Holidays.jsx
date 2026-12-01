import { useState } from 'react';
import { api } from '../api.js';
import { useFetch } from '../useFetch.js';
import { Card, Status, fmtDate } from '../components/ui.jsx';
import { Feedback, useSaver } from '../components/forms.jsx';

const BLANK = { title: '', startDate: '', endDate: '' };
const plusDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Holidays and breaks. Lectures inside them are suspended automatically and come back by themselves if a holiday is removed.
export default function Holidays() {
  const { data, loading, error, reload } = useFetch('/holidays');
  const [form, setForm] = useState(BLANK);
  const [editing, setEditing] = useState(null);
  const s = useSaver();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const reset = () => { setForm(BLANK); setEditing(null); };

  const outcome = (r) => (r?.sync ? ` ${r.sync.suspended} lectures suspended, ${r.sync.resumed} resumed.` : '');
  const save = (e) => {
    e.preventDefault();
    s.run(async () => {
      const r = await api(editing ? `/holidays/${editing}` : '/holidays', { method: editing ? 'PUT' : 'POST', body: form });
      s.setOk(`Saved.${outcome(r)}`);
      reset();
      reload();
    });
  };
  const remove = (h) => {
    if (!window.confirm(`Delete “${h.title}”? Lectures suspended for it will resume.`)) return;
    s.run(async () => { const r = await api(`/holidays/${h.id}`, { method: 'DELETE' }); s.setOk(`Deleted.${outcome(r)}`); reset(); reload(); });
  };

  return (
    <>
      <h1>Holidays</h1>
      <Card title={editing ? 'Edit holiday' : 'Add a holiday or break'} note="Both dates are included. For a single day use the same date twice.">
        <form onSubmit={save} noValidate>
          <div className="form-grid">
            <div className="field"><label htmlFor="h-t">Name</label><input id="h-t" value={form.title} onChange={set('title')} placeholder="Diwali break" /></div>
            <div className="field"><label htmlFor="h-s">First day</label><input id="h-s" type="date" value={form.startDate} onChange={set('startDate')} /></div>
            <div className="field"><label htmlFor="h-e">Last day</label><input id="h-e" type="date" value={form.endDate} onChange={set('endDate')} /></div>
          </div>
          <div className="toolbar">
            <button type="button" className="btn ghost" disabled={!form.startDate} onClick={() => setForm({ ...form, endDate: form.startDate })}>One day</button>
            <button type="button" className="btn ghost" disabled={!form.startDate} onClick={() => setForm({ ...form, endDate: plusDays(form.startDate, 13) })}>Two weeks</button>
          </div>
          <Feedback error={s.error} ok={s.ok} />
          <div className="toolbar">
            <button className="btn" disabled={s.busy}>{s.busy ? 'Saving…' : editing ? 'Save changes' : 'Add holiday'}</button>
            {editing && <button type="button" className="btn ghost" onClick={reset}>Cancel</button>}
          </div>
        </form>
      </Card>
      <Card title="All holidays">
        <Status loading={loading && !data} error={error}>
          {data && (data.rows.length === 0 ? <p className="state">No holidays added yet.</p> : (
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>Name</th><th>From</th><th>To</th><th>Days</th><th /></tr></thead>
                <tbody>
                  {data.rows.map((h) => (
                    <tr key={h.id}>
                      <td>{h.title}</td><td>{fmtDate(h.startDate)}</td><td>{fmtDate(h.endDate)}</td><td>{h.days}</td>
                      <td>
                        <button type="button" className="link" onClick={() => { setEditing(h.id); setForm({ title: h.title, startDate: h.startDate, endDate: h.endDate }); }}>Edit</button>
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
