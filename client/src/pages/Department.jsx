import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useFetch } from '../useFetch.js';
import { Card, Status, pct } from '../components/ui.jsx';

// Head of department: every active student of the department with this session's attendance.
export function DepartmentStudents() {
  const { data, loading, error } = useFetch('/hod/students');
  const [q, setQ] = useState('');
  const [sem, setSem] = useState('');
  const [sec, setSec] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => `${r.name} ${r.enrollmentNo}`.toLowerCase().includes(q.trim().toLowerCase()) && (!sem || String(r.semester) === sem) && (!sec || r.section === sec) && (!onlyLow || r.low)), [data, q, sem, sec, onlyLow]);
  const uniq = (k) => [...new Set((data?.rows ?? []).map((r) => r[k]))].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
  return (
    <>
      <h1>Department students</h1>
      <Status loading={loading} error={error}>
        {data && (
          <>
            <Card>
              <div className="filters">
                <label>Search<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or enrollment no" /></label>
                <label>Semester<select value={sem} onChange={(e) => setSem(e.target.value)}><option value="">All</option>{uniq('semester').map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
                <label>Section<select value={sec} onChange={(e) => setSec(e.target.value)}><option value="">All</option>{uniq('section').map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
                <label className="check" style={{ alignSelf: 'flex-end', height: 40 }}><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />Only below {data.threshold}%</label>
              </div>
            </Card>
            <Card title={`${rows.length} students`}>
              {rows.length === 0 ? <p className="state">No students match.</p> : (
                <div className="table-wrap">
                  <table className="tbl">
                    <thead><tr><th>Enrollment No</th><th>Name</th><th>Class</th><th>Contact</th><th>Attendance</th><th /></tr></thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id}>
                          <td>{r.enrollmentNo}</td><td>{r.name}</td><td>{r.class}</td><td>{r.contact || '–'}</td>
                          <td><span className={`badge ${r.low ? 's-overdue' : r.rate === null ? '' : 's-paid'}`}>{pct(r.rate)}</span></td>
                          <td><Link to={`/reports/student/${r.id}`}>Report</Link></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </>
        )}
      </Status>
    </>
  );
}

// Head of department: faculty of the department and what each teaches this session.
export function DepartmentFaculty() {
  const { data, loading, error } = useFetch('/hod/faculty');
  return (
    <>
      <h1>Department faculty</h1>
      <Status loading={loading} error={error}>
        {data && (
          <Card note="Assign or change subjects under Faculty assignment">
            {data.rows.length === 0 ? <p className="state">No faculty are linked to this department yet. The admin sets each faculty member’s course and department.</p> : (
              <div className="table-wrap">
                <table className="tbl">
                  <thead><tr><th>Code</th><th>Name</th><th>Contact</th><th>Email</th><th>Subjects this session</th></tr></thead>
                  <tbody>
                    {data.rows.map((f) => (
                      <tr key={f.id}>
                        <td>{f.employeeCode}</td>
                        <td>{f.name}{f.hod && <> <span className="badge s-active">HOD</span></>}{!f.active && <> <span className="badge s-overdue">Inactive</span></>}</td>
                        <td>{f.contact || '–'}</td><td>{f.email}</td>
                        <td>{f.subjects.length ? f.subjects.map((s) => <div key={s}>{s}</div>) : <span className="muted">None yet</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p><Link className="btn" to="/assignments">Faculty assignment</Link></p>
          </Card>
        )}
      </Status>
    </>
  );
}
