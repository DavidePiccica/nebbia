import { useState } from 'react'
import type { SceneDef } from '../data/scenes'
import type { AmbienceDef } from '../audio/ambience'
import Modal from './Modal'

interface Props {
  initial: SceneDef
  ambienceDefs: AmbienceDef[]
  onSave: (scene: SceneDef) => void
  onClose: () => void
}

export default function SceneEditor({ initial, ambienceDefs, onSave, onClose }: Props) {
  const [name, setName] = useState(initial.name)
  const [description, setDescription] = useState(initial.description)
  const [layers, setLayers] = useState<Record<string, number>>({ ...initial.layers })

  const setLayer = (id: string, v: number) => setLayers((prev) => ({ ...prev, [id]: v }))
  const toggleLayer = (id: string) => {
    setLayers((prev) => ({ ...prev, [id]: prev[id] > 0 ? 0 : 0.5 }))
  }

  const save = () => {
    if (!name.trim()) return
    onSave({ id: initial.id, name: name.trim(), description: description.trim(), layers })
  }

  return (
    <Modal title="Edit Scene" onClose={onClose}>
      <div className="editor-field">
        <label>Name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Scene name" />
      </div>
      <div className="editor-field">
        <label>Description</label>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="What does it sound like?"
        />
      </div>

      <div className="editor-field">
        <label>Ambience layers</label>
        <ul className="ambience-list editor-list">
          {ambienceDefs.map((def) => {
            const vol = layers[def.id] ?? 0
            const on = vol > 0
            return (
              <li key={def.id} className={`ambience-row${on ? ' is-active' : ''}`}>
                <span className="dot" style={{ background: def.color }} />
                <span className="ambience-name">{def.name}</span>
                <input
                  className="vol-slider"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={on ? vol : 0}
                  onChange={(e) => setLayer(def.id, Number(e.target.value))}
                />
                <button
                  type="button"
                  className={`toggle${on ? ' is-on' : ''}`}
                  onClick={() => toggleLayer(def.id)}
                >
                  {on ? 'On' : 'Off'}
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      <div className="editor-actions">
        <button type="button" className="btn-primary" onClick={save}>
          Save
        </button>
        <button type="button" className="btn-ghost" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  )
}
