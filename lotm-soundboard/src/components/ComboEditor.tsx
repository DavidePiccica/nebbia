import { useMemo, useState } from 'react'
import type { Combo, ComboStep } from '../data/combos'
import type { SoundItem } from '../types'
import Modal from './Modal'

interface Props {
  initial: Combo
  sounds: SoundItem[]
  onSave: (combo: Combo) => void
  onClose: () => void
}

export default function ComboEditor({ initial, sounds, onSave, onClose }: Props) {
  const [name, setName] = useState(initial.name)
  const [description, setDescription] = useState(initial.description)
  const [steps, setSteps] = useState<ComboStep[]>(initial.steps)

  const grouped = useMemo(() => {
    const map = new Map<string, SoundItem[]>()
    for (const s of sounds) {
      const list = map.get(s.categoryLabel) ?? []
      list.push(s)
      map.set(s.categoryLabel, list)
    }
    return Array.from(map.entries())
  }, [sounds])

  const setStep = (i: number, patch: Partial<ComboStep>) => {
    setSteps((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)))
  }

  const addStep = () => {
    const first = sounds[0]
    setSteps((prev) => [...prev, { file: first?.file ?? '', delay: 500 }])
  }

  const removeStep = (i: number) => setSteps((prev) => prev.filter((_, idx) => idx !== i))

  const save = () => {
    if (!name.trim() || steps.length === 0) return
    onSave({ id: initial.id, name: name.trim(), description: description.trim(), steps })
  }

  return (
    <Modal title="Edit Combo" onClose={onClose}>
      <div className="editor-field">
        <label>Name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Combo name" />
      </div>
      <div className="editor-field">
        <label>Description</label>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="What happens?"
        />
      </div>

      <div className="editor-field">
        <label>Steps (played in order)</label>
        <div className="combo-steps">
          {steps.map((step, i) => (
            <div className="combo-step" key={i}>
              <select
                value={step.file}
                onChange={(e) => setStep(i, { file: e.target.value })}
              >
                {grouped.map(([label, items]) => (
                  <optgroup key={label} label={label}>
                    {items.map((s) => (
                      <option key={s.id} value={s.file}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <input
                type="number"
                min={0}
                step={50}
                value={step.delay}
                onChange={(e) => setStep(i, { delay: Number(e.target.value) || 0 })}
                aria-label="Delay (ms)"
              />
              <span className="unit">ms</span>
              <button type="button" className="remove-step" onClick={() => removeStep(i)}>
                ×
              </button>
            </div>
          ))}
          {steps.length === 0 ? <p className="empty">Add a step to begin.</p> : null}
        </div>
        <button type="button" className="add-step" onClick={addStep}>
          + Add step
        </button>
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
