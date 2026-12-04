// Sofortige Rückmeldung beim Seitenwechsel, während der Server die Zahlen lädt.
export default function Loading() {
  return <div className="skeleton" aria-busy="true">
    <div className="sk sk-title" />
    <div className="sk-row">{[0, 1, 2, 3].map(i => <div key={i} className="sk sk-kpi" />)}</div>
    <div className="sk sk-chart" />
    <div className="sk sk-table" />
  </div>;
}
