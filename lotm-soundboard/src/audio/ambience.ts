import { audioEngine } from './engine'

// Livello integrato misurato con ffmpeg (ebur128) il 30/11/2026.
// Obiettivo -20 LUFS; correzione limitata a +/-12 dB per non pompare i suoni
// radi (fire, wind) e mantenere le differenze naturali.
const TRIM_DB: Record<string, number> = {
  'sounds/ambience/birds.ogg': 3.0,
  'sounds/ambience/chant.wav': 6.0,
  'sounds/ambience/chant2.wav': 3.0,
  'sounds/ambience/chant3.wav': -2.0,
  'sounds/ambience/clock.wav': 8.5,
  'sounds/ambience/crickets.mp3': 7.5,
  'sounds/ambience/crowd.ogg': -6.0,
  'sounds/ambience/dark1.wav': -4.5,
  'sounds/ambience/dark2.wav': 1.5,
  'sounds/ambience/dark3.wav': -8.0,
  'sounds/ambience/dark4.wav': -6.5,
  'sounds/ambience/dark5.wav': -8.0,
  'sounds/ambience/dungeon.ogg': 7.5,
  'sounds/ambience/fire.wav': 12.0,
  'sounds/ambience/gallop.ogg': 5.5,
  'sounds/ambience/gallop2.ogg': 6.5,
  'sounds/ambience/rain.mp3': -2.5,
  'sounds/ambience/rain2.mp3': -7.0,
  'sounds/ambience/rain3.mp3': 2.0,
  'sounds/ambience/rain4.mp3': 10.5,
  'sounds/ambience/rumble.ogg': 0,
  'sounds/ambience/rumble2.ogg': 3.5,
  'sounds/ambience/storm.wav': 9.5,
  'sounds/ambience/water2.mp3': -2.0,
  'sounds/ambience/water3.mp3': -1.0,
  'sounds/ambience/water_flow.ogg': 11.5,
  'sounds/ambience/wind.ogg': 12.0,
  'sounds/ambience/wind2.ogg': 12.0,
  'sounds/ambience/wind3.ogg': 12.0,
}

const trimGain = (path: string) => 10 ** ((TRIM_DB[path] ?? 0) / 20)

export interface AmbienceInstance {
  setVolume(v: number): void
  stop(): void
}

export interface AmbienceDef {
  id: string
  name: string
  description: string
  color: string
  category: string
  create: (ctx: AudioContext, dest: AudioNode) => AmbienceInstance
}

export const AMBIENCE_CATEGORIES = ['Nature', 'City', 'Dread', 'Indoor']

const asset = (p: string) => import.meta.env.BASE_URL + p

function heartbeat(ctx: AudioContext, dest: AudioNode): AmbienceInstance {
  const gain = ctx.createGain()
  gain.gain.value = 0.5
  gain.connect(dest)

  const thump = (when: number, vol: number) => {
    const o = ctx.createOscillator()
    o.type = 'sine'
    o.frequency.value = 52
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, when)
    g.gain.exponentialRampToValueAtTime(vol, when + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.2)
    o.connect(g)
    g.connect(gain)
    o.start(when)
    o.stop(when + 0.22)
  }

  const beat = () => {
    const t = ctx.currentTime
    thump(t, 0.75)
    thump(t + 0.28, 0.42)
  }

  const id = window.setInterval(beat, 1000)
  beat()

  return {
    setVolume: (v) => gain.gain.setTargetAtTime(v, ctx.currentTime, 0.05),
    stop: () => {
      window.clearInterval(id)
      gain.disconnect()
    },
  }
}

function makeFileLoop(
  ctx: AudioContext,
  dest: AudioNode,
  url: string,
  trim = 1,
): AmbienceInstance {
  const gain = ctx.createGain()
  gain.gain.value = 0
  gain.connect(dest)

  const trimNode = ctx.createGain()
  trimNode.gain.value = trim
  trimNode.connect(gain)

  let source: AudioBufferSourceNode | null = null
  let stopped = false

  void audioEngine.load(url).then((buffer) => {
    if (stopped) return
    source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true
    source.connect(trimNode)
    source.start()
  })

  return {
    setVolume: (v) => gain.gain.setTargetAtTime(v, ctx.currentTime, 0.08),
    stop: () => {
      stopped = true
      if (source) {
        try {
          source.stop()
        } catch {
          /* already stopped */
        }
        source.disconnect()
      }
      trimNode.disconnect()
      gain.disconnect()
    },
  }
}

function makeVariationLoop(
  ctx: AudioContext,
  dest: AudioNode,
  urls: string[],
  trims: number[],
): AmbienceInstance {
  const bus = ctx.createGain()
  bus.gain.value = 0
  bus.connect(dest)

  let stopped = false
  let current: { src: AudioBufferSourceNode; g: GainNode } | null = null
  let timer = 0

  const switchTo = () => {
    if (stopped) return
    const idx = Math.floor(Math.random() * urls.length)
    const url = urls[idx]
    const trim = trims[idx] ?? 1
    void audioEngine.load(url).then((buffer) => {
      if (stopped) return
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.loop = true
      const g = ctx.createGain()
      g.gain.value = 0
      src.connect(g)
      g.connect(bus)
      src.start()
      g.gain.setTargetAtTime(trim, ctx.currentTime, 0.6)

      const prev = current
      current = { src, g }

      if (prev) {
        prev.g.gain.setTargetAtTime(0, ctx.currentTime, 0.6)
        window.setTimeout(() => {
          try {
            prev.src.stop()
          } catch {
            /* already stopped */
          }
          prev.src.disconnect()
          prev.g.disconnect()
        }, 2200)
      }

      const overlap = Math.min(2.5, buffer.duration * 0.35)
      const nextIn = Math.max(2.5, buffer.duration - overlap) * 1000
      timer = window.setTimeout(switchTo, nextIn)
    })
  }

  void switchTo()

  return {
    setVolume: (v) => bus.gain.setTargetAtTime(v, ctx.currentTime, 0.08),
    stop: () => {
      stopped = true
      window.clearTimeout(timer)
      if (current) {
        try {
          current.src.stop()
        } catch {
          /* already stopped */
        }
        current.src.disconnect()
        current.g.disconnect()
      }
      bus.disconnect()
    },
  }
}

const loopDef = (
  id: string,
  name: string,
  description: string,
  color: string,
  category: string,
  paths: string[],
): AmbienceDef => {
  const urls = paths.map((p) => asset(p))
  const trims = paths.map(trimGain)
  return {
    id,
    name,
    description,
    color,
    category,
    create: (ctx, dest) =>
      urls.length > 1
        ? makeVariationLoop(ctx, dest, urls, trims)
        : makeFileLoop(ctx, dest, urls[0], trims[0]),
  }
}

export const AMBIENCE_DEFS: AmbienceDef[] = [
  loopDef('rain', 'Rain', 'Looping rainfall', '#5b8bd4', 'Nature', [
    'sounds/ambience/rain.mp3',
    'sounds/ambience/rain2.mp3',
    'sounds/ambience/rain3.mp3',
    'sounds/ambience/rain4.mp3',
  ]),
  loopDef('wind', 'Wind', 'Gusting breeze', '#9db4c0', 'Nature', [
    'sounds/ambience/wind.ogg',
    'sounds/ambience/wind2.ogg',
    'sounds/ambience/wind3.ogg',
  ]),
  loopDef('water', 'Water Flow', 'Running water', '#3f8f9b', 'Nature', [
    'sounds/ambience/water_flow.ogg',
    'sounds/ambience/water2.mp3',
    'sounds/ambience/water3.mp3',
  ]),
  loopDef('fire', 'Fire', 'Crackling hearth', '#e08a3c', 'Indoor', ['sounds/ambience/fire.wav']),
  loopDef('dungeon', 'Dungeon', 'Eerie underground', '#7a7f8c', 'Dread', [
    'sounds/ambience/dungeon.ogg',
  ]),
  loopDef('storm', 'Storm', 'Rain and thunder', '#6f7bb0', 'Nature', ['sounds/ambience/storm.wav']),
  loopDef('drone', 'Dark Presence', 'The fog, the hidden, cosmic dread', '#5a4a72', 'Dread', [
    'sounds/ambience/dark1.wav',
    'sounds/ambience/dark5.wav',
  ]),
  loopDef('cemetery', 'Cemetery', 'Eerie graveyard stillness', '#5d6b5d', 'Dread', [
    'sounds/ambience/dark2.wav',
    'sounds/ambience/dark3.wav',
    'sounds/ambience/dark4.wav',
  ]),
  loopDef('chant', 'Ritual Chant', 'Eerie choir', '#b07fb0', 'Dread', [
    'sounds/ambience/chant.wav',
    'sounds/ambience/chant2.wav',
    'sounds/ambience/chant3.wav',
  ]),
  loopDef('clock', 'Clock Ticking', 'Pendulum seconds', '#c0a060', 'Indoor', [
    'sounds/ambience/clock.wav',
  ]),
  loopDef('gallop', 'Horse Gallop', 'Hooves on cobblestone', '#8a6d3c', 'City', [
    'sounds/ambience/gallop.ogg',
    'sounds/ambience/gallop2.ogg',
  ]),
  loopDef('rumble', 'Industrial Rumble', 'Factory & steam hum', '#5f6b75', 'City', [
    'sounds/ambience/rumble.ogg',
    'sounds/ambience/rumble2.ogg',
  ]),
  loopDef('crowd', 'Street Crowd', 'Market & busy street', '#a8845a', 'City', [
    'sounds/ambience/crowd.ogg',
  ]),
  loopDef('night', 'Night Crickets', 'Countryside after dark', '#3a4a6b', 'Nature', [
    'sounds/ambience/crickets.mp3',
  ]),
  loopDef('birds', 'Birdsong', 'Dawn in a park garden', '#7a9a5a', 'Nature', [
    'sounds/ambience/birds.ogg',
  ]),
  {
    id: 'heartbeat',
    name: 'Heartbeat',
    description: 'Dread, lub-dub',
    color: '#c06060',
    category: 'Dread',
    create: heartbeat,
  },
]

export class AmbienceManager {
  private instances = new Map<string, AmbienceInstance>()
  private getCtx: () => AudioContext
  private getDest: () => AudioNode

  constructor(getCtx: () => AudioContext, getDest: () => AudioNode) {
    this.getCtx = getCtx
    this.getDest = getDest
  }

  start(def: AmbienceDef, volume: number): void {
    if (this.instances.has(def.id)) return
    const inst = def.create(this.getCtx(), this.getDest())
    inst.setVolume(volume)
    this.instances.set(def.id, inst)
  }

  stop(id: string): void {
    this.instances.get(id)?.stop()
    this.instances.delete(id)
  }

  setVolume(id: string, v: number): void {
    this.instances.get(id)?.setVolume(v)
  }

  isActive(id: string): boolean {
    return this.instances.has(id)
  }

  stopAll(): void {
    for (const id of Array.from(this.instances.keys())) this.stop(id)
  }
}
