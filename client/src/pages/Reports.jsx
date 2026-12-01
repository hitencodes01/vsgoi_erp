import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useFetch } from '../useFetch.js';
import { Card, Kpi, Status, pct, toneFor } from '../components/ui.jsx';

// Quotes every value so names and commas never break the file.
function downloadCsv(label, rows) {
  const head = ['Enrollment No', 'Name', 'Attendance %', 'Present', 'Late', 'Absent', 'Excused', 'Marks %'];
  const lines = [head, ...rows.map((r) => [r.enrollmentNo, r.name, r.rate ?? '', r.present, r.late, r.absent, r.excused, r.examPercent ?? ''])];
  const csv = lines.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv' }));
  a.download = `${label.replace(/[^\w]+/g, '-')}-report.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// Every student of a class with attendance and marks, weakest first, so nobody slips through.
export default function Reports() {
  const options = useFetch('/reports/options');
  const [scope, setScope] = useState('');
  const [q, setQ] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [sort, setSort] = useState('low');
  useEffect(() => { if (!scope && options.data?.options.length) setScope(options.data.options[0].key); }, [options.data, scope]);
  const report = useFetch(scope ? `/reports/class?scope=${encodeURIComponent(scope)}` : '');

  const rows = useMemo(() => {
    const list = (report.data?.rows ?? []).filter((r) => `${r.name} ${r.enrollmentNo}`.toLowerCase().includes(q.trim().toLowerCase()) && (!onlyLow || r.low));
    const by = { low: (a, b) => (a.rate ?? 101) - (b.rate ?? 101), name: (a, b) => a.name.localeCompare(b.name), enrollment: (a, b) => a.enrollmentNo.localeCompare(b.enrollmentNo) }[sort];
    return [...list].sort(by);
  }, [report.data, q, onlyLow, sort]);

  const d = report.data;
  return (
    <>
      <h1>Student reports</h1>
      <Card>
        <Status loading={options.loading} error={options.error}>
          {options.data?.options.length === 0 ? <p className="state">There are no classes to report on yet.</p> : (
            <div className="filters">
              <label>Class or subject
                <select value={scope} onChange={(e) => setScope(e.target.value)} style={{ minWidth: 280 }}>
                  {options.data?.options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              </label>
              <label>Search<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or enrollment no" /></label>
              <label>Sort by
                <select value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="low">Lowest attendance first</option><option value="name">Name</option><option value="enrollment">Enrollment no</option>
                </select>
              </label>
              <label className="check" style={{ alignSelf: 'flex-end', height: 40 }}><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />Only below minimum</label>
              {d && <button type="button" className="btn ghost grow" onClick={() => downloadCsv(d.label, rows)}>Download CSV</button>}
            </div>
          )}
        </Status>
      </Card>

      <Status loading={report.loading && !d} error={report.error}>
        {d && (
          <>
            <div className="kpis">
              <Kpi label="Students" value={d.summary.students} />
              <Kpi label="Attendance" value={pct(d.summary.rate)} tone={toneFor(d.summary.rate, d.threshold)} />
              <Kpi label={`Below ${d.threshold}%`} value={d.summary.low} tone={d.summary.low ? 'bad' : 'good'} />
              <Kpi label="Average marks" value={pct(d.summary.examPercent)} />
            </div>
            <Card title={d.label} note="Attendance counts only lectures that took place">
              {rows.length === 0 ? <p className="state">No students match.</p> : (
                <div className="table-wrap">
                  <table className="tbl">
                    <thead><tr><th>Enrollment No</th><th>Name</th><th>Attendance</th><th>Present</th><th>Late</th><th>Absent</th><th>Marks</th><th /></tr></thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.studentId}>
                          <td>{r.enrollmentNo}</td><td>{r.name}</td>
                          <td><span className={`badge ${r.low ? 's-overdue' : r.rate === null ? '' : 's-paid'}`}>{pct(r.rate)}</span></td>
                          <td>{r.present}</td><td>{r.late}</td><td>{r.absent}</td><td>{pct(r.examPercent)}</td>
                          <td><Link to={`/reports/student/${r.studentId}`}>Full report</Link></td>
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
