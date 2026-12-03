import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import logo from "../assets/vsgoi.jpeg"

// Plain strings are group headings; arrays are [path, label].
const NAV = {
  ADMIN: [
    ['/', 'Dashboard'],
    'People', ['/students', 'Students'], ['/faculty', 'Faculty'], ['/admins', 'Admins'],
    'Academics', ['/courses', 'Courses'], ['/departments', 'Departments'], ['/subjects', 'Subjects'], ['/assignments', 'Faculty assignment'], ['/timetable/structure', 'Day structure'], ['/timetable', 'Timetable'], ['/holidays', 'Holidays'], ['/lectures', 'Lectures'],
    'Records', ['/records', 'Attendance'], ['/reports', 'Student reports'], ['/exams', 'Exams'], ['/fees', 'Fees'], ['/notices', 'Notices'],
    'Tools', ['/import', 'Import students'], ['/promote', 'Promote students'], ['/session', 'Session & settings'],
    ['/settings', 'My settings'],
  ],
  // A head of department is faculty with a department desk on top.
  HOD: [
    ['/', 'Dashboard'],
    'Department', ['/department/students', 'Students'], ['/department/faculty', 'Faculty'], ['/assignments', 'Faculty assignment'], ['/timetable', 'Department timetable'], ['/reports', 'Student reports'],
    'My teaching', ['/my-timetable', 'My timetable'], ['/lectures', 'My lectures'], ['/records', 'Attendance'], ['/exams', 'Exams & marks'], ['/notices', 'Notices'], ['/settings', 'Settings'],
  ],
  TEACHER: [['/', 'Dashboard'], ['/timetable', 'My timetable'], ['/lectures', 'My lectures'], ['/reports', 'Student reports'], ['/records', 'Attendance'], ['/exams', 'Exams & marks'], ['/notices', 'Notices'], ['/settings', 'Settings']],
  STUDENT: [['/', 'Dashboard'], ['/timetable', 'Timetable'], ['/lectures', 'Upcoming lectures'], ['/my-report', 'My report'], ['/records', 'My attendance'], ['/results', 'Results'], ['/fees', 'Fees'], ['/notices', 'Notices'], ['/settings', 'Settings']],
};

export default function Layout() {
  const { user, logout } = useAuth();
  const base = user.role === 'TEACHER' && user.isHod ? NAV.HOD : NAV[user.role] || NAV.STUDENT;
  // Coordinators are still faculty; they just get one extra page.
  const items = user.isCoordinator ? [base[0], ['/my-class', 'My class'], ...base.slice(1)] : base;
  return (
    <div className="app">
      <aside className="side">
        <div className="logo"> <img src={logo} height={50} width={100} alt="" /></div>
        <nav aria-label="Main">
          {items.map((item) =>
            typeof item === 'string' ? (
              <div key={item} className="nav-head">{item}</div>
            ) : (
              <NavLink key={item[0]} to={item[0]} end={item[0] === '/'}>{item[1]}</NavLink>
            )
          )}
        </nav>
        <div className="me">
          <div><strong>{user.name}</strong><small>{user.role.toLowerCase()}</small></div>
          <button className="link" onClick={logout}>Sign out</button>
        </div>
      </aside>
      <main className="view"><Outlet /></main>
    </div>
  );
}
