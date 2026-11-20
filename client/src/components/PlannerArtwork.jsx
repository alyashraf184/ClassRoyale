// An abstract weekly planner, printed on three offset sheets. Decorative throughout.
export default function PlannerArtwork() {
  return <div className="planner-art" aria-hidden="true">
    <div className="planner-stack">
      <div className="planner-sheet">
        <div className="planner-binding" />
        <div className="planner-grid">
          <i /><i /><i /><i /><i /><i /><i />
        </div>
      </div>
    </div>
  </div>;
}
