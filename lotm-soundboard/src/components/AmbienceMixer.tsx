import { useState } from 'react'
import { AMBIENCE_CATEGORIES, type AmbienceDef } from '../audio/ambience'

interface Props {
  defs: AmbienceDef[]
  activeIds: string[]
  volumes: Record<string, number>
  onToggle: (def: AmbienceDef) => void
  onVolume: (id: string, v: number) => void
}

export default function AmbienceMixer({ defs, activeIds, volumes, onToggle, onVolume }: Props) {
  const [filter, setFilter] = useState('All')

  const visible = filter === 'All' ? defs : defs.filter((d) => d.category === filter)

  return (
    <div className="ambience-mixer">
      <p className="hint">Toggle a layer to start its loop, then set its level. Layers mix together.</p>
      <div className="category-tabs ambience-filter">
        {['All', ...AMBIENCE_CATEGORIES].map((c) => (
          <button
            key={c}
            type="button"
            className={`tab${filter === c ? ' is-active' : ''}`}
            onClick={() => setFilter(c)}
          >
            {c}
          </button>
        ))}
      </div>
      <ul className="ambience-list">
        {visible.map((def) => {
          const active = activeIds.includes(def.id)
          const vol = volumes[def.id] ?? 0.5
          return (
            <li key={def.id} className={`ambience-row${active ? ' is-active' : ''}`}>
              <span className="dot" style={{ background: def.color }} />
              <div className="ambience-meta">
                <span className="ambience-name">{def.name}</span>
                <span className="ambience-desc">{def.description}</span>
              </div>
              <input
                className="vol-slider"
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={vol}
                aria-label={`${def.name} volume`}
                onChange={(e) => onVolume(def.id, Number(e.target.value))}
              />
              <button
                type="button"
                className={`toggle${active ? ' is-on' : ''}`}
                onClick={() => onToggle(def)}
              >
                {active ? 'On' : 'Off'}
              </button>
            </li>
          )
        })}
        {visible.length === 0 ? <li className="empty">No layers in this category.</li> : null}
      </ul>
    </div>
  )
}
