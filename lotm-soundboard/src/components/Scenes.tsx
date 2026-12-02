import type { SceneDef } from '../data/scenes'

interface Props {
  scenes: SceneDef[]
  onApply: (scene: SceneDef) => void
  onNew: () => void
  onEdit: (scene: SceneDef) => void
  onDelete: (id: string) => void
}

export default function Scenes({ scenes, onApply, onNew, onEdit, onDelete }: Props) {
  return (
    <div className="scenes">
      <div className="scenes-toolbar">
        <p className="hint">Ambience presets. Load one, or build your own from the current mixer.</p>
        <button type="button" className="btn-primary" onClick={onNew}>
          + New scene (from current ambience)
        </button>
      </div>
      <div className="scene-grid">
        {scenes.map((s) => (
          <div className="scene-card" key={s.id}>
            <button type="button" className="scene-main" onClick={() => onApply(s)}>
              <span className="scene-name">{s.name}</span>
              <span className="scene-desc">{s.description}</span>
              <span className="scene-apply">Load</span>
            </button>
            <div className="scene-actions">
              <button type="button" onClick={() => onEdit(s)}>
                Edit
              </button>
              <button type="button" className="danger" onClick={() => onDelete(s.id)}>
                Delete
              </button>
            </div>
          </div>
        ))}
        {scenes.length === 0 ? <p className="empty">No scenes yet. Create one.</p> : null}
      </div>
    </div>
  )
}
