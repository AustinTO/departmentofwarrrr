import * as Phaser from 'phaser';
import { sectorCenterY, SECTOR_HALF_HEIGHT, SHIELD_COST } from './CombatScenarios';
import type { CombatScenario } from './CombatScenarios';

export class BattleSectorView {
    private readonly ink: Phaser.GameObjects.Graphics;
    private readonly caption: Phaser.GameObjects.Text;

    private readonly top = Array.from({ length: 33 }, () => new Phaser.Math.Vector2());
    private readonly bottom = Array.from({ length: 33 }, () => new Phaser.Math.Vector2());
    private readonly outline = [...this.top, ...this.bottom.slice().reverse()];

    constructor(scene: Phaser.Scene, private scenario: CombatScenario, private width: number, private height: number, private baseY: number) {
        this.ink = scene.add.graphics();
        this.caption = scene.add.text(32, 0, '', {
            fontFamily: 'system-ui, sans-serif', fontSize: '27px', fontStyle: 'bold',
            color: '#ffffff', backgroundColor: '#071720', padding: { x: 10, y: 5 }
        });
    }

    draw(seconds: number, charge: number) {
        const g = this.ink.clear();
        const color = this.scenario.baseColor;
        const { top, bottom } = this;
        for (let i = 0; i < top.length; i++) {
            const fraction = i / (top.length - 1);
            const y = sectorCenterY(this.scenario, fraction, this.height, seconds);
            top[i].set(fraction * this.width, y - SECTOR_HALF_HEIGHT);
            bottom[i].set(fraction * this.width, y + SECTOR_HALF_HEIGHT);
        }
        g.fillStyle(color, 0.052).fillPoints(this.outline, true);
        g.lineStyle(8, 0x091c28, .38).strokePoints(top).strokePoints(bottom);
        g.lineStyle(3, color, .7).strokePoints(top).strokePoints(bottom);
        for (let i = 0; i < top.length; i += 4) {
            const { x } = top[i];
            const y = top[i].y + SECTOR_HALF_HEIGHT;
            const tick = i % 8 === 0 ? 20 : 9;
            g.lineBetween(x, y - SECTOR_HALF_HEIGHT, x, y - SECTOR_HALF_HEIGHT + tick);
            g.lineBetween(x, y + SECTOR_HALF_HEIGHT, x, y + SECTOR_HALF_HEIGHT - tick);
        }
        // Drifting light traces reveal the direction of the field over busy landscape art.
        for (let i = 0; i < 14; i++) {
            const x = (i * 173 + seconds * 35) % this.width;
            const y = sectorCenterY(this.scenario, x / this.width, this.height, seconds)
                + Math.sin(i * 17 + seconds * .7) * 76;
            g.lineStyle(2, color, .55).lineBetween(x, y, x + 12 + i % 9, y - 2);
        }
        this.caption.setY(top[1].y - 39);
        const status = charge === SHIELD_COST ? 'SHIELD ARMED' : 'IN-ZONE KILLS  ' + charge + '/' + SHIELD_COST;
        this.caption.setText(this.scenario.sector.name + '   /   ' + status);
        if (charge === SHIELD_COST) {
            g.lineStyle(8, color, .8).beginPath()
                .arc(this.width / 2, this.baseY + 10, 305, Math.PI * 1.12, Math.PI * 1.88)
                .strokePath();
        }
    }
}
