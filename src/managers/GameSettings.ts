const STORAGE_KEY = 'warrr_settings_v1';

export interface SettingsData {
    musicVolume: number;
    sfxVolume: number;
    screenShake: boolean;
    rangeOverlay: boolean;
}

function clamp01(value: number) {
    return Math.min(1, Math.max(0, value));
}

/** Persistent audio & tactical display preferences shared across scenes. */
export class GameSettings {
    private static instance: GameSettings;
    musicVolume = 0.7;
    sfxVolume = 0.85;
    screenShake = true;
    rangeOverlay = true;

    private constructor() {
        this.load();
    }

    public static getInstance(): GameSettings {
        if (!GameSettings.instance) {
            GameSettings.instance = new GameSettings();
        }
        return GameSettings.instance;
    }

    public setMusicVolume(value: number) {
        this.musicVolume = clamp01(value);
        this.save();
    }

    public setSfxVolume(value: number) {
        this.sfxVolume = clamp01(value);
        this.save();
    }

    public setScreenShake(enabled: boolean) {
        this.screenShake = enabled;
        this.save();
    }

    public setRangeOverlay(enabled: boolean) {
        this.rangeOverlay = enabled;
        this.save();
    }

    public save() {
        const data: SettingsData = {
            musicVolume: this.musicVolume,
            sfxVolume: this.sfxVolume,
            screenShake: this.screenShake,
            rangeOverlay: this.rangeOverlay
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    }

    public load() {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        try {
            const data = JSON.parse(raw) as Partial<SettingsData>;
            if (typeof data.musicVolume === 'number') this.musicVolume = clamp01(data.musicVolume);
            if (typeof data.sfxVolume === 'number') this.sfxVolume = clamp01(data.sfxVolume);
            if (typeof data.screenShake === 'boolean') this.screenShake = data.screenShake;
            if (typeof data.rangeOverlay === 'boolean') this.rangeOverlay = data.rangeOverlay;
        } catch {
            localStorage.removeItem(STORAGE_KEY);
        }
    }
}

export const gameSettings = GameSettings.getInstance();
