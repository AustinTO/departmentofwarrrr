import * as Phaser from 'phaser';
import { DOCTRINES } from '../game/config';
import type { Doctrine } from '../game/config';
import { currentRun } from '../state/RunState';
import { createSeededRandom, seededShuffle } from '../game/SeededRandom';
import { audioManager } from '../managers/AudioManager';

export class DoctrineScene extends Phaser.Scene {
    constructor() {
        super('DoctrineScene');
    }

    create() {
        this.input.enabled = true;
        const { width, height } = this.scale;

        this.add.image(width / 2, height / 2, 'doctrine_bg').setDisplaySize(width, height);
        this.add.rectangle(0, 0, width, height, 0x020b12, 0.62).setOrigin(0);

        this.add.rectangle(width / 2, 62, width - 90, 56, 0x071a26, 0.9).setStrokeStyle(2, 0x3b8095);
        this.add.text(width / 2, 62, `FY ${currentRun.currentFY}   •   READINESS ${Math.floor(currentRun.globalReadiness)}%   •   MANSIONS ${currentRun.mansionsBuilt}   •   SEED ${currentRun.campaignSeed}`, {
            fontSize: '20px', color: '#a8e6f0', fontStyle: 'bold', letterSpacing: 1
        }).setOrigin(0.5);

        this.add.text(width / 2, 152, 'SELECT FISCAL YEAR DOCTRINE', {
            fontSize: '54px',
            color: '#ffffff',
            fontStyle: 'bold',
            stroke: '#000000',
            strokeThickness: 8
        }).setOrigin(0.5);

        this.add.text(width / 2, 218, currentRun.lastEventConsequence || 'CHOOSE THE POLICY THAT WILL SHAPE YOUR NEXT DISASTER', {
            fontSize: '22px', color: '#ffd166', fontStyle: 'bold', align: 'center', wordWrap: { width: width - 100 }
        }).setOrigin(0.5);

        this.renderDoctrines(width, height);
    }

    private statBadges(doctrine: Doctrine): Array<{ label: string; color: number; text: string }> {
        const e = doctrine.effect;
        const chips: Array<{ label: string; color: number; text: string }> = [];
        if (e.costMultiplier !== undefined) {
            const pct = Math.round((e.costMultiplier - 1) * 100);
            chips.push({
                label: `COST ${pct >= 0 ? '+' : ''}${pct}%`,
                color: pct > 0 ? 0x6b2a1e : 0x165b3b,
                text: pct > 0 ? '#ffd0a6' : '#a8ff93'
            });
        }
        if (e.profitMargin !== undefined) {
            chips.push({ label: `PROFIT +${Math.round((e.profitMargin - 1) * 100)}%`, color: 0x165b3b, text: '#a8ff93' });
        }
        if (e.explosionRadius !== undefined) {
            chips.push({ label: `BLAST +${Math.round((e.explosionRadius - 1) * 100)}%`, color: 0x5c3e12, text: '#ffe184' });
        }
        if (e.ammoCapacity !== undefined) {
            chips.push({ label: 'UNLIMITED AMMO', color: 0x104c61, text: '#88f3ff' });
        }
        if (e.productionSpeed !== undefined) {
            chips.push({ label: `PROD +${Math.round((e.productionSpeed - 1) * 100)}%`, color: 0x1a4f66, text: '#9fe8ff' });
        }
        if (e.readinessMultiplier !== undefined) {
            const pct = Math.round((e.readinessMultiplier - 1) * 100);
            chips.push({
                label: `READINESS ${pct >= 0 ? '+' : ''}${pct}%`,
                color: pct >= 0 ? 0x165b3b : 0x6b2a1e,
                text: pct >= 0 ? '#a8ff93' : '#ff9f8e'
            });
        }
        if (e.threatFrequency !== undefined) {
            const pct = Math.round((e.threatFrequency - 1) * 100);
            chips.push({
                label: `THREATS ${pct >= 0 ? '+' : ''}${pct}%`,
                color: pct > 0 ? 0x66222c : 0x165b3b,
                text: pct > 0 ? '#ff9b9b' : '#a8ff93'
            });
        }
        return chips;
    }

    private renderDoctrines(width: number, _height: number) {
        const random = createSeededRandom(currentRun.campaignSeed ^ Math.imul(currentRun.currentFY, 0x9e3779b1));
        const shuffled = seededShuffle([...DOCTRINES], random);
        const selected = shuffled.slice(0, 3);

        selected.forEach((doctrine, i) => {
            const x = width / 2;
            const y = 445 + i * 420;

            const group = this.add.container(x, y + 36).setAlpha(0);
            const card = this.add.rectangle(0, 0, width - 110, 368, 0x132635, 0.95)
                .setStrokeStyle(5, 0x3ad8f0)
                .setInteractive({ useHandCursor: true })
                .on('pointerdown', () => this.selectDoctrine(doctrine));

            const accent = this.add.rectangle(-(width - 110) / 2 + 12, 0, 10, 310, 0x3ad8f0, 0.95);
            const optLabel = this.add.text(-(width - 110) / 2 + 38, -148, `DIRECTIVE 0${i + 1}`, {
                fontSize: '19px', color: '#8ab7c7', fontStyle: 'bold', letterSpacing: 2
            });
            const nameText = this.add.text(0, -86, doctrine.name, {
                fontSize: '40px',
                color: '#7df4ff',
                fontStyle: 'bold',
                align: 'center',
                wordWrap: { width: width - 180 }
            }).setOrigin(0.5);

            const descText = this.add.text(0, 2, doctrine.description, {
                fontSize: '28px',
                color: '#edf7fc',
                align: 'center',
                wordWrap: { width: width - 200 },
                lineSpacing: 6
            }).setOrigin(0.5);

            group.add([card, accent, optLabel, nameText, descText]);

            // Mechanical stat badges along the bottom of the card
            const chips = this.statBadges(doctrine);
            const chipW = 206;
            const gap = 16;
            const totalW = chips.length * chipW + Math.max(0, chips.length - 1) * gap;
            chips.forEach((chip, cIdx) => {
                const cx = -totalW / 2 + chipW / 2 + cIdx * (chipW + gap);
                const bg = this.add.rectangle(cx, 118, chipW, 46, chip.color, 0.96).setStrokeStyle(2, 0x7ab8cc, 0.6);
                const lbl = this.add.text(cx, 118, chip.label, {
                    fontSize: '17px', color: chip.text, fontStyle: 'bold'
                }).setOrigin(0.5);
                group.add([bg, lbl]);
            });

            this.tweens.add({
                targets: group,
                y,
                alpha: 1,
                duration: 280,
                delay: i * 85,
                ease: 'Cubic.Out'
            });

            card.on('pointerover', () => {
                audioManager.playSynth('ui_hover');
                card.setStrokeStyle(7, 0xffffff);
                card.setFillStyle(0x1a3448, 0.98);
                this.tweens.add({ targets: group, scale: 1.018, duration: 90 });
            });
            card.on('pointerout', () => {
                card.setStrokeStyle(5, 0x3ad8f0);
                card.setFillStyle(0x132635, 0.95);
                this.tweens.add({ targets: group, scale: 1, duration: 90 });
            });
        });
    }

    private selectDoctrine(doctrine: Doctrine) {
        audioManager.playSynth('doctrine_stamp');
        currentRun.activeDoctrine = doctrine;
        currentRun.save();
        // Prevent a second tap from queuing multiple scene transitions. Keep
        // the transition synchronous: a native WebView may be paused between
        // frames, which can strand a delayed call before CombatScene starts.
        this.input.enabled = false;
        this.cameras.main.flash(420, 0, 255, 255);
        this.scene.start('CombatScene');
    }
}
