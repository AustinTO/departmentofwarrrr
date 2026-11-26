import * as Phaser from 'phaser';
import { gameSettings } from './GameSettings';

export class AudioManager {
    private static instance: AudioManager;
    private scene: Phaser.Scene | null = null;
    private currentMusic: Phaser.Sound.BaseSound | null = null;

    private constructor() { }

    public static getInstance(): AudioManager {
        if (!AudioManager.instance) {
            AudioManager.instance = new AudioManager();
        }
        return AudioManager.instance;
    }

    public setScene(scene: Phaser.Scene) {
        this.scene = scene;
        this.applyVolumes();
    }

    public play(key: string, config?: Phaser.Types.Sound.SoundConfig) {
        if (!this.scene) return;
        const volume = gameSettings.sfxVolume * (config?.volume ?? 1);
        this.scene.sound.play(key, { ...config, volume });
    }

    /** Small original synthesized UI/arcade cues; reuse Phaser's audio context. */
    public weaponCue(behavior: string) {
        const context = (this.scene?.sound as unknown as { context?: AudioContext } | undefined)?.context;
        if (!context || context.state !== 'running' || gameSettings.sfxVolume <= 0) return;
        const tones: Record<string, [OscillatorType, number, number, number]> = {
            gun: ['square', 130, 60, .035], jammer: ['sine', 550, 100, .19],
            interceptor: ['triangle', 180, 520, .16], hydra_split: ['sawtooth', 240, 680, .12],
            railgun: ['sawtooth', 950, 80, .23], seeker_swarm: ['triangle', 430, 760, .11]
        };
        const [wave, start, end, duration] = tones[behavior] ?? tones.interceptor;
        const now = context.currentTime, oscillator = context.createOscillator(), gain = context.createGain();
        oscillator.type = wave; oscillator.frequency.setValueAtTime(start, now);
        oscillator.frequency.exponentialRampToValueAtTime(end, now + duration);
        gain.gain.setValueAtTime(Math.max(.001, .025 * gameSettings.sfxVolume), now);
        gain.gain.exponentialRampToValueAtTime(.001, now + duration);
        oscillator.connect(gain); gain.connect(context.destination);
        oscillator.start(now); oscillator.stop(now + duration);
        oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    }

    public add(key: string, config: Phaser.Types.Sound.SoundConfig) {
        if (this.scene) {
            this.scene.sound.add(key, config);
        }
    }

    public static preload(scene: Phaser.Scene) {
        scene.load.audio('interceptor_fire', 'assets/audio/interceptor_fire.mp3');
        scene.load.audio('threat_explode', 'assets/audio/threat_explode.mp3');
        scene.load.audio('base_hit', 'assets/audio/base_hit.mp3');
        scene.load.audio('menu_music', 'assets/audio/menu_music.mp3');
        scene.load.audio('combat_music', 'assets/audio/combat_music.mp3');
    }

    public playMusic(key: string, loop: boolean = false) {
        if (this.currentMusic) {
            this.currentMusic.stop();
            this.currentMusic.destroy();
            this.currentMusic = null;
        }
        if (!this.scene) return;
        this.currentMusic = this.scene.sound.add(key, {
            loop,
            volume: gameSettings.musicVolume
        });
        this.currentMusic.play();
    }

    public stopMusic() {
        if (this.currentMusic) {
            this.currentMusic.stop();
            this.currentMusic.destroy();
            this.currentMusic = null;
        }
    }

    /** Push current settings onto the active music track. */
    public applyVolumes() {
        if (this.currentMusic && 'setVolume' in this.currentMusic) {
            (this.currentMusic as Phaser.Sound.WebAudioSound | Phaser.Sound.HTML5AudioSound)
                .setVolume(gameSettings.musicVolume);
        }
    }
}

export const audioManager = AudioManager.getInstance();
