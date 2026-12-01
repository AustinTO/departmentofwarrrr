import * as Phaser from 'phaser';
import { generatePressRelease } from '../helpers/PressReleaseGenerator';
import { currentRun } from '../state/RunState';
import { audioManager } from '../managers/AudioManager';

export class PressReleaseScene extends Phaser.Scene {
    constructor() {
        super('PressReleaseScene');
    }

    create() {
        const { width, height } = this.scale;

        this.add.image(width / 2, height / 2, 'event_bg').setDisplaySize(width, height);
        this.add.rectangle(0, 0, width, height, 0x030910, 0.84).setOrigin(0);

        const release = generatePressRelease();
        audioManager.playSynth('press_chirp');

        // Official press dossier paper card
        this.add.rectangle(width / 2, height / 2 - 40, width - 84, height - 380, 0x0c1b27, 0.95)
            .setStrokeStyle(4, 0xd6b868);
        this.add.rectangle(width / 2, 232, width - 140, 3, 0xd6b868, 0.7);

        this.add.text(width / 2, 134, 'DEPARTMENT OF WARRR  •  OFFICE OF PUBLIC AFFAIRS', {
            fontSize: '28px',
            color: '#9bcbd4',
            fontStyle: 'bold',
            letterSpacing: 2
        }).setOrigin(0.5);

        this.add.text(width / 2, 184, 'FOR IMMEDIATE RELEASE', {
            fontSize: '36px',
            color: '#ffd166',
            fontStyle: 'bold',
            letterSpacing: 3
        }).setOrigin(0.5);

        this.add.text(width / 2, 266, `FY ${currentRun.currentFY}  •  CAMPAIGN SEED ${currentRun.campaignSeed}  •  DOCTRINE: ${currentRun.activeDoctrine?.name ?? 'INTERIM'}`, {
            fontSize: '26px', color: '#8fd7e8', fontStyle: 'bold'
        }).setOrigin(0.5);

        this.add.text(width / 2, 390, release.headline, {
            fontSize: '44px',
            color: '#ffffff',
            fontStyle: 'bold',
            align: 'center',
            wordWrap: { width: width - 160 }
        }).setOrigin(0.5);

        this.add.text(width / 2, height / 2 + 70, release.body, {
            fontSize: '29px',
            color: '#e6f2f8',
            align: 'left',
            wordWrap: { width: width - 200 },
            lineSpacing: 12
        }).setOrigin(0.5);

        // Red "APPROVED" stamp
        const stamp = this.add.container(width - 245, height - 365).setAngle(-11);
        stamp.add(this.add.rectangle(0, 0, 290, 70, 0x3b0c0c, 0.25).setStrokeStyle(4, 0xff6b5e, 0.85));
        stamp.add(this.add.text(0, 0, 'APPROVED FOR SPIN', {
            fontSize: '29px', color: '#ff7a6b', fontStyle: 'bold', letterSpacing: 2
        }).setOrigin(0.5));

        // Continue Button
        const cont = this.add.rectangle(width / 2, height - 110, 480, 92, 0x0b7a4a, 0.96)
            .setStrokeStyle(4, 0xa8ff93)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => {
                audioManager.playSynth('ui_click', 1.1);
                this.scene.start('DoctrineScene');
            });
        cont.on('pointerover', () => {
            audioManager.playSynth('ui_hover');
            cont.setStrokeStyle(6, 0xffffff);
        });
        cont.on('pointerout', () => cont.setStrokeStyle(4, 0xa8ff93));
        this.add.text(width / 2, height - 110, 'NEXT FISCAL YEAR →', {
            fontSize: '34px', color: '#ffffff', fontStyle: 'bold'
        }).setOrigin(0.5);
    }
}
