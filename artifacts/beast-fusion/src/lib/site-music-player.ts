export type SiteMusicStatus = { playing: boolean; blocked: boolean; error: string };

/** One player per signed-in shell. Pauses retain the MP3 position and melody beat. */
export class SiteMusicPlayer {
  private context: AudioContext | null = null;
  private output: GainNode | null = null;
  private volume = 1;
  private notes = new Set<OscillatorNode>();
  private timer: number | undefined;
  private beat = 0;
  private active = false;
  private unlocked = false;
  private disposed = false;
  private custom = false;
  private failedCustom = false;
  private generation = 0;
  private error = '';
  private pendingSeek: number | null = null;
  constructor(
    private audio: HTMLAudioElement,
    private report: (status: SiteMusicStatus) => void,
    private builtInFallback = true,
    private modeLabel = 'raid',
  ) {
    audio.loop = true; audio.volume = .2;
    audio.addEventListener('error', this.mediaError);
    audio.addEventListener('loadedmetadata', this.mediaMetadata);
  }
  setVolume(value: number) {
    if (this.disposed || !Number.isFinite(value)) return;
    this.volume = Math.min(1, Math.max(0, value));
    this.audio.volume = .2 * this.volume;
    if (this.output && this.context) {
      const at = this.context.currentTime;
      this.output.gain.cancelScheduledValues(at);
      this.output.gain.setValueAtTime(this.output.gain.value, at);
      this.output.gain.linearRampToValueAtTime(this.volume, at + .03);
    }
  }
  private mediaMetadata = () => {
    if (this.pendingSeek === null) return;
    try { this.audio.currentTime = Math.min(this.pendingSeek, Number.isFinite(this.audio.duration) ? Math.max(0, this.audio.duration - .1) : this.pendingSeek); this.pendingSeek = null; } catch { /* Retry on the next metadata event. */ }
  };
  private emit(playing = false, blocked = false) {
    if (!this.disposed) this.report({ playing, blocked, error: this.error });
  }
  private mediaError = () => {
    if (!this.custom || this.failedCustom || this.disposed) return;
    this.failedCustom = true;
    this.error = this.builtInFallback ? 'The uploaded soundtrack could not play. Using built-in music.' : `The ${this.modeLabel} soundtrack could not play. Try starting the music again.`;
    this.stop(); void this.start();
  };
  setTrack(url: string | null, preservePosition = false) {
    if (this.disposed) return;
    this.pendingSeek = preservePosition ? this.audio.currentTime : null;
    this.stop(); this.generation++;
    this.custom = !!url; this.failedCustom = false; this.error = '';
    if (url) this.audio.src = url;
    else { this.audio.removeAttribute('src'); this.audio.load(); }
    void this.start();
  }
  setActive(active: boolean) {
    if (this.disposed || this.active === active) return;
    this.active = active;
    if (active) void this.start(); else { this.stop(); this.emit(); }
  }
  unlock() {
    if (this.disposed) return;
    this.unlocked = true;
    if (this.custom && this.failedCustom) { this.failedCustom = false; this.error = ''; }
    void this.start();
  }
  private stop() {
    this.generation++; this.audio.pause();
    window.clearInterval(this.timer); this.timer = undefined;
    for (const note of this.notes) { try { note.stop(); } catch { /* Already ended. */ } }
    this.notes.clear();
    void this.context?.suspend().catch(() => {});
  }
  private async start() {
    if (!this.active || this.disposed) return;
    if (!this.unlocked) { this.emit(false, true); return; }
    const generation = this.generation;
    if (this.custom && !this.failedCustom) {
      try {
        await this.audio.play();
        if (!this.active || this.disposed) { this.audio.pause(); return; }
        if (generation === this.generation) this.emit(true);
        return;
      } catch (error) {
        if (!this.active || this.disposed || generation !== this.generation) return;
        if (error instanceof DOMException && error.name === 'NotAllowedError') { this.emit(false, true); return; }
        this.failedCustom = true; this.error = this.builtInFallback ? 'The uploaded soundtrack could not play. Using built-in music.' : `The ${this.modeLabel} soundtrack could not play. Try starting the music again.`;
      }
    }
    if (!this.builtInFallback) { this.emit(); return; }
    try {
      const Constructor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Constructor) throw new Error('unsupported');
      this.context ??= new Constructor();
      await this.context.resume();
      if (!this.active || this.disposed || generation !== this.generation) return;
      if (this.context.state !== 'running') { this.emit(false, true); return; }
      if (!this.output) {
        this.output = this.context.createGain(); this.output.gain.value = this.volume;
        this.output.connect(this.context.destination);
      }
      if (this.timer === undefined) {
        this.tick();
        this.timer = window.setInterval(() => this.tick(), 600);
      }
      this.emit(true);
    } catch { this.error = 'Music is unavailable in this browser.'; this.emit(); }
  }
  private tick() {
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running' || !this.active) return;
    const chords = [[130.81,164.81,196,246.94],[110,130.81,164.81,196],[87.31,110,130.81,164.81],[98,123.47,146.83,196]];
    const chord = chords[Math.floor(this.beat / 8) % chords.length], index = [0,2,1,3,2,1,3,2][this.beat % 8];
    const note = (hz: number, duration: number, volume: number) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain(), at = ctx.currentTime;
      osc.type = 'sine'; osc.frequency.value = hz;
      gain.gain.setValueAtTime(.0001, at); gain.gain.exponentialRampToValueAtTime(volume, at + .03); gain.gain.exponentialRampToValueAtTime(.0001, at + duration);
      osc.connect(gain).connect(this.output!); this.notes.add(osc);
      osc.onended = () => { this.notes.delete(osc); osc.disconnect(); gain.disconnect(); };
      osc.start(at); osc.stop(at + duration);
    };
    note(chord[index] * 2, 1.1, .045);
    if (this.beat % 4 === 0) note(chord[0] / 2, 2.2, .025);
    this.beat++;
  }
  dispose() {
    this.disposed = true; this.active = false; this.stop();
    this.audio.removeEventListener('error', this.mediaError);
    this.audio.removeEventListener('loadedmetadata', this.mediaMetadata);
    this.audio.removeAttribute('src'); this.audio.load();
    this.output?.disconnect(); this.output = null;
    void this.context?.close().catch(() => {});
  }
}
