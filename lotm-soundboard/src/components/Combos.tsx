import type { Combo } from '../data/combos'

interface Props {
  combos: Combo[]
  onTrigger: (combo: Combo) => void
  onNew: () => void
  onEdit: (combo: Combo) => void
  onDelete: (id: string) => void
}

export default function Combos({ combos, onTrigger, onNew, onEdit, onDelete }: Props) {
  return (
    <div className="scenes">
      <div className="scenes-toolbar">
        <p className="hint">
          One-click arrangements that play several sounds in sequence (door, footsteps, crash...).
        </p>
        <button type="button" className="btn-primary" onClick={onNew}>
          + New combo
        </button>
      </div>
      <div className="scene-grid">
        {combos.map((c) => (
          <div className="scene-card" key={c.id}>
            <button type="button" className="scene-main" onClick={() => onTrigger(c)}>
              <span className="scene-name">{c.name}</span>
              <span className="scene-desc">{c.description}</span>
              <span className="scene-apply">Play</span>
            </button>
            <div className="scene-actions">
              <button type="button" onClick={() => onEdit(c)}>
                Edit
              </button>
              <button type="button" className="danger" onClick={() => onDelete(c.id)}>
                Delete
              </button>
            </div>
          </div>
        ))}
        {combos.length === 0 ? <p className="empty">No combos yet. Create one.</p> : null}
      </div>
    </div>
  )
}
