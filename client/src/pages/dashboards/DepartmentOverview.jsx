import { Link } from 'react-router-dom';
import { useFetch } from '../../useFetch.js';
import { Card, Kpi, Status, pct, toneFor } from '../../components/ui.jsx';
import { RateBars } from '../../components/charts.jsx';

// The head-of-department desk: the whole department at a glance, with the gaps that need action first.
export default function DepartmentOverview() {
  const { data: d, loading, error } = useFetch('/hod/overview');
  return (
    <Status loading={loading} error={error}>
      {d && (
        <>
          <h1>Department dashboard</h1>
          <p className="sub">{d.scope}{d.session ? ` · Session ${d.session}` : ' · No academic session yet'}</p>
          <div className="kpis">
            <Kpi label="Students" value={d.kpis.students} />
            <Kpi label="Faculty" value={d.kpis.faculty} />
            <Kpi label="Attendance" value={pct(d.kpis.rate)} tone={toneFor(d.kpis.rate, d.threshold)} />
            <Kpi label={`Students below ${d.threshold}%`} value={d.kpis.low} tone={d.kpis.low ? 'bad' : 'good'} />
            <Kpi label="Subjects without faculty" value={d.kpis.unassigned} tone={d.kpis.unassigned ? 'warn' : 'good'} />
            <Kpi label="Attendance not marked" value={d.kpis.pendingMarking} tone={d.kpis.pendingMarking ? 'warn' : 'good'} hint="Held lectures, up to today" />
            <Kpi label="Lectures today" value={d.kpis.lecturesToday} hint={d.kpis.suspendedToday ? `${d.kpis.suspendedToday} suspended` : undefined} />
          </div>

          {d.unassigned.length > 0 && (
            <Card title="Subjects that still need a faculty member" note="Students are in these classes but nobody is assigned yet">
              <ul className="plain">
                {d.unassigned.map((u) => <li key={u.key + u.class}><strong>{u.code}</strong> {u.subject} <span className="muted">· {u.class}</span></li>)}
              </ul>
              <Link className="btn" to="/assignments">Assign faculty</Link>
            </Card>
          )}

          <div className="grid2">
            <Card title="Attendance by semester" note={`Red line = ${d.threshold}%`}><RateBars data={d.bySemester} xKey="label" threshold={d.threshold} /></Card>
            <Card title={`Students below ${d.threshold}%`} note="Lowest first">
              {d.lowStudents.length === 0 ? <p className="state">Nobody is below the limit.</p> : (
                <div className="table-wrap">
                  <table className="tbl">
                    <tbody>
                      {d.lowStudents.map((s) => (
                        <tr key={s.id}><td>{s.name}<div className="muted">{s.enrollmentNo} · {s.class}</div></td><td><span className="badge s-overdue">{pct(s.rate)}</span></td><td><Link to={`/reports/student/${s.id}`}>Report</Link></td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p><Link to="/department/students">All department students</Link></p>
            </Card>
          </div>

          <Card title="Faculty" note="Classes taught, lectures held and attendance still to be marked">
            {d.faculty.length === 0 ? <p className="state">No faculty are linked to this department yet. The admin sets each faculty member’s course and department.</p> : (
              <div className="table-wrap">
                <table className="tbl">
                  <thead><tr><th>Faculty</th><th>Classes</th><th>Lectures held</th><th>Not marked</th><th>Class attendance</th></tr></thead>
                  <tbody>
                    {d.faculty.map((f) => (
                      <tr key={f.id}>
                        <td>{f.name} <span className="muted">{f.employeeCode}</span>{f.hod && <> <span className="badge s-active">HOD</span></>}{!f.active && <> <span className="badge s-overdue">Inactive</span></>}</td>
                        <td>{f.classes}</td><td>{f.held}</td>
                        <td>{f.pending ? <span className="badge s-overdue">{f.pending}</span> : '0'}</td>
                        <td>{pct(f.rate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Quick links">
            <div className="shortcuts">
              <Link to="/department/students">Students</Link><Link to="/department/faculty">Faculty</Link><Link to="/assignments">Faculty assignment</Link>
              <Link to="/timetable">Department timetable</Link><Link to="/reports">Student reports</Link>
            </div>
          </Card>
        </>
      )}
    </Status>
  );
}
