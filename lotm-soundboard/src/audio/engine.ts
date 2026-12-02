export interface PlayOptions {
  volume?: number
  loop?: boolean
  playbackRate?: number
}

export interface ActiveSound {
  source: AudioBufferSourceNode
  gain: GainNode
}

class AudioEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private sfxBus: GainNode | null = null
  private ambienceBus: GainNode | null = null
  private compressor: DynamicsCompressorNode | null = null
  private buffers = new Map<string, AudioBuffer>()
  private masterVolume = 0.85
  private sfxVolume = 1
  private ambienceVolume = 1

  ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext()
      this.master = this.ctx.createGain()
      this.master.gain.value = this.masterVolume

      this.compressor = this.ctx.createDynamicsCompressor()
      this.compressor.threshold.value = -14
      this.compressor.knee.value = 22
      this.compressor.ratio.value = 10
      this.compressor.attack.value = 0.003
      this.compressor.release.value = 0.25

      this.master.connect(this.compressor)
      this.compressor.connect(this.ctx.destination)

      this.sfxBus = this.ctx.createGain()
      this.sfxBus.gain.value = this.sfxVolume
      this.sfxBus.connect(this.master)

      this.ambienceBus = this.ctx.createGain()
      this.ambienceBus.gain.value = this.ambienceVolume
      this.ambienceBus.connect(this.master)
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume()
    }
    return this.ctx
  }

  get context(): AudioContext {
    return this.ensureContext()
  }

  get ambienceDestination(): AudioNode {
    this.ensureContext()
    return this.ambienceBus as GainNode
  }

  setMasterVolume(v: number): void {
    this.masterVolume = v
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02)
    }
  }

  setAmbienceVolume(v: number): void {
    this.ambienceVolume = v
    if (this.ambienceBus && this.ctx) {
      this.ambienceBus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02)
    }
  }

  getMasterVolume(): number {
    return this.masterVolume
  }

  getAmbienceVolume(): number {
    return this.ambienceVolume
  }

  async load(url: string): Promise<AudioBuffer> {
    const cached = this.buffers.get(url)
    if (cached) return cached
    this.ensureContext()
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Failed to load ${url}`)
    const arr = await res.arrayBuffer()
    const buf = await this.ctx!.decodeAudioData(arr)
    this.buffers.set(url, buf)
    return buf
  }

  async play(url: string, opts: PlayOptions = {}): Promise<ActiveSound> {
    this.ensureContext()
    const buffer = await this.load(url)
    const src = this.ctx!.createBufferSource()
    src.buffer = buffer
    src.loop = opts.loop ?? false
    if (opts.playbackRate) src.playbackRate.value = opts.playbackRate

    const gain = this.ctx!.createGain()
    gain.gain.value = opts.volume ?? 1

    src.connect(gain)
    gain.connect(this.sfxBus as GainNode)
    src.start()
    return { source: src, gain }
  }
}

export const audioEngine = new AudioEngine()
