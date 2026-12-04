import { useFetch } from '../../useFetch.js';
import { Card, Kpi, Notices, Status, pct, toneFor } from '../../components/ui.jsx';
import { RankList, RateBars, TrendChart } from '../../components/charts.jsx';
import LectureList from '../../components/LectureList.jsx';

export default function FacultyDashboard({ embedded = false }) {
  const { data: d, loading, error, reload } = useFetch('/dashboard/faculty');
  return (
    <Status loading={loading} error={error}>
      {d && (
        <>
          {!embedded && <h1>Faculty dashboard</h1>}
          {!embedded && <p className="sub">{d.session ? `Session ${d.session}` : 'No academic session is active yet.'}</p>}
          <div className="kpis">
            <Kpi label="Lectures Today" value={d.kpis.lecturesToday} />
            <Kpi label="Attendance to Mark" value={d.kpis.pendingMarking} tone={d.kpis.pendingMarking ? 'Warn' : 'Good'} hint="Today and the past 7 days" />
            <Kpi label="My Subjects" value={d.kpis.subjects} />
            <Kpi label="Class Attendance" value={pct(d.kpis.overallRate)} tone={toneFor(d.kpis.overallRate, d.threshold)} />
            <Kpi label="Faculty Rank" value={d.kpis.rank ? `#${d.kpis.rank}` : '–'} hint={d.kpis.rank ? `of ${d.kpis.facultyCount}` : undefined} />
          </div>
          <Card title="My Lectures" note="Past 7 days and next 7 days">
            <LectureList lectures={d.lectures} today={d.today} canMark canSuspend onChange={reload} showTeacher={false} />
          </Card>
          <div className="grid2">
            <Card title="Class Attendance, last 30 days"><TrendChart data={d.trend} xKey="date" /></Card>
            <Card title="Attendance by Subject" note={`Red line = ${d.threshold}%`}><RateBars data={d.subjects} xKey="code" threshold={d.threshold} /></Card>
          </div>
          <div className="grid2">
            <Card title="Top Faculty" note="Average attendance in their Classes"><RankList items={d.topFaculty} highlightId={d.myTeacherId} /></Card>
            <Card title="Notices"><Notices notices={d.notices} /></Card>
          </div>
        </>
      )}
    </Status>
  );
}
