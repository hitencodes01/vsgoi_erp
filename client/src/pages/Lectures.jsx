import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { useFetch } from '../useFetch.js';
import { Card, Status } from '../components/ui.jsx';
import { todayStr } from '../components/forms.jsx';
import LectureList from '../components/LectureList.jsx';
import SuspendPeriod from '../components/SuspendPeriod.jsx';

export default function Lectures() {
  const { user } = useAuth();
  const [f, setF] = useState({ from: '', to: '', assignmentId: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, loading, error, reload } = useFetch(`/lectures?${qs}`);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const manage = user.role === 'ADMIN' || user.role === 'TEACHER';
  const plus = (n) => { const d = new Date(`${todayStr()}T00:00:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
  // Monday to Sunday of this week
  const monday = () => { const d = new Date(`${todayStr()}T00:00:00`); return (d.getDay() + 6) % 7; };
  const presets = [['Today', { from: todayStr(), to: todayStr() }], ['This week', { from: plus(-monday()), to: plus(6 - monday()) }], ['Next 14 days', { from: todayStr(), to: plus(13) }], ['Default', { from: '', to: '' }]];

  return (
    <>
      <h1>{user.role === 'STUDENT' ? 'Upcoming lectures' : user.role === 'TEACHER' ? 'My lectures' : 'Lectures'}</h1>
      {manage && <SuspendPeriod admin={user.role === 'ADMIN'} onDone={reload} />}
      <Card title="Lectures by day" note={f.from || f.to ? undefined : 'Past 7 days and next 14 days'}>
        <div className="filters">
          <label>Subject
            <select value={f.assignmentId} onChange={set('assignmentId')}>
              <option value="">All subjects</option>
              {data?.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          <label>From<input type="date" value={f.from} onChange={set('from')} /></label>
          <label>To<input type="date" value={f.to} onChange={set('to')} /></label>
          {manage && <Link className="btn grow" to="/lectures/new">Add extra lecture</Link>}
        </div>
        <div className="presets">
          {presets.map(([label, v]) => <button key={label} type="button" className="link" onClick={() => setF({ ...f, ...v })}>{label}</button>)}
        </div>
        <Status loading={loading && !data} error={error}>
          {data && <LectureList lectures={data.lectures} today={data.today} canMark={manage} canEdit={manage} canSuspend={manage} onChange={reload} showTeacher={user.role !== 'TEACHER'} />}
        </Status>
      </Card>
    </>
  );
}
