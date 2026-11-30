import * as Phaser from 'phaser';
import { gameSettings } from '../managers/GameSettings';
import { audioManager } from '../managers/AudioManager';

type SettingsPanelOptions = {
    onClose: () => void;
};

/**
 * Modal audio & tactical preferences panel. Keeps interaction local so it can
 * open from the title screen or an in-run pause menu without owning scene lifecycle.
 */
export class SettingsPanel {
    private root: Phaser.GameObjects.Container;
    private lastSfxPreviewAt = 0;

    constructor(scene: Phaser.Scene, options: SettingsPanelOptions) {
        const { width, height } = scene.scale;
        this.root = scene.add.container(0, 0).setDepth(5000);

        const dim = scene.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.74)
            .setInteractive();
        this.root.add(dim);

        const panel = scene.add.rectangle(width / 2, height / 2, 840, 920, 0x10202e, 0.98)
            .setStrokeStyle(5, 0x5de6ff);
        this.root.add(panel);

        this.root.add(scene.add.text(width / 2, height / 2 - 380, 'SETTINGS', {
            fontSize: '56px', color: '#ffffff', fontStyle: 'bold', stroke: '#000000', strokeThickness: 6
        }).setOrigin(0.5));

        this.root.add(scene.add.text(width / 2, height / 2 - 315, 'DEFENSE BUDGET FOR YOUR SENSES', {
            fontSize: '21px', color: '#9bcbd4', fontStyle: 'bold', letterSpacing: 2
        }).setOrigin(0.5));

        this.buildSlider(scene, width / 2, height / 2 - 195, 'MUSIC', gameSettings.musicVolume, (v) => {
            gameSettings.setMusicVolume(v);
            audioManager.applyVolumes();
        });

        this.buildSlider(scene, width / 2, height / 2 - 35, 'SOUND EFFECTS', gameSettings.sfxVolume, (v) => {
            gameSettings.setSfxVolume(v);
            audioManager.applyVolumes();
            const now = scene.time.now;
            if (now - this.lastSfxPreviewAt > 180) {
                this.lastSfxPreviewAt = now;
                audioManager.playSynth('ui_click', 0.8 + v * 0.45);
            }
        });

        this.buildToggle(scene, width / 2, height / 2 + 120, 'SCREEN SHAKE', gameSettings.screenShake, (enabled) => {
            gameSettings.setScreenShake(enabled);
            audioManager.playSynth('ui_click', enabled ? 1.15 : 0.85);
        });

        this.buildToggle(scene, width / 2, height / 2 + 215, 'TACTICAL RANGE RING', gameSettings.rangeOverlay, (enabled) => {
            gameSettings.setRangeOverlay(enabled);
            audioManager.playSynth('ui_click', enabled ? 1.15 : 0.85);
        });

        const close = scene.add.rectangle(width / 2, height / 2 + 355, 380, 92, 0x126a87)
            .setStrokeStyle(3, 0x7df4ff)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => {
                audioManager.playSynth('ui_click');
                this.destroy();
                options.onClose();
            });
        close.on('pointerover', () => close.setStrokeStyle(5, 0xffffff));
        close.on('pointerout', () => close.setStrokeStyle(3, 0x7df4ff));
        this.root.add(close);
        this.root.add(scene.add.text(width / 2, height / 2 + 355, 'DONE', {
            fontSize: '36px', color: '#ffffff', fontStyle: 'bold'
        }).setOrigin(0.5));
    }

    private buildSlider(
        scene: Phaser.Scene,
        x: number,
        y: number,
        label: string,
        initial: number,
        onChange: (value: number) => void
    ) {
        this.root.add(scene.add.text(x, y - 50, label, {
            fontSize: '26px', color: '#dffbff', fontStyle: 'bold'
        }).setOrigin(0.5));

        const trackWidth = 560;
        const track = scene.add.rectangle(x, y, trackWidth, 26, 0x243647)
            .setStrokeStyle(3, 0x5c6770)
            .setInteractive({ useHandCursor: true });
        this.root.add(track);

        const fill = scene.add.rectangle(x - trackWidth / 2, y, trackWidth * initial, 26, 0x00c2ff)
            .setOrigin(0, 0.5);
        this.root.add(fill);

        const knob = scene.add.circle(x - trackWidth / 2 + trackWidth * initial, y, 26, 0xffffff)
            .setStrokeStyle(4, 0x5de6ff)
            .setInteractive({ useHandCursor: true, draggable: true });
        this.root.add(knob);

        const valueText = scene.add.text(x, y + 42, `${Math.round(initial * 100)}%`, {
            fontSize: '24px', color: '#ffd166', fontStyle: 'bold'
        }).setOrigin(0.5);
        this.root.add(valueText);

        const apply = (pointerX: number) => {
            const local = Phaser.Math.Clamp(pointerX - (x - trackWidth / 2), 0, trackWidth);
            const value = local / trackWidth;
            fill.width = trackWidth * value;
            knob.x = x - trackWidth / 2 + local;
            valueText.setText(`${Math.round(value * 100)}%`);
            onChange(value);
        };

        track.on('pointerdown', (pointer: Phaser.Input.Pointer) => apply(pointer.x));
        scene.input.setDraggable(knob);
        knob.on('drag', (_pointer: Phaser.Input.Pointer, dragX: number) => apply(dragX));
    }

    private buildToggle(
        scene: Phaser.Scene,
        x: number,
        y: number,
        label: string,
        initial: boolean,
        onChange: (enabled: boolean) => void
    ) {
        let enabled = initial;
        const row = scene.add.rectangle(x, y, 600, 74, 0x1a2e3e, 0.94)
            .setStrokeStyle(2, enabled ? 0x5de6ff : 0x4b5e6b)
            .setInteractive({ useHandCursor: true });
        const title = scene.add.text(x - 270, y, label, {
            fontSize: '24px', color: '#e6f5fc', fontStyle: 'bold'
        }).setOrigin(0, 0.5);
        const pill = scene.add.rectangle(x + 215, y, 120, 44, enabled ? 0x0b8a4b : 0x45525c)
            .setStrokeStyle(2, enabled ? 0xa8ff93 : 0x7b8c98);
        const stateText = scene.add.text(x + 215, y, enabled ? 'ON' : 'OFF', {
            fontSize: '22px', color: '#ffffff', fontStyle: 'bold'
        }).setOrigin(0.5);

        const refresh = () => {
            row.setStrokeStyle(2, enabled ? 0x5de6ff : 0x4b5e6b);
            pill.setFillStyle(enabled ? 0x0b8a4b : 0x45525c);
            pill.setStrokeStyle(2, enabled ? 0xa8ff93 : 0x7b8c98);
            stateText.setText(enabled ? 'ON' : 'OFF');
        };

        row.on('pointerdown', () => {
            enabled = !enabled;
            refresh();
            onChange(enabled);
        });
        this.root.add([row, title, pill, stateText]);
    }

    destroy() {
        this.root.destroy(true);
    }
}
