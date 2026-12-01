import { useState } from 'react';
import { api } from '../api.js';
import { useFetch } from '../useFetch.js';
import { Card } from './ui.jsx';
import { Feedback, todayStr, useSaver } from './forms.jsx';

// Suspend or resume all lectures of one faculty member for a period, for example while on leave.
export default function SuspendPeriod({ admin, onDone }) {
  const meta = useFetch(admin ? '/meta' : '');
  const [f, setF] = useState({ from: todayStr(), to: todayStr(), reason: '', teacherId: '' });
  const s = useSaver();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const go = (suspended) => s.run(async () => {
    const r = await api('/lectures/suspend-range', { method: 'POST', body: { from: f.from, to: f.to, reason: f.reason, suspended, teacherId: Number(f.teacherId) || undefined } });
    s.setOk(`${r.changed} lectures ${suspended ? 'suspended' : 'resumed'}.`);
    onDone?.();
  });
  return (
    <Card title="Suspend a period" note="For leave or any absence. Students see the reason. Lectures already held are not changed.">
      <div className="filters">
        {admin && (
          <label>Faculty
            <select value={f.teacherId} onChange={set('teacherId')}>
              <option value="">Choose…</option>
              {meta.data?.teachers?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
        )}
        <label>From<input type="date" value={f.from} onChange={set('from')} /></label>
        <label>To<input type="date" value={f.to} onChange={set('to')} /></label>
        <label>Reason<input value={f.reason} onChange={set('reason')} placeholder="On leave" /></label>
        <button type="button" className="btn grow" disabled={s.busy} onClick={() => go(true)}>Suspend</button>
        <button type="button" className="btn ghost" style={{ alignSelf: 'flex-end', height: 40 }} disabled={s.busy} onClick={() => go(false)}>Resume</button>
      </div>
      <Feedback error={s.error} ok={s.ok} />
    </Card>
  );
}
