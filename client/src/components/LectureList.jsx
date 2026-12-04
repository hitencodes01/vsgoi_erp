import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { fmtDay } from './ui.jsx';

// What state a lecture is in, in words a teacher or student understands at a glance.
function statusOf(l, today, staff) {
  if (l.suspended) return { cls: 's-suspended', text: 'Suspended' };
  if (staff) {
    if (l.marked) return { cls: 's-paid', text: 'Attendance done' };
    if (l.date <= today) return { cls: 's-overdue', text: 'Attendance pending' };
  }
  return l.date === today ? { cls: 's-due', text: 'Today' } : null;
}

// Lectures grouped by day. canSuspend + onChange: admin and faculty can suspend or resume a lecture; onChange reloads the list.
export default function LectureList({ lectures, today, canMark, canEdit, canSuspend, onChange, showTeacher = true }) {
  const [error, setError] = useState('');
  if (!lectures.length) return <p className="state">No lectures in this period.</p>;

  async function toggle(l) {
    setError('');
    let reason;
    if (!l.suspended) {
      reason = window.prompt('Why is this lecture suspended? (optional, students will see it)');
      if (reason === null) return;
    } else if (!window.confirm('Resume this lecture?')) return;
    try {
      await api(`/lectures/${l.id}/suspend`, { method: 'PATCH', body: { suspended: !l.suspended, reason: reason ?? undefined } });
      onChange?.();
    } catch (e) {
      setError(e.message);
    }
  }

  const sorted = [...lectures].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  const groups = [];
  for (const l of sorted) {
    if (groups.length && groups[groups.length - 1].date === l.date) groups[groups.length - 1].items.push(l);
    else groups.push({ date: l.date, items: [l] });
  }
  const hasActions = canMark || canEdit || canSuspend;
  const cols = 4 + (showTeacher ? 1 : 0) + (hasActions ? 1 : 0);

  return (
    <>
      {error && <div className="msg" role="alert">{error}</div>}
      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr><th>Time</th><th>Subject</th>{showTeacher && <th>Faculty</th>}<th>Room</th><th>Status</th>{hasActions && <th />}</tr>
          </thead>
          <tbody>
            {groups.map((g) => [
              <tr key={`d${g.date}`} className="dayrow"><td colSpan={cols}>{fmtDay(g.date)}{g.date === today && <span className="pill">Today</span>}</td></tr>,
              ...g.items.map((l) => {
                const st = statusOf(l, today, canMark);
                const showSuspend = canSuspend && !(l.marked && !l.suspended); // attendance already taken: it cannot be suspended
                return (
                  <tr key={l.id} className={l.suspended ? 'suspended' : ''}>
                    <td className="nowrap">{l.startTime}–{l.endTime}</td>
                    <td>
                      {l.subject}
                      <div className="muted">{l.classLabel}</div>
                      {l.suspended && l.suspendReason && <div className="muted">{l.suspendReason}</div>}
                    </td>
                    {showTeacher && <td>{l.teacher}</td>}
                    <td>{l.room || '–'}</td>
                    <td>{st ? <span className={`badge ${st.cls}`}>{st.text}</span> : <span className="muted">Upcoming</span>}</td>
                    {hasActions && (
                      <td><div className="row-actions">
                        {canMark && !l.suspended && l.date <= today && <Link className={`btn ${l.marked ? 'ghost' : ''}`} to={`/attendance/mark/${l.id}`}>{l.marked ? 'Edit attendance' : 'Mark attendance'}</Link>}
                        {canEdit && <Link to={`/lectures/${l.id}/edit`}>Edit</Link>}
                        {showSuspend && <button type="button" className="link" onClick={() => toggle(l)}>{l.suspended ? 'Resume' : 'Suspend'}</button>}
                      </div></td>
                    )}
                  </tr>
                );
              }),
            ])}
          </tbody>
        </table>
      </div>
    </>
  );
}
