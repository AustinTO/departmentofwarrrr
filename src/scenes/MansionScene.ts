import * as Phaser from 'phaser';
import { audioManager } from '../managers/AudioManager';
import { currentRun } from '../state/RunState';
import { mansionSystem } from '../game/MansionSystem';
import type { Mclean3DOverlay } from '../mclean3d/Mclean3DOverlay';

/**
 * Phaser owns campaign navigation & audio; Mclean3DOverlay owns the live Three.js
 * 3D McLean estate empire, camera orbit/pick controls, and estate dossier UI.
 */
export class MansionScene extends Phaser.Scene {
  private overlay?: Mclean3DOverlay;
  private generation = 0;
  private originalVisibility = '';

  constructor() {
    super('MansionScene');
  }

  create() {
    const token = ++this.generation;
    audioManager.setScene(this);
    audioManager.playMusic('menu_music', true);

    const slushCredited = mansionSystem.syncSlushFund();
    const newBuilds = mansionSystem.reconcile();
    mansionSystem.ensureLedger();
    currentRun.syncUnlocks();
    currentRun.save();

    this.originalVisibility = this.game.canvas.style.visibility;
    this.game.canvas.style.visibility = 'hidden';
    this.input.enabled = false;

    this.events.once('shutdown', () => {
      this.generation++;
      this.overlay?.dispose();
      this.overlay = undefined;
      this.game.loop.wake();
      this.game.canvas.style.visibility = this.originalVisibility;
    });

    void this.mount3D(token, newBuilds, slushCredited);
  }

  private async mount3D(
    token: number,
    newBuilds: ReturnType<typeof mansionSystem.reconcile>,
    slushCredited: number,
  ) {
    let overlay: Mclean3DOverlay | undefined;
    try {
      const { Mclean3DOverlay } = await import('../mclean3d/Mclean3DOverlay');
      if (token !== this.generation) return;

      overlay = new Mclean3DOverlay({
        mount: this.game.canvas.parentElement ?? document.body,
        newBuilds,
        slushCredited,
        onNextYear: () => {
          this.sound.stopAll();
          this.game.loop.wake();
          this.scene.start('EventScene');
        },
      });
      this.overlay = overlay;
      overlay.start();
      if (token !== this.generation) {
        overlay.dispose();
      } else {
        this.game.loop.sleep();
      }
    } catch (error) {
      overlay?.dispose();
      if (token !== this.generation) return;
      console.error('McLean 3D initialization failed', error);
      this.game.canvas.style.visibility = this.originalVisibility;
      this.input.enabled = true;
      const { width, height } = this.scale;
      this.add.rectangle(0, 0, width, height, 0x061b12, 1).setOrigin(0);
      this.add
        .text(width / 2, height / 2 - 80, `MCLEAN ESTATES: ${currentRun.mansionsBuilt}`, {
          fontSize: '46px',
          color: '#ffd166',
          fontStyle: 'bold',
        })
        .setOrigin(0.5);
      this.add
        .text(width / 2, height / 2, '3D view unavailable on this renderer.', {
          fontSize: '26px',
          color: '#cfe8d8',
        })
        .setOrigin(0.5);
      this.add
        .text(width / 2, height / 2 + 120, 'NEXT FISCAL YEAR →', {
          fontSize: '34px',
          color: '#a8ff93',
          fontStyle: 'bold',
        })
        .setOrigin(0.5)
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => {
          this.sound.stopAll();
          this.scene.start('EventScene');
        });
    }
  }
}
