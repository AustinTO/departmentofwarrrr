import { gameSettings } from './GameSettings';

export type SynthSoundId =
    // Combat weapons & events
    | 'vulcan'
    | 'jammer'
    | 'railgun'
    | 'hydra_split'
    | 'seeker_launch'
    | 'ally_spared'
    | 'friendly_fire'
    | 'combo_up'
    | 'out_of_ammo'
    | 'wave_surge'
    | 'wave_complete'
    | 'strike_hit'
    // UI & Campaign
    | 'ui_click'
    | 'ui_hover'
    | 'doctrine_stamp'
    | 'transfer_confirm'
    | 'mansion_fanfare'
    | 'hearing_gavel'
    | 'press_chirp'
    // 3D Pinball
    | 'pinball_flipper'
    | 'pinball_launch'
    | 'pinball_bumper'
    | 'pinball_sling'
    | 'pinball_target'
    | 'pinball_spinner'
    | 'pinball_teleport'
    | 'pinball_ramp'
    | 'pinball_jackpot'
    | 'pinball_drain'
    | 'pinball_nudge'
    | 'pinball_tilt'
    | 'pinball_authorize';

/**
 * Procedural WebAudio synthesizer for tactile SFX across Combat, Campaign UI,
 * and 3D Procurement Pinball. Zero external asset dependencies and safe in
 * headless/test environments.
 */
class SynthSfxEngine {
    private ctx: AudioContext | null = null;
    private noiseBuffer: AudioBuffer | null = null;
    private muted = false;

    public setMuted(muted: boolean) {
        this.muted = muted;
    }

    public isMuted(): boolean {
        return this.muted;
    }

    public unlock() {
        const ctx = this.ensureContext();
        if (ctx && ctx.state === 'suspended') {
            void ctx.resume().catch(() => undefined);
        }
    }

    private ensureContext(): AudioContext | null {
        if (this.muted || typeof window === 'undefined') return null;
        if (!this.ctx) {
            const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!Ctor) return null;
            try {
                this.ctx = new Ctor();
            } catch {
                return null;
            }
        }
        return this.ctx;
    }

    private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
        if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
            return this.noiseBuffer;
        }
        const length = Math.floor(ctx.sampleRate * 0.6);
        const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i++) {
            data[i] = Math.random() * 2 - 1;
        }
        this.noiseBuffer = buffer;
        return buffer;
    }

    private tone(
        ctx: AudioContext,
        opts: {
            type?: OscillatorType;
            freq: number;
            endFreq?: number;
            duration: number;
            gain: number;
            delay?: number;
        }
    ) {
        const t = ctx.currentTime + (opts.delay ?? 0);
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = opts.type ?? 'sine';
        osc.frequency.setValueAtTime(Math.max(20, opts.freq), t);
        if (opts.endFreq !== undefined) {
            osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), t + opts.duration);
        }
        const vol = Math.max(0.0001, opts.gain * gameSettings.sfxVolume);
        g.gain.setValueAtTime(vol, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + opts.duration);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + opts.duration + 0.01);
        osc.onended = () => {
            osc.disconnect();
            g.disconnect();
        };
    }

    private noise(
        ctx: AudioContext,
        opts: {
            duration: number;
            gain: number;
            filterType?: BiquadFilterType;
            filterFreq?: number;
            endFilterFreq?: number;
            delay?: number;
        }
    ) {
        const t = ctx.currentTime + (opts.delay ?? 0);
        const src = ctx.createBufferSource();
        src.buffer = this.getNoiseBuffer(ctx);
        const filter = ctx.createBiquadFilter();
        filter.type = opts.filterType ?? 'bandpass';
        filter.frequency.setValueAtTime(opts.filterFreq ?? 1200, t);
        if (opts.endFilterFreq !== undefined) {
            filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFilterFreq), t + opts.duration);
        }
        const g = ctx.createGain();
        const vol = Math.max(0.0001, opts.gain * gameSettings.sfxVolume);
        g.gain.setValueAtTime(vol, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + opts.duration);
        src.connect(filter);
        filter.connect(g);
        g.connect(ctx.destination);
        src.start(t);
        src.stop(t + opts.duration + 0.01);
        src.onended = () => {
            src.disconnect();
            filter.disconnect();
            g.disconnect();
        };
    }

    public play(id: SynthSoundId, pitchScale = 1) {
        if (this.muted || gameSettings.sfxVolume <= 0.001) return;
        const ctx = this.ensureContext();
        if (!ctx) return;
        if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => undefined);
        }

        const p = Math.max(0.5, Math.min(2.0, pitchScale));

        switch (id) {
            case 'vulcan':
                this.noise(ctx, { duration: 0.045, gain: 0.14, filterType: 'bandpass', filterFreq: 1800 * p, endFilterFreq: 600 });
                this.tone(ctx, { type: 'sawtooth', freq: 240 * p, endFreq: 85, duration: 0.04, gain: 0.09 });
                break;

            case 'jammer':
                this.tone(ctx, { type: 'sine', freq: 920 * p, endFreq: 210, duration: 0.34, gain: 0.16 });
                this.tone(ctx, { type: 'triangle', freq: 1480 * p, endFreq: 380, duration: 0.28, gain: 0.09, delay: 0.04 });
                this.noise(ctx, { duration: 0.22, gain: 0.07, filterType: 'highpass', filterFreq: 2400 });
                break;

            case 'railgun':
                this.noise(ctx, { duration: 0.24, gain: 0.24, filterType: 'bandpass', filterFreq: 3200, endFilterFreq: 220 });
                this.tone(ctx, { type: 'sawtooth', freq: 1600 * p, endFreq: 70, duration: 0.22, gain: 0.2 });
                this.tone(ctx, { type: 'sine', freq: 130, endFreq: 38, duration: 0.32, gain: 0.24 });
                break;

            case 'hydra_split':
                this.noise(ctx, { duration: 0.12, gain: 0.14, filterType: 'bandpass', filterFreq: 1600 });
                [0, 0.045, 0.09].forEach((delay, idx) => {
                    this.tone(ctx, { type: 'triangle', freq: (540 + idx * 140) * p, endFreq: 280, duration: 0.09, gain: 0.11, delay });
                });
                break;

            case 'seeker_launch':
                [0, 0.035, 0.07, 0.105].forEach((delay, idx) => {
                    this.tone(ctx, { type: 'sawtooth', freq: (460 + idx * 95) * p, endFreq: (780 + idx * 110) * p, duration: 0.08, gain: 0.07, delay });
                });
                break;

            case 'ally_spared':
                this.tone(ctx, { type: 'sine', freq: 587.33, duration: 0.14, gain: 0.14 });
                this.tone(ctx, { type: 'sine', freq: 880, duration: 0.24, gain: 0.14, delay: 0.09 });
                break;

            case 'friendly_fire':
                this.tone(ctx, { type: 'sawtooth', freq: 290, endFreq: 220, duration: 0.22, gain: 0.2 });
                this.tone(ctx, { type: 'sawtooth', freq: 215, endFreq: 150, duration: 0.28, gain: 0.2, delay: 0.18 });
                break;

            case 'combo_up':
                this.tone(ctx, { type: 'triangle', freq: 520 * p, endFreq: 780 * p, duration: 0.11, gain: 0.11 });
                break;

            case 'out_of_ammo':
                this.tone(ctx, { type: 'square', freq: 150, endFreq: 100, duration: 0.06, gain: 0.1 });
                this.tone(ctx, { type: 'square', freq: 120, endFreq: 85, duration: 0.06, gain: 0.08, delay: 0.07 });
                break;

            case 'wave_surge':
                [0, 0.22].forEach((delay) => {
                    this.tone(ctx, { type: 'sawtooth', freq: 440, endFreq: 660, duration: 0.18, gain: 0.14, delay });
                });
                break;

            case 'wave_complete':
                [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
                    this.tone(ctx, { type: 'triangle', freq, duration: 0.24, gain: 0.14, delay: i * 0.085 });
                });
                break;

            case 'strike_hit':
                this.noise(ctx, { duration: 0.16, gain: 0.18, filterType: 'lowpass', filterFreq: 950 });
                this.tone(ctx, { type: 'sine', freq: 180, endFreq: 55, duration: 0.18, gain: 0.2 });
                break;

            case 'ui_click':
                this.tone(ctx, { type: 'triangle', freq: 640 * p, endFreq: 420 * p, duration: 0.055, gain: 0.1 });
                break;

            case 'ui_hover':
                this.tone(ctx, { type: 'sine', freq: 840 * p, endFreq: 920 * p, duration: 0.03, gain: 0.04 });
                break;

            case 'doctrine_stamp':
                this.noise(ctx, { duration: 0.09, gain: 0.18, filterType: 'lowpass', filterFreq: 700 });
                this.tone(ctx, { type: 'sine', freq: 165, endFreq: 52, duration: 0.18, gain: 0.22 });
                this.tone(ctx, { type: 'triangle', freq: 520, duration: 0.14, gain: 0.1, delay: 0.06 });
                break;

            case 'transfer_confirm':
                this.tone(ctx, { type: 'sine', freq: 620, duration: 0.08, gain: 0.12 });
                this.tone(ctx, { type: 'sine', freq: 930, duration: 0.14, gain: 0.12, delay: 0.065 });
                break;

            case 'mansion_fanfare':
                [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
                    this.tone(ctx, { type: 'triangle', freq, duration: 0.26, gain: 0.13, delay: i * 0.075 });
                });
                this.tone(ctx, { type: 'sine', freq: 2093, duration: 0.35, gain: 0.08, delay: 0.36 });
                break;

            case 'hearing_gavel':
                this.noise(ctx, { duration: 0.07, gain: 0.2, filterType: 'bandpass', filterFreq: 850 });
                this.tone(ctx, { type: 'sine', freq: 190, endFreq: 75, duration: 0.12, gain: 0.2 });
                this.noise(ctx, { duration: 0.07, gain: 0.18, filterType: 'bandpass', filterFreq: 900, delay: 0.14 });
                this.tone(ctx, { type: 'sine', freq: 185, endFreq: 70, duration: 0.12, gain: 0.18, delay: 0.14 });
                break;

            case 'press_chirp':
                this.tone(ctx, { type: 'square', freq: 1120, endFreq: 980, duration: 0.04, gain: 0.05 });
                break;

            case 'pinball_flipper':
                this.noise(ctx, { duration: 0.035, gain: 0.14, filterType: 'bandpass', filterFreq: 1400 });
                this.tone(ctx, { type: 'triangle', freq: 210 * p, endFreq: 95, duration: 0.045, gain: 0.14 });
                break;

            case 'pinball_launch':
                this.noise(ctx, { duration: 0.12, gain: 0.14, filterType: 'bandpass', filterFreq: 900, endFilterFreq: 2400 });
                this.tone(ctx, { type: 'sawtooth', freq: 160, endFreq: 480 * p, duration: 0.14, gain: 0.14 });
                break;

            case 'pinball_bumper':
                this.tone(ctx, { type: 'sine', freq: 190, endFreq: 75, duration: 0.08, gain: 0.2 });
                this.tone(ctx, { type: 'triangle', freq: 620 * p, endFreq: 980 * p, duration: 0.12, gain: 0.14 });
                break;

            case 'pinball_sling':
                this.noise(ctx, { duration: 0.045, gain: 0.13, filterType: 'highpass', filterFreq: 1500 });
                this.tone(ctx, { type: 'triangle', freq: 340 * p, endFreq: 190, duration: 0.06, gain: 0.12 });
                break;

            case 'pinball_target':
                this.tone(ctx, { type: 'triangle', freq: 740 * p, endFreq: 1110 * p, duration: 0.11, gain: 0.13 });
                break;

            case 'pinball_spinner':
                this.tone(ctx, { type: 'square', freq: 960 * p, endFreq: 1240 * p, duration: 0.035, gain: 0.07 });
                break;

            case 'pinball_teleport':
                this.tone(ctx, { type: 'sine', freq: 340, endFreq: 1320, duration: 0.24, gain: 0.14 });
                this.tone(ctx, { type: 'triangle', freq: 680, endFreq: 1760, duration: 0.22, gain: 0.08, delay: 0.04 });
                break;

            case 'pinball_ramp':
                [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
                    this.tone(ctx, { type: 'triangle', freq: freq * p, duration: 0.16, gain: 0.13, delay: i * 0.055 });
                });
                break;

            case 'pinball_jackpot':
                [587.33, 739.99, 880, 1174.66, 1479.98].forEach((freq, i) => {
                    this.tone(ctx, { type: 'sawtooth', freq, duration: 0.22, gain: 0.11, delay: i * 0.065 });
                });
                break;

            case 'pinball_drain':
                this.tone(ctx, { type: 'sawtooth', freq: 240, endFreq: 85, duration: 0.34, gain: 0.15 });
                break;

            case 'pinball_nudge':
                this.noise(ctx, { duration: 0.08, gain: 0.18, filterType: 'lowpass', filterFreq: 520 });
                this.tone(ctx, { type: 'sine', freq: 110, endFreq: 48, duration: 0.11, gain: 0.2 });
                break;

            case 'pinball_tilt':
                this.tone(ctx, { type: 'sawtooth', freq: 190, endFreq: 110, duration: 0.3, gain: 0.2 });
                this.tone(ctx, { type: 'square', freq: 145, endFreq: 80, duration: 0.35, gain: 0.15, delay: 0.15 });
                break;

            case 'pinball_authorize':
                [440, 554.37, 659.25, 880].forEach((freq, i) => {
                    this.tone(ctx, { type: 'triangle', freq, duration: 0.26, gain: 0.14, delay: i * 0.07 });
                });
                break;
        }
    }
}

export const synthSfx = new SynthSfxEngine();
