import { Link, useParams } from 'react-router-dom';
import { useFetch } from '../useFetch.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Card, Kpi, Status, StatusBadge, fmtDate, pct, toneFor } from '../components/ui.jsx';
import { RateBars, TrendChart } from '../components/charts.jsx';

const monthLabel = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', year: '2-digit', timeZone: 'UTC' });

// One student: attendance by subject, the trend, recent absences and every exam. Same page for the student (/my-report) and staff.
export default function StudentReport() {
  const { user } = useAuth();
  const id = useParams().id ?? 'me';
  const { data: d, loading, error } = useFetch(`/reports/student/${id}`);
  const marksTotal = d?.exams.reduce((a, e) => ({ got: a.got + e.score, max: a.max + e.max }), { got: 0, max: 0 });

  return (
    <>
      {user.role !== 'STUDENT' && <p><Link to="/reports">← Back to reports</Link></p>}
      <h1>{user.role === 'STUDENT' ? 'My report' : 'Student report'}</h1>
      <Status loading={loading} error={error}>
        {d && (
          <>
            <p className="sub"><strong>{d.student.name}</strong> · {d.student.enrollmentNo} · {d.student.classLabel}{d.student.phone ? ` · ${d.student.phone}` : ''}</p>
            {d.note && <p className="muted">{d.note}</p>}
            <div className="kpis">
              <Kpi label="Attendance" value={pct(d.overall.rate)} tone={toneFor(d.overall.rate, d.threshold)} hint={`Minimum ${d.threshold}%`} />
              <Kpi label="Present" value={d.overall.present} />
              <Kpi label="Late" value={d.overall.late} />
              <Kpi label="Absent" value={d.overall.absent} />
              <Kpi label="Marks" value={marksTotal.max ? pct(Math.round((marksTotal.got / marksTotal.max) * 1000) / 10) : '–'} hint={marksTotal.max ? `${marksTotal.got} of ${marksTotal.max}` : 'No exams yet'} />
            </div>

            <div className="grid2">
              <Card title="Attendance by subject" note={`Red line = ${d.threshold}%`}><RateBars data={d.subjects} xKey="code" threshold={d.threshold} /></Card>
              <Card title="Attendance by month"><TrendChart data={d.monthly} xKey="month" formatX={monthLabel} /></Card>
            </div>

            <Card title="Subjects">
              {d.subjects.length === 0 ? <p className="state">No subjects are assigned yet.</p> : (
                <div className="table-wrap">
                  <table className="tbl">
                    <thead><tr><th>Subject</th><th>Faculty</th><th>Attended</th><th>Attendance</th></tr></thead>
                    <tbody>
                      {d.subjects.map((s) => (
                        <tr key={s.code}>
                          <td>{s.code} · {s.title}</td><td>{s.faculty}</td><td>{s.attended} of {s.total}</td>
                          <td><span className={`badge ${s.low ? 's-overdue' : s.rate === null ? '' : 's-paid'}`}>{pct(s.rate)}</span>{s.low && <span className="muted"> below minimum</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <div className="grid2">
              <Card title="Recent absences and late arrivals">
                {d.recent.length === 0 ? <p className="state">None. Well done.</p> : (
                  <table className="tbl"><tbody>{d.recent.map((r, i) => <tr key={i}><td>{fmtDate(r.date)}</td><td>{r.subject}</td><td><StatusBadge status={r.status} /></td></tr>)}</tbody></table>
                )}
              </Card>
              <Card title="Exams and marks">
                {d.exams.length === 0 ? <p className="state">No marks entered yet.</p> : (
                  <table className="tbl">
                    <thead><tr><th>Exam</th><th>Subject</th><th>Score</th><th /></tr></thead>
                    <tbody>{d.exams.map((e, i) => <tr key={i}><td>{e.exam}</td><td>{e.subject}</td><td>{e.score} / {e.max} ({pct(e.percent)})</td><td><span className={`badge ${e.pass ? 's-paid' : 's-overdue'}`}>{e.pass ? 'Pass' : 'Fail'}</span></td></tr>)}</tbody>
                  </table>
                )}
              </Card>
            </div>
          </>
        )}
      </Status>
    </>
  );
}
