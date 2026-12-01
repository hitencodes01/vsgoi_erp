export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// A week at a glance: one column per working day with that day's classes in time order.
export default function WeekGrid({ days, slots, showClass = false, showTeacher = false, onEdit, onDelete }) {
  if (!slots.length) return <p className="state">Nothing is scheduled yet.</p>;
  return (
    <div className="week">
      {days.map((d) => {
        const list = slots.filter((s) => s.weekday === d);
        return (
          <section key={d} className="day">
            <h3>{DAY_NAMES[d - 1]}</h3>
            {list.length === 0 && <p className="muted">No lectures</p>}
            {list.map((s) => (
              <div key={s.id} className="slot">
                <strong>{s.startTime}–{s.endTime}</strong>
                <div>{s.code} · {s.subject}</div>
                {showClass && <div className="muted">{s.classLabel}</div>}
                {showTeacher && <div className="muted">{s.teacher}</div>}
                {s.room && <div className="muted">Room {s.room}</div>}
                {(onEdit || onDelete) && (
                  <div className="slot-actions">
                    {onEdit && <button type="button" className="link" onClick={() => onEdit(s)}>Edit</button>}
                    {onDelete && <button type="button" className="link" onClick={() => onDelete(s)}>Delete</button>}
                  </div>
                )}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
