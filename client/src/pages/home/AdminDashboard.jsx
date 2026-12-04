import { Link } from 'react-router-dom';
import { useFetch } from '../../useFetch.js';
import { Card, Kpi, Notices, Status, fmtMoney, pct, toneFor } from '../../components/ui.jsx';
import { RankList, RateBars, TrendChart } from '../../components/charts.jsx';

export default function AdminDashboard() {
  const { data: d, loading, error } = useFetch('/dashboard/admin');
  return (
    <Status loading={loading} error={error}>
      {d && (
        <>
          <h1>Admin Dashboard</h1>
          <p className="sub">{d.session ? `Session ${d.session}` : 'No academic session yet. Create one under Session & Settings.'}</p>
          <div className="kpis">
            <Kpi label="Active Students" value={d.kpis.students} />
            <Kpi label="Faculty" value={d.kpis.faculty} />
            <Kpi label="Lectures Today" value={d.kpis.lecturesToday} />
            <Kpi label="Overall Attendance" value={pct(d.kpis.overallRate)} tone={toneFor(d.kpis.overallRate, d.threshold)} />
            <Kpi label={`Students Below ${d.threshold}%`} value={d.kpis.lowStudents} tone={d.kpis.lowStudents ? 'Bad' : 'Good'} />
            <Kpi label="Fees Pending" value={fmtMoney(d.kpis.feesDue)} tone={d.kpis.feesDue ? 'Warn' : 'Good'} />
          </div>
          <div className="grid2">
            <Card title="Attendance, last 14 days"><TrendChart data={d.trend} xKey="date" /></Card>
            <Card title="Attendance by Course" note={`Red Line = ${d.threshold}%`}><RateBars data={d.courses} xKey="code" threshold={d.threshold} /></Card>
          </div>
          <div className="grid2">
            <Card title="Top Faculty" note="Average attendance in their classes"><RankList items={d.topFaculty} /></Card>
            <Card title="Notices"><Notices notices={d.notices} /><p><Link to="/notices/new">Post a Notice</Link></p></Card>
          </div>
          <Card title="Quick Links">
            <div className="shortcuts">
              <Link to="/import">Import Students</Link><Link to="/students/new">Add Student</Link><Link to="/faculty/new">Add Faculty</Link>
              <Link to="/assignments">Faculty Assignment</Link><Link to="/lectures/new">Schedule Lecture</Link><Link to="/fees/new">New Fee</Link>
              <Link to="/promote">Promote Students</Link><Link to="/session">Session & Settings</Link>
            </div>
          </Card>
        </>
      )}
    </Status>
  );
}
