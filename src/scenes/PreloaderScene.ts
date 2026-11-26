import * as Phaser from 'phaser';
import { loadSceneAssets } from '../game/SceneAssets';

export class PreloaderScene extends Phaser.Scene {
    private progressBar!: Phaser.GameObjects.Graphics;
    private progressBox!: Phaser.GameObjects.Graphics;
    private percentText!: Phaser.GameObjects.Text;

    constructor() {
        super('PreloaderScene');
    }

    preload() {
        const { width, height } = this.scale;
        this.setupProgressBar(width, height);

        this.load.crossOrigin = 'anonymous';

        this.load.on('progress', (value: number) => {
            this.percentText.setText(`${Math.floor(value * 100)}%`);
            this.progressBar.clear();
            this.progressBar.fillStyle(0x00ff00, 1);
            this.progressBar.fillRect(width / 2 - 150, height / 2 - 20, 300 * value, 40);
        });

        this.load.on('complete', () => {
            const hash = window.location.hash;
            const next = (hash === '#procurement' || hash.includes('author'))
                ? 'ProcurementScene'
                : hash === '#arsenal'
                    ? 'CombatScene'
                    : 'TitleScene';
            this.scene.start(next);
        });

        this.load.on('loaderror', (file: Phaser.Loader.File) => {
            console.error(`Error loading asset: ${file.key} - ${file.url}`);
        });

        loadSceneAssets(this, 'title');
    }

    private setupProgressBar(width: number, height: number) {
        this.cameras.main.setBackgroundColor(0x020912);
        const glow = this.add.graphics();
        glow.fillStyle(0x00c2ff, 0.08);
        glow.fillCircle(width / 2, height / 2 - 160, 410);
        glow.lineStyle(2, 0x1a6c83, 0.45);
        for (let y = 140; y < height; y += 70) glow.lineBetween(0, y, width, y);

        this.add.text(width / 2, height / 2 - 290, 'DEPARTMENT OF', {
            fontSize: '36px', color: '#9bcbd4', fontStyle: 'bold', letterSpacing: 8
        }).setOrigin(0.5);
        this.add.text(width / 2, height / 2 - 205, 'WARRR', {
            fontSize: '118px', color: '#ffffff', fontStyle: 'bold', stroke: '#00b8de', strokeThickness: 8
        }).setOrigin(0.5);
        this.progressBox = this.add.graphics();
        this.progressBox.fillStyle(0x091a26, 0.94);
        this.progressBox.fillRoundedRect(width / 2 - 375, height / 2 - 34, 750, 68, 12);
        this.progressBox.lineStyle(3, 0x2a91ae, 0.9);
        this.progressBox.strokeRoundedRect(width / 2 - 375, height / 2 - 34, 750, 68, 12);

        this.progressBar = this.add.graphics();

        this.add.text(width / 2, height / 2 - 92, 'SECURING FUNDING AUTHORIZATION', {
            fontSize: '26px', color: '#ffd166', fontStyle: 'bold', letterSpacing: 2
        }).setOrigin(0.5);

        this.percentText = this.add.text(width / 2, height / 2, '0%', {
            fontSize: '30px', color: '#dffbff', fontStyle: 'bold'
        }).setOrigin(0.5);

        this.add.text(width / 2, height / 2 + 120, 'MONEY MOVES FAST. MUNITIONS MOVE SLOWLY.', {
            fontSize: '19px', color: '#668897', fontStyle: 'bold', letterSpacing: 1
        }).setOrigin(0.5);
    }

}
