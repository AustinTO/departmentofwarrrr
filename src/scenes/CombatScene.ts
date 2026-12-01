import { isDailyActive, recordDailyCombat } from '../game/DailySession';
import { loadScores, SCORE_KEY } from '../game/ScoreStore';
import * as Phaser from 'phaser';
import { WeaponType, ThreatType, WEAPON_CONFIGS, THREAT_CONFIGS } from '../game/config';
import type { ThreatConfig } from '../game/config';
import { CombatSystem } from '../game/CombatSystem';
import { WaveDirector } from '../game/WaveDirector';
import { mansionSystem } from '../game/MansionSystem';
import { audioManager } from '../managers/AudioManager';
import { gameSettings } from '../managers/GameSettings';
import { currentRun } from '../state/RunState';
import { getArcControlPoint, quadraticBezier } from '../game/Trajectory';
import { CHARACTERS, characterLine } from '../game/Characters';
import { BattleSectorView } from '../game/BattleSectorView';
import { SECTOR_HALF_HEIGHT, SHIELD_COST, sectorCenterY, scenarioForFiscalYear } from '../game/CombatScenarios';
import type { CombatScenario } from '../game/CombatScenarios';
import { PauseMenu } from '../ui/PauseMenu';
import { SHEETS } from '../game/Sprites';
import { hostileThreatsNear, pickDistinctTargets, steerSeeker } from '../game/SeekingProjectiles';
import type { SeekerShotData } from '../game/SeekingProjectiles';
import { adjacentWeapon, weaponAmmoLabel, weaponRangeLabel } from '../game/WeaponWheel';
import { isTargetInWeaponRange } from '../game/config';

const CONTACT_TEXTURES: Record<ThreatType, string> = {
    [ThreatType.LAWN_MOWER]: 'contact_heavy',
    [ThreatType.SCOOTER]: 'contact_scout',
    [ThreatType.DECOY]: 'contact_decoy',
    [ThreatType.SWARM]: 'contact_scout',
    [ThreatType.MYSTERY]: 'contact_anomaly',
    [ThreatType.MISSILE]: 'contact_missile',
    [ThreatType.FRIENDLY]: 'contact_courier'
};

interface WeaponCardVisual {
    button: Phaser.GameObjects.Rectangle;
    label: Phaser.GameObjects.Text;
    ammo: Phaser.GameObjects.Text;
}

export class CombatScene extends Phaser.Scene {
    private playerBase!: Phaser.GameObjects.Image;
    private threats!: Phaser.Physics.Arcade.Group;
    private particles!: Phaser.GameObjects.Particles.ParticleEmitter;
    
    private combatSystem: CombatSystem = new CombatSystem();
    private waveDirector: WaveDirector = new WaveDirector(1);
    
    private currentWeapon: WeaponType = WeaponType.INTERCEPTOR;
    private readonly readyAt = new Map<WeaponType, number>();
    private spawnTimer?: Phaser.Time.TimerEvent;
    private waveTimer?: Phaser.Time.TimerEvent;
    private remainingTime: number = 60;
    private timeText!: Phaser.GameObjects.Text;
    private isShaking: boolean = false;
    private isFinishingWave: boolean = false;
    private interceptorShots = new Set<Phaser.GameObjects.Container>();
    private seekerShots = new Set<Phaser.GameObjects.Container>();
    private combo = 0;
    private comboExpiresAt = 0;
    private weaponButtons = new Map<WeaponType, WeaponCardVisual>();
    private armoryBounds!: Phaser.Geom.Rectangle;
    private touchAim?: Phaser.Input.Pointer;
    private chainBar!: Phaser.GameObjects.Rectangle;
    private reloadText!: Phaser.GameObjects.Text;
    private scenario!: CombatScenario;
    private sectorView!: BattleSectorView;
    private supplyButton!: Phaser.GameObjects.Text;
    private sectorSeconds = 0;
    private shieldCharge = 0;
    private depotHealthBar!: Phaser.GameObjects.Rectangle;
    private strikeTarget?: Phaser.GameObjects.Container;
    private strikeIntegrity = 100;
    private moneyPool: Phaser.GameObjects.Sprite[] = [];
    private popupPool: Phaser.GameObjects.Container[] = [];
    private pendingShake = 0;
    private pendingShakeDuration = 0;
    private shakeFlushScheduled = false;
    private hitStopUntil = 0;
    private hitStopTimer?: Phaser.Time.TimerEvent;
    private lastExplosionSoundAt = -Infinity;
    private explosionSoundsThisBurst = 0;
    private paused = false;
    private pauseMenu?: PauseMenu;
    private restraintText!: Phaser.GameObjects.Text;
    private rangeGraphics!: Phaser.GameObjects.Graphics;
    private reticleGraphics!: Phaser.GameObjects.Graphics;
    private reticleWarning!: Phaser.GameObjects.Text;
    private reloadBarFill!: Phaser.GameObjects.Rectangle;
    private pointerPos = { x: 540, y: 900, active: false };
    private surgeTriggered = false;
    private trailAccum = 0;

    private hudTexts!: { 
        burn: Phaser.GameObjects.Text; 
        mansions: Phaser.GameObjects.Text; 
        readiness: Phaser.GameObjects.Text; 
        weapon: Phaser.GameObjects.Text;
        pressure: Phaser.GameObjects.Text;
        ammo: Phaser.GameObjects.Text;
        combo: Phaser.GameObjects.Text;
    };

    constructor() {
        super('CombatScene');
    }

    create() {
        const { width, height } = this.scale;
        this.combatSystem.reset();
        this.remainingTime = 60;
        this.isFinishingWave = false;
        this.isShaking = false;
        this.weaponButtons.clear();
        this.touchAim = undefined;
        this.readyAt.clear();
        this.strikeTarget = undefined;
        this.strikeIntegrity = 100;
        this.sectorSeconds = 0;
        this.shieldCharge = 0;
        this.combo = 0;
        this.comboExpiresAt = 0;
        this.interceptorShots.clear();
        this.seekerShots.clear();
        currentRun.syncUnlocks();
        this.pendingShake = 0;
        this.pendingShakeDuration = 0;
        this.shakeFlushScheduled = false;
        this.hitStopUntil = 0;
        this.hitStopTimer = undefined;
        this.lastExplosionSoundAt = -Infinity;
        this.explosionSoundsThisBurst = 0;
        this.paused = false;
        this.pauseMenu = undefined;
        this.surgeTriggered = false;
        this.trailAccum = 0;
        this.pointerPos = { x: width / 2, y: height * 0.48, active: false };
        this.waveDirector = new WaveDirector(Math.max(1, currentRun.currentFY - 2025), () => currentRun.nextRandom());
        this.scenario = scenarioForFiscalYear(currentRun.currentFY, currentRun.campaignSeed);

        // Background
        this.add.image(width / 2, height / 2, this.scenario.backgroundKey ?? 'combat_bg').setDisplaySize(width, height);
        this.add.rectangle(0, 0, width, height, 0x060d1b, 0.12).setOrigin(0);

        const rowCount = Math.ceil(currentRun.availableWeapons().length / 4);
        const armoryHeight = rowCount * 130;
        this.armoryBounds = new Phaser.Geom.Rectangle(28, height - 24 - armoryHeight, width - 56, armoryHeight);
        const baseY = this.armoryBounds.top - 130;
        this.sectorView = new BattleSectorView(this, this.scenario, width, height, baseY);
        this.sectorView.draw(0, 0);

        audioManager.setScene(this);
        audioManager.playMusic('combat_music', true);

        // Player Base — painted scenario platform instead of graybox rectangles.
        this.playerBase = this.add.image(width / 2, baseY, this.scenario.baseKey)
            .setDisplaySize(460, 230)
            .setDepth(3);
        this.add.text(width / 2, baseY - 112, this.scenario.baseName, {
            fontSize: '26px', color: '#ffffff', fontStyle: 'bold', stroke: '#000000', strokeThickness: 5
        }).setOrigin(0.5).setDepth(4);
        this.physics.add.existing(this.playerBase, true);
        if (this.scenario.mode === 'strike') this.createStrikeTarget(width);

        // Groups
        this.threats = this.physics.add.group();

        // Particles
        if (!this.textures.exists('battle-spark')) {
            const graphics = this.add.graphics();
            graphics.fillStyle(0xff932a, 0.22).fillEllipse(12, 6, 24, 12);
            graphics.fillStyle(0xffbd64, 0.65).fillEllipse(12, 6, 17, 6);
            graphics.fillStyle(0xfff5d9).fillEllipse(12, 6, 9, 3);
            graphics.generateTexture('battle-spark', 24, 12);
            graphics.destroy();
        }
        
        this.particles = this.add.particles(0, 0, 'battle-spark', {
            speed: { min: 50, max: 200 },
            scale: { start: 1, end: 0 },
            alpha: { start: 1, end: 0 },
            lifespan: { min: 240, max: 520 },
            rotate: { min: 0, max: 360 },
            maxAliveParticles: 180,
            emitting: false
        });
        // Cosmetic effects are deliberately bounded and recycled. This keeps mass
        // kills from creating hundreds of display objects and canvas textures.
        this.moneyPool = [];
        this.popupPool = [];
        for (let i = 0; i < 36; i++) {
            this.moneyPool.push(this.add.sprite(0, 0, 'money_bill').setVisible(false).setActive(false));
        }
        for (let i = 0; i < 10; i++) {
            const popup = this.add.container(0, 0).setDepth(100).setVisible(false).setActive(false);
            popup.add(this.add.circle(0, 0, 40, 0xffffff, 0.3));
            popup.add(this.add.text(0, 0, '', { fontSize: '48px', color: '#ffff00', align: 'center', fontStyle: 'bold', stroke: '#000000', strokeThickness: 8 }).setOrigin(0.5));
            this.popupPool.push(popup);
        }

        // HUD
        this.setupHUD(width, height);
        this.add.text(width - 42, 57, this.scenario.location, {
            fontFamily: 'system-ui, sans-serif', fontSize: '28px', color: '#bbd5e2', fontStyle: 'bold'
        }).setOrigin(1, 0.5).setDepth(4);
        this.timeText = this.add.text(42, 57, 'FY END: 60s', {
            fontFamily: 'system-ui, sans-serif', fontSize: '40px', color: '#ffffff', fontStyle: 'bold'
        }).setOrigin(0, 0.5).setDepth(4);

        const timeTrack = this.add.rectangle(40, 156, width - 80, 5, 0x5de6ff, 0.9)
            .setOrigin(0, 0.5).setDepth(4);
        this.waveTimer = this.time.addEvent({
            delay: 1000,
            callback: () => {
                this.remainingTime--;
                timeTrack.width = (width - 80) * (this.remainingTime / 60);
                this.timeText.setText(`FY END: ${this.remainingTime}s`);
                if (this.remainingTime <= 10) {
                    this.timeText.setColor('#ff765e');
                    timeTrack.setFillStyle(0xff765e);
                }
                if (this.remainingTime === 20 && !this.surgeTriggered) {
                    this.triggerWaveSurge();
                }
                if (this.remainingTime <= 0) this.finishWave();
            },
            loop: true
        });

        // Tactical range ring & targeting reticle
        this.rangeGraphics = this.add.graphics().setDepth(2);
        this.reticleGraphics = this.add.graphics().setDepth(45);
        this.reticleWarning = this.add.text(0, 0, 'ALLY IN BLAST!', {
            fontSize: '25px', color: '#44ff88', fontStyle: 'bold', stroke: '#001a0c', strokeThickness: 5
        }).setOrigin(0.5).setDepth(46).setVisible(false);

        // Director-based Spawner
        this.scheduleNextSpawn();

        // Controls
        this.setupWeaponButtons(width);
        this.updateHUD();
        this.input.on('pointerdown', (pointer: Phaser.Input.Pointer, objects: Phaser.GameObjects.GameObject[]) => {
            audioManager.unlockSynth();
            if (objects.length || !this.canTarget(pointer)) return;
            if (pointer.wasTouch && this.touchAim) return;
            this.trackAim(pointer);
            if (pointer.wasTouch) this.touchAim = pointer;
            else this.handleInput(pointer);
        });
        this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
            if (!pointer.wasTouch || this.touchAim === pointer) this.trackAim(pointer);
        });
        this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
            if (this.touchAim !== pointer) return;
            this.clearTouchAim();
            if (pointer.event.type !== 'touchcancel') this.handleInput(pointer);
        });
        this.input.on('pointerupoutside', (pointer: Phaser.Input.Pointer) => {
            if (this.touchAim === pointer) this.clearTouchAim();
        });
        this.game.events.on(Phaser.Core.Events.BLUR, this.clearTouchAim, this);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            this.game.events.off(Phaser.Core.Events.BLUR, this.clearTouchAim, this);
        });

        this.input.keyboard?.on('keydown-Q', () => this.cycleWeapon(-1));
        this.input.keyboard?.on('keydown-E', () => this.cycleWeapon(1));
        ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN'].forEach((keyName, idx) => {
            this.input.keyboard?.on(`keydown-${keyName}`, () => {
                if (this.paused || this.isFinishingWave) return;
                const weapons = currentRun.availableWeapons();
                if (weapons[idx]) this.setWeapon(weapons[idx]);
            });
        });
        this.input.on('wheel', (_pointer: Phaser.Input.Pointer, _objects: Phaser.GameObjects.GameObject[], _deltaX: number, deltaY: number) => {
            if (deltaY !== 0) this.cycleWeapon(deltaY > 0 ? 1 : -1);
        });

        this.add.rectangle(width - 155, 227, 250, 122, 0x0b2635, 0.96)
            .setStrokeStyle(2, 0x5de6ff)
            .setDepth(5)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => this.finishWave(true));
        this.add.text(width - 155, 227, 'EARLY EXIT −20\nFORFEIT BONUS', {
            fontSize: '26px', color: '#ffd166', fontStyle: 'bold', align: 'center', letterSpacing: 1
        }).setOrigin(0.5).setDepth(6);

        this.add.rectangle(96, 227, 140, 122, 0x182633, 0.96)
            .setStrokeStyle(2, 0xffd166)
            .setDepth(5)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => this.togglePause());
        this.add.text(96, 227, 'PAUSE', {
            fontSize: '36px', color: '#ffffff', fontStyle: 'bold', letterSpacing: 1
        }).setOrigin(0.5).setDepth(6);

        this.input.keyboard?.on('keydown-ESC', () => this.togglePause());

        this.supplyButton = this.add.text(36, 299, 'TRADE SHIELD\n+2 SM-3', {
            fontFamily: 'system-ui, sans-serif', fontSize: '28px', align: 'center', fontStyle: 'bold',
            backgroundColor: '#124451', color: '#c8fff2', padding: { x: 12, y: 6 }
        }).setDepth(5).setInteractive({ useHandCursor: true }).setVisible(false)
            .on('pointerdown', () => this.tradeShield());
        this.input.keyboard?.on('keydown-R', () => this.tradeShield());
        this.showDoctrineBanner();
    }

    private tradeShield() {
        if (this.paused || this.isFinishingWave || this.shieldCharge < SHIELD_COST) return;
        this.shieldCharge = 0;
        const inventory = currentRun.theaters.active.inventory;
        inventory[WeaponType.INTERCEPTOR] = (inventory[WeaponType.INTERCEPTOR] ?? 0) + 2;
        this.showFloatingLabel(this.scale.width / 2, this.scale.height * .66, '+2 SM-3', '#b8fff0');
        this.updateHUD();
    }

    private showDoctrineBanner() {
        const { width } = this.scale;
        const banner = this.add.container(width / 2, 457).setDepth(80).setAlpha(0);
        banner.add(this.add.rectangle(0, 0, width - 100, 156, 0x0a2a18, 0.94).setStrokeStyle(4, 0x44ff88));
        banner.add(this.add.text(0, -47, 'GREEN CONTACTS ARE ALLIED', {
            fontSize: '34px', color: '#44ff88', fontStyle: 'bold'
        }).setOrigin(0.5));
        banner.add(this.add.text(0, -8, 'LET THEM PASS — SHOOTING THEM STARTS A HEARING', {
            fontSize: '28px', color: '#d6ffe8', fontStyle: 'bold'
        }).setOrigin(0.5));
        banner.add(this.add.text(0, 39, this.scenario.mode === 'strike'
            ? 'ZONE KILLS DAMAGE THE DEPOT · TWO ARM A SHIELD'
            : 'TWO KILLS INSIDE THE BAND BLOCK ONE BREACH', {
            fontSize: '24px', color: '#fff1b7', fontStyle: 'bold'
        }).setOrigin(0.5));
        this.tweens.add({
            targets: banner, alpha: 1, duration: 220, yoyo: true, hold: 2800,
            onComplete: () => banner.destroy()
        });
    }

    private togglePause() {
        if (this.isFinishingWave) return;
        if (this.paused) {
            this.resumeFromPause();
            return;
        }
        this.clearTouchAim();
        this.paused = true;
        this.physics.world.pause();
        if (this.spawnTimer) this.spawnTimer.paused = true;
        if (this.waveTimer) this.waveTimer.paused = true;
        this.pauseMenu = new PauseMenu(this, {
            title: 'COMBAT PAUSED',
            onResume: () => this.resumeFromPause(),
            onQuitToTitle: () => {
                currentRun.save();
                this.sound.stopAll();
                audioManager.stopMusic();
                this.scene.start('TitleScene');
            }
        });
    }

    private resumeFromPause() {
        this.paused = false;
        this.pauseMenu?.destroy();
        this.pauseMenu = undefined;
        this.physics.world.resume();
        if (this.spawnTimer) this.spawnTimer.paused = false;
        if (this.waveTimer) this.waveTimer.paused = false;
    }

    private finishWave(earlyExit = false) {
        if (this.isFinishingWave) return;
        this.isFinishingWave = true;
        if (earlyExit) this.combatSystem.recordEarlyExit();
        this.sound.stopAll();
        if (this.spawnTimer) this.spawnTimer.remove();
        if (this.waveTimer) this.waveTimer.remove();
        this.input.enabled = false;
        
        const { width, height } = this.scale;
        const stats = this.combatSystem.getStats();
        const breakdown = this.combatSystem.getGradeBreakdown();
        const grade = breakdown.grade;
        const profitMargin = (currentRun.activeDoctrine?.effect.profitMargin || 1.0) * mansionSystem.getBonuses().profitMultiplier;
        const combatProfit = (stats.taxpayerBurn * 0.15) * profitMargin;
        const gradeBonus = stats.endedEarly ? 0 : grade === 'S' ? 40_000_000 : grade === 'A' ? 20_000_000 : grade === 'B' ? 8_000_000 : 0;
        
        // Finalize stats to global run
        currentRun.combatMetrics.yearsPlayed++;
        currentRun.taxpayerBurn += stats.taxpayerBurn;
        currentRun.contractorProfit += combatProfit + stats.restraintBonus + gradeBonus;
        currentRun.reconcileMansions();
        currentRun.save();
        if (isDailyActive()) recordDailyCombat(stats, breakdown);
        else this.recordLeaderboardSnapshot();
        audioManager.playSynth('wave_complete');

        this.add.rectangle(0, 0, width, height, 0x000000, 0.78).setOrigin(0).setDepth(1000);
        this.add.text(width / 2, height / 2 - 280, isDailyActive() ? 'DAILY DEFENSE COMPLETE' : 'FISCAL YEAR CONCLUDED', {
            fontSize: '60px',
            color: '#00ffff',
            align: 'center',
            fontStyle: 'bold',
            stroke: '#000000',
            strokeThickness: 6
        }).setOrigin(0.5).setDepth(1001);

        const gradeColor = grade === 'S' || grade === 'A' ? '#a8ff93' : grade === 'B' ? '#ffd166' : '#ff765e';
        this.add.text(width / 2, height / 2 - 155, `GRADE ${grade}`, {
            fontSize: '96px', color: gradeColor, fontStyle: 'bold', stroke: '#000000', strokeThickness: 10
        }).setOrigin(0.5).setDepth(1001);

        this.add.text(width / 2, height / 2 + 20, [
            `BURN: ${this.formatCurrency(stats.taxpayerBurn)}`,
            `PROFIT: ${this.formatCurrency(combatProfit + stats.restraintBonus + gradeBonus)}`,
            `THREATS DOWN: ${stats.threatsDestroyed}  •  ALLIES SPARED: ${stats.friendliesSpared}`,
            stats.friendliesHit > 0 ? `FRIENDLY FIRE INCIDENTS: ${stats.friendliesHit}` : 'NO FRIENDLY FIRE — CONGRESS APPLAUDS',
            `BEST CHAIN: x${stats.comboPeak}`,
            ...breakdown.reasons
        ].join('\n'), {
            fontSize: '23px',
            color: '#ffffff',
            align: 'center',
            lineSpacing: 6
        }).setOrigin(0.5).setDepth(1001);

        let advanced = false;
        const proceed = () => {
            if (advanced) return;
            advanced = true;
            this.input.enabled = true;
            this.scene.start(isDailyActive() ? 'DailyPolicyScene' : 'ReadinessScene');
        };
        this.input.enabled = true;
        const contBtn = this.add.rectangle(width / 2, height / 2 + 275, 480, 86, 0x0b7a4a, 0.96)
            .setStrokeStyle(4, 0xa8ff93)
            .setDepth(1002)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => {
                audioManager.playSynth('ui_click');
                proceed();
            });
        contBtn.on('pointerover', () => contBtn.setStrokeStyle(6, 0xffffff));
        contBtn.on('pointerout', () => contBtn.setStrokeStyle(4, 0xa8ff93));
        this.add.text(width / 2, height / 2 + 275, isDailyActive() ? 'TO POLICY BRIEF →' : 'TO THEATER READINESS →', {
            fontSize: '30px', color: '#ffffff', fontStyle: 'bold'
        }).setOrigin(0.5).setDepth(1003);

        this.time.delayedCall(6500, proceed);
    }

    private triggerWaveSurge() {
        this.surgeTriggered = true;
        const { width } = this.scale;
        audioManager.playSynth('wave_surge');
        const alert = this.add.container(width / 2, 430).setDepth(85).setAlpha(0);
        alert.add(this.add.rectangle(0, 0, width - 110, 96, 0x3b0b0b, 0.94).setStrokeStyle(4, 0xff5a4f));
        alert.add(this.add.text(0, -18, 'FINAL 20 SECONDS • INCOMING SURGE', {
            fontSize: '32px', color: '#ff8577', fontStyle: 'bold'
        }).setOrigin(0.5));
        alert.add(this.add.text(0, 20, 'HIGH-SPEED CONTACTS DETECTED — HOLD THE LINE', {
            fontSize: '27px', color: '#ffe6a1', fontStyle: 'bold'
        }).setOrigin(0.5));
        this.tweens.add({
            targets: alert, alpha: 1, duration: 200, yoyo: true, hold: 2100,
            onComplete: () => alert.destroy()
        });
        // Spawn a dramatic surge salvo (one fast missile + a swarm)
        this.spawnThreat(ThreatType.MISSILE);
        this.time.delayedCall(900, () => {
            if (!this.isFinishingWave && !this.paused) this.spawnThreat(ThreatType.SWARM);
        });
    }

    private recordLeaderboardSnapshot(burn = currentRun.taxpayerBurn) {
        try {
            const scores = loadScores(localStorage);
            const entry = {
                seed: currentRun.campaignSeed,
                fiscalYear: currentRun.currentFY,
                mansions: currentRun.mansionsBuilt,
                burn: Math.round(burn)
            };
            const existingIdx = scores.findIndex((s) => s.seed === currentRun.campaignSeed);
            if (existingIdx >= 0) {
                if (entry.burn >= scores[existingIdx].burn) scores[existingIdx] = entry;
            } else if (entry.burn > 0) {
                scores.push(entry);
            }
            scores.sort((a, b) => b.burn - a.burn);
            localStorage.setItem(SCORE_KEY, JSON.stringify(scores.slice(0, 10)));
        } catch {
            // Storage unavailable — skip silently.
        }
    }

    private scheduleNextSpawn() {
        const baseSpawn = this.waveDirector.getNextSpawn(this.time.now);
        const freqMultiplier = currentRun.activeDoctrine?.effect.threatFrequency || 1.0;
        const adjustedDelay = Math.max(900, baseSpawn.delay / (freqMultiplier * this.scenario.spawnRate));

        this.spawnTimer = this.time.delayedCall(adjustedDelay, () => {
            this.spawnThreat(baseSpawn.type);
            this.scheduleNextSpawn();
        });
    }

    private createStrikeTarget(width: number) {
        const target = this.add.container(width / 2, 470).setDepth(4).setSize(300, 160).setInteractive({ useHandCursor: true });
        target.add(this.add.ellipse(0, 20, 286, 68, 0x24131c, .55));
        target.add(this.add.image(0, -7, 'base_desert').setDisplaySize(270, 128));
        target.add(this.add.rectangle(0, 68, 320, 40, 0x281820, .96));
        target.add(this.add.text(0, 68, this.scenario.strikeTarget ?? 'OBJECTIVE', {
            fontSize: '28px', color: '#ffe4b8', fontStyle: 'bold'
        }).setOrigin(.5));
        target.add(this.add.rectangle(0, 92, 320, 8, 0x472824));
        this.depotHealthBar = this.add.rectangle(-160, 92, 320, 8, 0xffbd71).setOrigin(0, .5);
        target.add(this.depotHealthBar);
        this.strikeTarget = target;
        target.on('pointerdown', () => this.damageDepot(10));
    }

    private damageDepot(amount: number) {
        const target = this.strikeTarget;
        if (!target || this.paused || this.isFinishingWave) return;
        audioManager.playSynth('strike_hit');
        this.strikeIntegrity = Math.max(0, this.strikeIntegrity - amount);
        this.depotHealthBar.width = 3.2 * this.strikeIntegrity;
        this.hudTexts.combo.setText(`OBJECTIVE INTEGRITY: ${this.strikeIntegrity}%`);
        this.cameras.main.flash(80, 255, 160, 80);
        if (this.strikeIntegrity === 0) {
            this.shieldCharge = SHIELD_COST;
            this.add.text(this.scale.width / 2, 570, 'OBJECTIVE NEUTRALIZED\nPROCUREMENT JUSTIFICATION SECURED', { fontSize: '34px', color: '#ffdf6b', fontStyle: 'bold', align: 'center' }).setOrigin(0.5).setDepth(10);
            target.destroy();
            this.strikeTarget = undefined;
        }
    }

    private spawnThreat(type: ThreatType) {
        // Allied contacts stay allied — scenario bias only remixes hostiles.
        if (type !== ThreatType.FRIENDLY && this.randomFloat() < 0.35) {
            type = this.randomPick(this.scenario.threatBias);
        }
        const config = THREAT_CONFIGS[type];
        if (type === ThreatType.SWARM) {
            this.spawnSwarm(config);
        } else {
            this.createThreat(config);
        }
    }

    private createThreat(config: ThreatConfig, x?: number, y?: number) {
        const posX = x ?? this.randomBetween(100, this.scale.width - 100);
        const posY = y ?? -50;
        
        const isMystery = config.type === ThreatType.MYSTERY;
        const isFriendly = !!config.friendly;
        const container = this.add.container(posX, posY).setDepth(1);
        const size = Math.max(116, config.radius * 5.8);
        const sprite = this.add.image(0, 0, CONTACT_TEXTURES[config.type]).setDisplaySize(size, size);
        container.add(sprite);

        if (isFriendly) {
            container.add(this.add.text(0, -size * 0.48, 'ALLY', {
                fontFamily: 'system-ui, sans-serif', fontSize: '27px', color: '#d7ffea',
                fontStyle: 'bold', backgroundColor: '#07352b', padding: { x: 10, y: 3 }
            }).setOrigin(0.5, 1));
        }

        if (config.type === ThreatType.DECOY) {
            this.tweens.add({
                targets: sprite,
                x: { from: -5, to: 5 },
                duration: 500,
                yoyo: true,
                repeat: -1
            });
        }
        
        if (isMystery) container.setAlpha(0.3);

        container.setData('config', config);
        const weaving = config.type === ThreatType.SCOOTER || config.type === ThreatType.MYSTERY || config.type === ThreatType.SWARM || isFriendly;
        if (weaving) {
            container.setData('motion', {
                originX: posX,
                phase: this.randomFloat() * Math.PI * 2,
                amplitude: config.type === ThreatType.SCOOTER ? 90 : isFriendly ? 55 : 45,
                frequency: config.type === ThreatType.SCOOTER ? 0.004 : 0.0025
            });
        }
        this.physics.add.existing(container);
        this.threats.add(container);
        
        const body = container.body as Phaser.Physics.Arcade.Body;
        body.setCircle(config.radius, -config.radius, -config.radius);
        body.setVelocityY(config.speed);

        if (isMystery) {
            this.time.delayedCall(2000, () => {
                if (container.active) {
                    container.setAlpha(1);
                    this.tweens.add({
                        targets: container,
                        alpha: { from: 0.5, to: 1 },
                        duration: 200,
                        yoyo: true,
                        repeat: 2
                    });
                }
            });
        }
    }

    private randomFloat() {
        return currentRun.nextRandom();
    }

    private randomBetween(min: number, max: number) {
        return Math.floor(min + this.randomFloat() * (max - min + 1));
    }

    private randomPick<T>(values: T[]): T {
        return values[Math.min(values.length - 1, Math.floor(this.randomFloat() * values.length))];
    }

    private setupHUD(width: number, _height: number) {
        const panel = this.add.graphics().setDepth(2);
        panel.fillStyle(0x05131e, 0.9);
        panel.fillRoundedRect(22, 24, width - 44, 340, 20);
        panel.fillStyle(this.scenario.baseColor, .95);
        panel.fillRect(22, 43, 6, 92);
        panel.fillRect(width - 28, 43, 6, 92);
        panel.fillStyle(0x06131f, 0.82);
        panel.fillRoundedRect(22, 24, width - 44, 146, 20);
        panel.lineStyle(2, 0x3b8095, 0.7);
        panel.strokeRoundedRect(22, 24, width - 44, 146, 20);
        panel.lineStyle(4, 0x20394b);
        panel.lineBetween(40, 156, width - 40, 156);

        const style = { fontFamily: 'system-ui, sans-serif', fontSize: '34px', color: '#e6f4fa', fontStyle: 'bold', stroke: '#031019', strokeThickness: 3 };
        this.hudTexts = {
            burn: this.add.text(42, 79, 'BURN: $0', style),
            mansions: this.add.text(42, 116, `MANSIONS: ${currentRun.mansionsBuilt}`, style),
            readiness: this.add.text(width - 42, 79, `READINESS: ${currentRun.globalReadiness}%`, style).setOrigin(1, 0),
            weapon: this.add.text(width / 2, 172, `${WEAPON_CONFIGS[this.currentWeapon].shortLabel} · ${WEAPON_CONFIGS[this.currentWeapon].role}`, style).setOrigin(0.5, 0),
            pressure: this.add.text(width - 42, 116, 'PRESSURE: 0', style).setOrigin(1, 0),
            ammo: this.add.text(width / 2, 216, 'AMMO: UNLIMITED', style).setOrigin(0.5, 0),
            combo: this.add.text(width / 2, 258, 'CHAIN READY', { ...style, color: '#ffd166' }).setOrigin(0.5, 0)
        };
        this.add.rectangle(width / 2, 290, 240, 6, 0x162936, 0.9).setDepth(3);
        this.chainBar = this.add.rectangle(width / 2 - 120, 290, 0, 6, 0xffd166)
            .setOrigin(0, 0.5).setDepth(4);
        this.reloadText = this.add.text(width / 2, 306, 'SYSTEM READY', { fontSize: '26px', color: '#9dff8e', fontStyle: 'bold' }).setOrigin(0.5);
        this.add.rectangle(width / 2, 323, 240, 8, 0x162936, 0.9).setDepth(3);
        this.reloadBarFill = this.add.rectangle(width / 2 - 120, 323, 240, 8, 0x9dff8e, 0.95).setOrigin(0, 0.5).setDepth(4);
        this.restraintText = this.add.text(width / 2, 346, 'RESTRAINT: 0 ALLIES SPARED', {
            fontSize: '26px', color: '#9effc2', fontStyle: 'bold'
        }).setOrigin(0.5);
        Object.values(this.hudTexts).forEach((text) => text.setDepth(3));
        this.reloadText.setDepth(3);
        this.restraintText.setDepth(3);
    }

    private setupWeaponButtons(width: number) {
        const weapons = currentRun.availableWeapons();
        if (!weapons.includes(this.currentWeapon) && weapons[0]) {
            this.currentWeapon = weapons[0];
        }
        const columns = Math.min(4, weapons.length);
        const rows = Math.ceil(weapons.length / columns);
        const cardWidth = (width - 76) / columns;
        const rowHeight = 130;
        const top = this.armoryBounds.top;
        this.add.rectangle(width / 2, this.armoryBounds.centerY, width - 46, rows * rowHeight + 8, 0x07131e, 0.98)
            .setStrokeStyle(2, 0x426c81).setDepth(8);

        weapons.forEach((type, index) => {
            const config = WEAPON_CONFIGS[type];
            const x = 38 + (index % columns + 0.5) * cardWidth;
            const y = top + (Math.floor(index / columns) + 0.5) * rowHeight;
            const button = this.add.rectangle(x, y, cardWidth - 12, rowHeight - 12, 0x162534)
                .setDepth(10).setInteractive({ useHandCursor: true })
                .on('pointerdown', () => this.setWeapon(type));
            this.add.image(x, y - 22, SHEETS.weaponIcons.key, config.iconFrame)
                .setDisplaySize(45, 45).setDepth(11);
            const label = this.add.text(x, y + 14, config.shortLabel, {
                fontFamily: 'system-ui, sans-serif', fontSize: '36px', color: '#ffffff', fontStyle: 'bold'
            }).setOrigin(0.5).setDepth(11);
            const ammo = this.add.text(x, y + 42, this.weaponCardAmmoLabel(type), {
                fontFamily: 'system-ui, sans-serif', fontSize: '29px', color: '#d6edf5'
            }).setOrigin(0.5).setDepth(11);
            this.weaponButtons.set(type, { button, label, ammo });
        });
        const controls = matchMedia('(pointer: coarse)').matches ? 'DRAG TO AIM  /  RELEASE TO FIRE' : 'CLICK TO FIRE  /  Q · E TO SWITCH';
        this.add.text(width / 2, top - 25, controls, {
            fontSize: '30px', color: '#d6edf5', fontStyle: 'bold', stroke: '#06131e', strokeThickness: 7
        }).setOrigin(0.5).setDepth(9);
        this.updateWeaponSelectionFeedback();
    }

    private setWeapon(type: WeaponType) {
        if (type === this.currentWeapon || this.paused || this.isFinishingWave) return;
        this.clearTouchAim();
        this.currentWeapon = type;
        audioManager.playSynth('ui_click', 1.1);
        this.hudTexts.weapon.setText(`${WEAPON_CONFIGS[this.currentWeapon].shortLabel} · ${WEAPON_CONFIGS[this.currentWeapon].role}`);
        this.updateWeaponSelectionFeedback();
        this.updateHUD();
        this.redrawRangeRing();
    }

    private weaponCardAmmoLabel(type: WeaponType) {
        const doctrineUnlimited = currentRun.activeDoctrine?.effect.ammoCapacity !== undefined;
        const ammo = weaponAmmoLabel(type, currentRun.theaters.active.inventory[type] ?? 0, doctrineUnlimited);
        return ammo.startsWith('UNLIMITED') ? `${WEAPON_CONFIGS[type].role} · ∞` : `${WEAPON_CONFIGS[type].role} · ${ammo}`;
    }

    private cycleWeapon(direction: 1 | -1) {
        if (this.paused || this.isFinishingWave) return;
        const next = adjacentWeapon(currentRun.availableWeapons(), this.currentWeapon, direction);
        if (next) this.setWeapon(next);
    }

    private updateWeaponSelectionFeedback() {
        this.weaponButtons.forEach((visual, type) => {
            const selected = type === this.currentWeapon;
            visual.button.setFillStyle(selected ? 0x126a87 : 0x333333, selected ? 1 : 0.96);
            visual.button.setStrokeStyle(selected ? 5 : 3, selected ? WEAPON_CONFIGS[type].color : 0x5c6770);
            visual.label.setColor(selected ? '#7df4ff' : '#ffffff');
        });
    }

    private trackAim(pointer: Phaser.Input.Pointer) {
        this.pointerPos = { x: pointer.x, y: pointer.y, active: true };
    }

    private clearTouchAim() {
        if (this.touchAim) this.pointerPos.active = false;
        this.touchAim = undefined;
    }

    private canTarget(pointer: Phaser.Input.Pointer) {
        return !this.paused && !this.isFinishingWave && pointer.y >= 290 && pointer.y < this.scale.height
            && pointer.x >= 0 && pointer.x < this.scale.width && !this.armoryBounds.contains(pointer.x, pointer.y);
    }

    private handleInput(pointer: Phaser.Input.Pointer) {
        if (!this.canTarget(pointer)) return;

        const now = this.time.now;
        const config = WEAPON_CONFIGS[this.currentWeapon];

        if (!isTargetInWeaponRange(this.currentWeapon, this.playerBase.x, this.playerBase.y, pointer.x, pointer.y)) {
            this.showFloatingLabel(pointer.x, Math.max(390, pointer.y - 65), `OUT OF RANGE • ${weaponRangeLabel(this.currentWeapon)}`, '#ff9a76');
            return;
        }

        if (now < (this.readyAt.get(this.currentWeapon) ?? 0)) return;

        // Check ammo for limited munitions
        if (WEAPON_CONFIGS[this.currentWeapon].limitedAmmo) {
            const doctrineAmmo = currentRun.activeDoctrine?.effect.ammoCapacity;
            if (doctrineAmmo === undefined) {
                const theater = currentRun.theaters['active'];
                if ((theater.inventory[this.currentWeapon] || 0) <= 0) {
                    this.showOutOfAmmo();
                    return;
                }
                theater.inventory[this.currentWeapon]--;
            }
        }

        this.readyAt.set(this.currentWeapon, now + config.reloadTime);
        this.combatSystem.recordWeaponFire(this.currentWeapon);

        if (this.currentWeapon === WeaponType.INTERCEPTOR || this.currentWeapon === WeaponType.INTERCEPTOR_BLOCK_II) {
            this.fireInterceptor(pointer.x, pointer.y, config);
        } else if (this.currentWeapon === WeaponType.GUN) {
            this.fireGun(pointer.x, pointer.y, config);
        } else if (this.currentWeapon === WeaponType.JAMMER) {
            this.fireJammer(pointer.x, pointer.y, config);
        } else if (this.currentWeapon === WeaponType.HYDRA) {
            this.fireHydra(pointer.x, pointer.y, config);
        } else if (this.currentWeapon === WeaponType.RAILGUN) {
            this.fireRailgun(pointer.x, pointer.y, config);
        } else if (this.currentWeapon === WeaponType.SEEKER) {
            this.fireSeekerSwarm(pointer.x, pointer.y, config);
        }

        this.updateHUD();
    }

    private fireInterceptor(targetX: number, targetY: number, config: any) {
        audioManager.play('interceptor_fire');
        this.flashMuzzle(config.color);
        const startX = this.playerBase.x;
        const startY = this.playerBase.y;

        const container = this.add.container(startX, startY);
        
        const isBlockII = config.name === WeaponType.INTERCEPTOR_BLOCK_II || config.name.includes('SM-6');
        const spriteKey = isBlockII ? 'interceptor_sm6' : 'interceptor_sm3';
        
        const sprite = this.add.sprite(0, 0, spriteKey);
        sprite.setDisplaySize(40, 80);
        container.add(sprite);

        // Keep Arcade Physics for the projectile body, but steer its position along
        // a curved, fast flight path so every launch has a little personality.
        const speed = isBlockII ? 2100 : 1800;
        const distance = Phaser.Math.Distance.Between(startX, startY, targetX, targetY);
        const duration = Math.max(120, (distance / speed) * 1000);
        const arc = Phaser.Math.Clamp((targetX - startX) * 0.22, -180, 180);
        const radiusMult = currentRun.activeDoctrine?.effect.explosionRadius ?? 1;
        container.setData('trajectory', {
            start: { x: startX, y: startY },
            control: getArcControlPoint({ x: startX, y: startY }, { x: targetX, y: targetY }, arc),
            target: { x: targetX, y: targetY },
            elapsed: 0,
            duration,
            radius: config.radius * radiusMult,
            weaponName: config.name
        });
        this.interceptorShots.add(container);
    }


    private fireGun(targetX: number, targetY: number, config: { range: number; radius: number; color: number }) {
        audioManager.playSynth('vulcan', 0.92 + Math.random() * 0.16);
        this.flashMuzzle(config.color, 0.5);
        const { x, y } = this.playerBase;
        const angle = Phaser.Math.Angle.Between(x, y, targetX, targetY);
        const endX = x + Math.cos(angle) * config.range;
        const endY = y + Math.sin(angle) * config.range;
        const target = this.threats.getChildren()
            .filter((threat): threat is Phaser.GameObjects.Container => threat.active)
            .filter((threat) => this.distanceToSegment(threat.x, threat.y, x, y, endX, endY) <= config.radius)
            .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
        const tracer = this.add.graphics().setDepth(16);
        tracer.lineStyle(8, config.color, 0.85);
        tracer.lineBetween(x, y, target?.x ?? endX, target?.y ?? endY);
        this.tweens.add({ targets: tracer, alpha: 0, duration: 110, onComplete: () => tracer.destroy() });
        if (target) this.destroyThreat(target, WeaponType.GUN);
    }

    private fireJammer(targetX: number, targetY: number, config: any) {
        audioManager.playSynth('jammer');
        this.flashMuzzle(0x00ffff, 0.7);
        const container = this.add.container(targetX, targetY);
        const graphics = this.add.graphics();
        const radiusMult = currentRun.activeDoctrine?.effect.explosionRadius ?? 1;
        const jamRadius = config.radius * radiusMult;
        
        graphics.fillStyle(config.color, 0.10);
        graphics.fillCircle(0, 0, jamRadius);
        graphics.lineStyle(4, config.color, 0.85);
        graphics.strokeCircle(0, 0, jamRadius);
        graphics.lineStyle(2, config.color, 0.4);
        graphics.strokeCircle(0, 0, jamRadius - 12);
        container.setDepth(14);

        const sweep = () => {
            for (const threat of hostileThreatsNear(this.threats, targetX, targetY)) {
                if (Math.hypot(threat.x - targetX, threat.y - targetY) > jamRadius) break;
                if (threat.getData('jammed')) continue;
                const body = threat.body as Phaser.Physics.Arcade.Body;
                body.setVelocityY(body.velocity.y * 0.18);
                threat.setAlpha(0.55);
                threat.setData('jammed', true);
                this.time.delayedCall(280, () => {
                    if (threat.active) this.destroyThreat(threat, WeaponType.JAMMER);
                });
            }
        };
        sweep();
        this.time.addEvent({ delay: 150, repeat: 7, callback: sweep });
        this.tweens.add({ targets: container, alpha: 0, delay: 950, duration: 350,
            onComplete: () => container.destroy() });
    }

    /** Cluster MIRV: flies toward aim, then splits into a fixed spread. */
    private fireHydra(targetX: number, targetY: number, config: { radius: number; color: number; name: string }) {
        audioManager.play('interceptor_fire');
        const startX = this.playerBase.x;
        const startY = this.playerBase.y;
        const container = this.add.container(startX, startY);
        const sprite = this.add.image(0, 0, 'proj_hydra_missile').setDisplaySize(48, 72);
        container.add(sprite);
        const data: SeekerShotData = {
            mode: 'seek',
            weapon: WeaponType.HYDRA,
            speed: 900,
            radius: config.radius,
            life: 3200,
            turnRate: 2.2,
            aimX: targetX,
            aimY: targetY,
            isCluster: true,
            splitAt: 0.58,
            splitDone: false
        };
        container.setData('seek', data);
        container.setRotation(Phaser.Math.Angle.Between(startX, startY, targetX, targetY) + Math.PI / 2);
        this.seekerShots.add(container);
        this.showFloatingLabel(startX, startY - 80, 'HYDRA LOFT', '#ff8855');
    }

    private splitHydra(parent: Phaser.GameObjects.Container, data: SeekerShotData) {
        const radiusMult = currentRun.activeDoctrine?.effect.explosionRadius ?? 1;
        for (let i = -1; i <= 1; i++) {
            const sub = this.add.container(parent.x, parent.y);
            const sprite = this.add.image(0, 0, 'proj_hydra_sub').setDisplaySize(36, 48);
            sub.add(sprite);
            const aimX = Phaser.Math.Clamp((data.aimX ?? parent.x) + i * 185, 40, this.scale.width - 40);
            const aimY = data.aimY ?? parent.y - 200;
            const subData: SeekerShotData = {
                mode: 'seek',
                weapon: WeaponType.HYDRA,
                speed: 1100 + i * 40,
                radius: data.radius * 0.7 * radiusMult,
                life: 2800,
                turnRate: 5.5,
                aimX,
                aimY
            };
            sub.setData('seek', subData);
            sub.setRotation(Phaser.Math.Angle.Between(parent.x, parent.y, aimX, aimY) + Math.PI / 2);
            this.seekerShots.add(sub);
        }
        this.showFloatingLabel(parent.x, parent.y, 'MIRV SPLIT', '#ffd166');
        audioManager.playSynth('hydra_split');
        this.particles.emitParticleAt(parent.x, parent.y, 24);
        parent.destroy();
        this.seekerShots.delete(parent);
    }

    /** Piercing rail slug — hits every threat along the aim line. */
    private fireRailgun(targetX: number, targetY: number, config: { radius: number; color: number; range: number }) {
        audioManager.playSynth('railgun');
        this.flashMuzzle(0x9fe8ff, 1.15);
        const startX = this.playerBase.x;
        const startY = this.playerBase.y;
        const angle = Phaser.Math.Angle.Between(startX, startY, targetX, targetY);
        const endX = startX + Math.cos(angle) * config.range;
        const endY = startY + Math.sin(angle) * config.range;

        const beam = this.add.graphics().setDepth(35);
        beam.lineStyle(10, 0x9fe8ff, 0.95);
        beam.lineBetween(startX, startY, endX, endY);
        beam.lineStyle(3, 0xffffff, 0.9);
        beam.lineBetween(startX, startY, endX, endY);
        this.tweens.add({ targets: beam, alpha: 0, duration: 220, onComplete: () => beam.destroy() });

        const slug = this.add.image(startX, startY, 'proj_railgun_slug')
            .setDisplaySize(28, 64)
            .setRotation(angle + Math.PI / 2)
            .setDepth(36);
        this.tweens.add({
            targets: slug, x: endX, y: endY, duration: 180, ease: 'Cubic.easeOut',
            onComplete: () => slug.destroy()
        });

        const hitWidth = config.radius;
        this.threats.getChildren().slice().forEach((threat: any) => {
            if (!threat.active) return;
            const dist = this.distanceToSegment(threat.x, threat.y, startX, startY, endX, endY);
            if (dist <= hitWidth) this.destroyThreat(threat, WeaponType.RAILGUN);
        });
        this.showFloatingLabel(targetX, targetY - 40, 'RAIL THROUGH', '#9fe8ff');
    }

    private distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const lenSq = dx * dx + dy * dy || 1;
        let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
        t = Phaser.Math.Clamp(t, 0, 1);
        const sx = x1 + t * dx;
        const sy = y1 + t * dy;
        return Phaser.Math.Distance.Between(px, py, sx, sy);
    }

    /** Independent heat-seeking micro-drone swarm. */
    private fireSeekerSwarm(targetX: number, targetY: number, config: { radius: number }) {
        audioManager.playSynth('seeker_launch');
        this.flashMuzzle(0x44ffcc, 0.85);
        const startX = this.playerBase.x;
        const startY = this.playerBase.y;
        const targets = pickDistinctTargets(this.threats, targetX, targetY, 5);
        const radiusMult = currentRun.activeDoctrine?.effect.explosionRadius ?? 1;
        const swarmCount = 5;
        for (let i = 0; i < swarmCount; i++) {
            const drone = this.add.container(startX + (i - 2) * 18, startY - 10);
            const sprite = this.add.image(0, 0, 'proj_seeker_drone').setDisplaySize(40, 40);
            drone.add(sprite);
            const target = targets[i % Math.max(1, targets.length)] ?? targets[0];
            const data: SeekerShotData = {
                mode: 'seek',
                weapon: WeaponType.SEEKER,
                speed: 780 + i * 55,
                radius: config.radius * radiusMult,
                life: 4200,
                turnRate: 6.2,
                target,
                aimX: target?.x ?? targetX + (i - 2) * 70,
                aimY: target?.y ?? targetY
            };
            drone.setData('seek', data);
            this.seekerShots.add(drone);
        }
        this.showFloatingLabel(startX, startY - 90, 'SEEKER SWARM', '#44ffcc');
    }

    private updateSeekerShots(delta: number) {
        const doomed: Phaser.GameObjects.Container[] = [];
        this.seekerShots.forEach((shot) => {
            if (!shot.active) {
                doomed.push(shot);
                return;
            }
            const data = shot.getData('seek') as SeekerShotData | undefined;
            if (!data) {
                doomed.push(shot);
                return;
            }

            if (data.isCluster && !data.splitDone) {
                // Fly toward aim; split mid-course into a spread.
                const aimX = data.aimX ?? shot.x;
                const aimY = data.aimY ?? shot.y;
                const startDist = Phaser.Math.Distance.Between(this.playerBase.x, this.playerBase.y, aimX, aimY);
                const traveled = Phaser.Math.Distance.Between(this.playerBase.x, this.playerBase.y, shot.x, shot.y);
                const progress = startDist > 1 ? traveled / startDist : 1;
                const detonate = steerSeeker(shot, data, delta);
                if (progress >= (data.splitAt ?? 0.4) || detonate) {
                    data.splitDone = true;
                    this.splitHydra(shot, data);
                    return;
                }
                return;
            }

            // Retarget if current target died.
            if (data.weapon === WeaponType.SEEKER && !data.target?.active) {
                const next = hostileThreatsNear(this.threats, shot.x, shot.y)[0];
                data.target = next;
                if (next) {
                    data.aimX = next.x;
                    data.aimY = next.y;
                }
            }

            const boomAt = steerSeeker(shot, data, delta);
            if (boomAt) {
                doomed.push(shot);
                this.detonate(shot, boomAt.x, boomAt.y, data.radius, WEAPON_CONFIGS[data.weapon].name, data.weapon);
            }
        });
        doomed.forEach((shot) => this.seekerShots.delete(shot));
    }

    private detonate(interceptor: Phaser.GameObjects.GameObject, x: number, y: number, radius: number, weaponName: string, weaponOverride?: WeaponType) {
        interceptor.destroy();

        const isBlockII = weaponName === WeaponType.INTERCEPTOR_BLOCK_II || weaponName.includes('SM-6') || weaponName.includes('BLOCK II');
        const weaponType = weaponOverride ?? (isBlockII ? WeaponType.INTERCEPTOR_BLOCK_II : WeaponType.INTERCEPTOR);
        const color = WEAPON_CONFIGS[weaponType].color;
        const impactSize = Math.max(110, radius * 1.45);

        // Painted explosion spritesheet instead of a flat circle flash.
        const boom = this.add.sprite(x, y, SHEETS.explosion.key, 0)
            .setDisplaySize(impactSize, impactSize)
            .setDepth(40)
            .setTint(color)
            .setAlpha(0.8);
        boom.play('anim_explosion');
        boom.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => boom.destroy());

        // Crisp expanding shockwave ring
        const shockwave = this.add.circle(x, y, Math.max(14, radius * 0.14), 0x000000, 0)
            .setStrokeStyle(isBlockII ? 7 : 4, color, 0.9)
            .setDepth(41);
        this.tweens.add({
            targets: shockwave,
            scale: Math.max(2.5, radius / Math.max(14, radius * 0.14)),
            alpha: 0,
            duration: isBlockII ? 420 : 280,
            ease: 'Cubic.Out',
            onComplete: () => shockwave.destroy()
        });

        const flash = this.add.circle(x, y, radius * 0.12, color, 0.65).setDepth(39);
        this.tweens.add({
            targets: flash,
            alpha: 0,
            scale: 2.4,
            duration: 120,
            onComplete: () => flash.destroy()
        });

        // Keep a soft color wash under the sheet for readability on busy backgrounds.
        const explosion = this.add.circle(x, y, 10, color, 0.18).setDepth(38);
        
        // Hit Stop effect
        const stopDuration = isBlockII ? 75 : 35;
        this.physics.world.pause();
        this.hitStopUntil = Math.max(this.hitStopUntil, this.time.now + stopDuration);
        if (!this.hitStopTimer) {
            this.hitStopTimer = this.time.delayedCall(stopDuration, () => {
                this.hitStopTimer = undefined;
                if (this.time.now >= this.hitStopUntil) this.physics.world.resume();
                else this.hitStopTimer = this.time.delayedCall(this.hitStopUntil - this.time.now, () => {
                    this.hitStopTimer = undefined;
                    this.physics.world.resume();
                });
            });
        }
        this.pendingShake = Math.min(0.012, this.pendingShake + (isBlockII ? 0.009 : 0.004));
        this.pendingShakeDuration = Math.max(this.pendingShakeDuration, isBlockII ? 400 : 200);
        if (!this.shakeFlushScheduled) {
            this.shakeFlushScheduled = true;
            this.time.delayedCall(0, () => {
                if (gameSettings.screenShake) {
                    this.cameras.main.shake(this.pendingShakeDuration, this.pendingShake);
                }
                this.pendingShake = 0;
                this.pendingShakeDuration = 0;
                this.shakeFlushScheduled = false;
            });
        }
        this.particles.emitParticleAt(x, y, isBlockII ? 52 : 20);

        this.tweens.add({
            targets: explosion,
            radius: radius,
            alpha: 0,
            duration: isBlockII ? 800 : 600,
            onComplete: () => explosion.destroy()
        });

        this.threats.getChildren().slice().forEach((threat: any) => {
            const dist = Phaser.Math.Distance.Between(x, y, threat.x, threat.y);
            if (dist < radius) {
                this.destroyThreat(threat, weaponType);
            }
        });
    }

    private destroyThreat(threat: any, weapon: WeaponType) {
        if (!threat.active) return;
        const now = this.time.now;
        if (now - this.lastExplosionSoundAt > 80) {
            audioManager.play('threat_explode');
            this.lastExplosionSoundAt = now;
            this.explosionSoundsThisBurst = 1;
        } else if (this.explosionSoundsThisBurst < 3) {
            audioManager.play('threat_explode', { volume: 0.55 });
            this.explosionSoundsThisBurst++;
        }
        const threatConfig = threat.getData('config') as ThreatConfig;

        if (threatConfig.friendly) {
            this.handleFriendlyFire(threat, weapon);
            return;
        }

        const sectorY = sectorCenterY(this.scenario, threat.x / this.scale.width, this.scale.height, this.sectorSeconds);
        if (Math.abs(threat.y - sectorY) <= SECTOR_HALF_HEIGHT) {
            const previous = this.shieldCharge;
            this.shieldCharge = Math.min(SHIELD_COST, previous + 1);
            if (this.strikeTarget) this.damageDepot(25);
            if (previous < SHIELD_COST) {
                this.showFloatingLabel(this.scale.width / 2, sectorY + 125,
                    this.shieldCharge === SHIELD_COST ? 'SHIELD ARMED' : 'SHIELD +1', '#c4ffed');
            }
        }
        const ratio = this.combatSystem.recordThreatDestroyed(threatConfig.type, weapon);
        currentRun.combatMetrics.threatsDefeated++;

        this.combo = this.time.now <= this.comboExpiresAt ? this.combo + 1 : 1;
        this.comboExpiresAt = this.time.now + 2200;
        this.combatSystem.noteCombo(this.combo);
        this.grantComboMilestoneReward();

        if (weapon === WeaponType.GUN && threatConfig.type === ThreatType.MISSILE) {
            this.showFloatingLabel(threat.x, threat.y, 'EFFICIENT KILL\nBUDGET APPROVES', '#a8ff93');
        } else if (weapon === WeaponType.HYDRA) {
            this.showFloatingLabel(threat.x, threat.y, 'MIRV LOCK', '#ff8855');
        } else if (weapon === WeaponType.RAILGUN) {
            this.showFloatingLabel(threat.x, threat.y, 'PIERCED', '#9fe8ff');
        } else if (weapon === WeaponType.SEEKER) {
            this.showFloatingLabel(threat.x, threat.y, 'SWARM HIT', '#44ffcc');
        } else if (weapon === WeaponType.INTERCEPTOR || weapon === WeaponType.INTERCEPTOR_BLOCK_II) {
            this.showOvermatchPopup(threat.x, threat.y, ratio, weapon);
        }

        threat.destroy();
        this.updateHUD();
    }

    private handleFriendlyFire(threat: Phaser.GameObjects.Container, weapon: WeaponType) {
        this.combatSystem.recordThreatDestroyed(ThreatType.FRIENDLY, weapon);
        currentRun.combatMetrics.alliedContactsHit++;
        this.combo = 0;
        this.comboExpiresAt = 0;

        const activeTheater = currentRun.theaters.active;
        activeTheater.readiness = Math.max(0, activeTheater.readiness - 12);
        currentRun.updateGlobalReadiness();
        this.combatSystem.recordReadinessLoss(12);

        this.cameras.main.flash(220, 255, 40, 40);
        audioManager.playSynth('friendly_fire');
        this.showFloatingLabel(threat.x, threat.y, 'FRIENDLY FIRE\nCONGRESS NOTIFIED', '#ff765e');
        this.showAuditCallout();
        threat.destroy();
        this.updateHUD();
        if (currentRun.globalReadiness === 0) this.gameOver();
    }

    private spareFriendly(threat: Phaser.GameObjects.Container) {
        this.combatSystem.recordFriendlySpared();
        currentRun.combatMetrics.alliedContactsSpared++;
        audioManager.playSynth('ally_spared');
        const activeTheater = currentRun.theaters.active;
        activeTheater.readiness = Math.min(100, activeTheater.readiness + 3);
        currentRun.updateGlobalReadiness();
        this.showFloatingLabel(threat.x, threat.y - 20, 'RESTRAINT BONUS\n+ALLIANCE CREDIT', '#44ff88');
        threat.destroy();
        this.updateHUD();
    }

    private grantComboMilestoneReward() {
        if (this.combo === 0 || this.combo % 5 !== 0) return;
        const theater = currentRun.theaters.active;
        theater.inventory[WeaponType.INTERCEPTOR] = (theater.inventory[WeaponType.INTERCEPTOR] || 0) + 1;
        audioManager.playSynth('combo_up', Math.min(1.6, 1 + this.combo * 0.04));
        this.showFloatingLabel(this.scale.width / 2, 480, `CHAIN ×${this.combo}\n+1 SM-3 ROUND`, '#ffd166');
    }

    private showFloatingLabel(x: number, y: number, text: string, color: string) {
        const label = this.add.text(x, y, text, {
            fontSize: '34px', color, fontStyle: 'bold', align: 'center',
            stroke: '#000000', strokeThickness: 7
        }).setOrigin(0.5).setDepth(120);
        this.tweens.add({
            targets: label, y: y - 120, alpha: 0, duration: 1100,
            onComplete: () => label.destroy()
        });
    }

    private showAuditCallout() {
        const { width, height } = this.scale;
        const card = this.add.container(0, height - 435).setDepth(50);
        const panel = this.add.rectangle(width / 2, 0, width - 90, 128, 0x2a0d0d, 0.94).setStrokeStyle(3, 0xff765e);
        const portrait = this.add.image(104, 58, CHARACTERS.audit.portraitKey).setDisplaySize(106, 158).setOrigin(0.5, 1);
        const detail = this.add.text(178, -43, 'AVERY AUDIT — FRIENDLY FIRE INCIDENT', {
            fontSize: '26px', color: '#ff9b9b', fontStyle: 'bold'
        });
        const line = this.add.text(178, -5, `“${characterLine('audit', 'combat')}”`, {
            fontSize: '24px', color: '#ffd0d0', wordWrap: { width: width - 275 }
        });
        card.add([panel, portrait, detail, line]);
        card.setAlpha(0);
        this.tweens.add({
            targets: card, alpha: 1, y: height - 455, duration: 160, yoyo: true, hold: 1900,
            onComplete: () => card.destroy()
        });
    }

    private showOvermatchPopup(x: number, y: number, ratio: number, _weapon: WeaponType) {
        let label = 'OVERMATCH';
        let color = '#ffff00';
        let scale = 1;

        let particleCount = 5;

        if (ratio > 100000) {
            label = 'FISCAL DOMINANCE';
            color = '#ff00ff';
            scale = 1.5;
            particleCount = 20;
        } else if (ratio > 50000) {
            label = 'CONTRACT INFLATED';
            color = '#00ffff';
            scale = 1.3;
            particleCount = 15;
        } else if (ratio > 10000) {
            label = 'FREEDOM DELIVERY';
            color = '#ff4400';
            scale = 1.2;
            particleCount = 10;
        } else if (ratio > 1000) {
            label = 'EXCESSIVE FORCE';
            color = '#ffff00';
            scale = 1.1;
        }
        
        const container = this.popupPool.find((candidate) => !candidate.active) ?? this.popupPool[0];
        this.tweens.killTweensOf(container);
        const text = container.list[1] as Phaser.GameObjects.Text;
        text.setText(`${label}\n${ratio.toLocaleString()}x COST RATIO`).setColor(color);
        container.setPosition(x, y).setScale(0).setAlpha(1).setVisible(true).setActive(true);

        container.setScale(0);
        container.setDepth(100);

        this.tweens.add({
            targets: container,
            scale: scale,
            y: y - 100,
            duration: 300,
            ease: 'Back.out'
        });

        this.tweens.add({
            targets: container,
            alpha: 0,
            y: y - 250,
            delay: 1500,
            duration: 500,
            onComplete: () => container.setVisible(false).setActive(false)
        });

        // Add some money particles? (Optional but fits the satire)
        this.showMoneyParticles(x, y, particleCount);
    }

    private showMoneyParticles(x: number, y: number, count: number = 5) {
        for (let i = 0; i < Math.min(count, this.moneyPool.length); i++) {
            const money = this.moneyPool.find((candidate) => !candidate.active);
            if (!money) break;
            money.setPosition(x, y).setScale(0.2).setAlpha(1).setVisible(true).setActive(true).setRotation(Phaser.Math.FloatBetween(-0.3, 0.3));
            this.tweens.add({
                targets: money,
                x: x + Phaser.Math.Between(-150, 150),
                y: y + Phaser.Math.Between(-150, 150),
                alpha: 0,
                duration: 1200,
                ease: 'Power1',
                onComplete: () => money.setVisible(false).setActive(false)
            });
        }
    }

    private showOutOfAmmo() {
        audioManager.playSynth('out_of_ammo');
        const text = this.add.text(this.scale.width / 2, this.scale.height / 2, 'OUT OF AMMO!\nCHECK LOGISTICS', {
            fontSize: '64px',
            color: '#ff0000',
            align: 'center',
            fontStyle: 'bold'
        }).setOrigin(0.5);

        this.tweens.add({
            targets: text,
            alpha: 0,
            duration: 1000,
            onComplete: () => text.destroy()
        });
    }

    private spawnSwarm(config: ThreatConfig) {
        const centerX = this.randomBetween(100, this.scale.width - 100);
        for (let i = 0; i < 5; i++) {
            const x = centerX + this.randomBetween(-50, 50);
            const y = -50 - this.randomBetween(0, 100);
            this.createThreat(config, x, y);
        }
    }

    private updateHUD() {
        const stats = this.combatSystem.getStats();
        this.weaponButtons.forEach(({ ammo }, type) => ammo.setText(this.weaponCardAmmoLabel(type)));
        this.hudTexts.burn.setText(`BURN: ${this.formatCurrency(stats.taxpayerBurn)}`);
        this.hudTexts.mansions.setText(`MANSIONS: ${currentRun.mansionsBuilt}`);
        this.hudTexts.readiness.setText(`READINESS: ${currentRun.globalReadiness}%`);
        
        const pressure = Math.floor(stats.procurementPressure);
        this.hudTexts.pressure.setText(`PRESSURE: ${pressure}`);
        this.hudTexts.combo.setText(this.scenario.mode === 'strike'
            ? `OBJECTIVE INTEGRITY: ${this.strikeIntegrity}%`
            : this.combo > 0 ? `CHAIN ×${this.combo}` : 'CHAIN READY');
        this.hudTexts.combo.setColor(this.combo > 1 ? '#ffdf6b' : '#ffd166');
        this.restraintText.setText(`RESTRAINT: ${stats.friendliesSpared} SPARED  •  FF: ${stats.friendliesHit}`);
        this.restraintText.setColor(stats.friendliesHit > 0 ? '#ff765e' : '#44ff88');
        
        // Pressure warning effect
        if (pressure > 100) {
            this.hudTexts.pressure.setColor('#ff9c82');
            if (!this.isShaking && gameSettings.screenShake) {
                this.isShaking = true;
                this.cameras.main.shake(2000, 0.005, false, (_camera: any, progress: number) => {
                    if (progress === 1) {
                        this.isShaking = false;
                    }
                });
            }
            if (pressure > 150 && this.hudTexts.pressure.scale === 1) {
                this.tweens.add({
                    targets: this.hudTexts.pressure,
                    scale: 1.1,
                    duration: 200,
                    yoyo: true,
                    repeat: -1
                });
            }
        } else {
            this.hudTexts.pressure.setColor('#ffffff');
            this.tweens.killTweensOf(this.hudTexts.pressure);
            this.hudTexts.pressure.setScale(1);
        }
        
        if (WEAPON_CONFIGS[this.currentWeapon].limitedAmmo) {
            const doctrineAmmo = currentRun.activeDoctrine?.effect.ammoCapacity;
            if (doctrineAmmo !== undefined) {
                this.hudTexts.ammo.setText(`AMMO: ${weaponAmmoLabel(this.currentWeapon, 0, true)}`);
                this.hudTexts.ammo.setColor('#00ffff');
            } else {
                const ammo = currentRun.theaters['active'].inventory[this.currentWeapon] || 0;
                this.hudTexts.ammo.setText(`AMMO: ${weaponAmmoLabel(this.currentWeapon, ammo, false)}`);
                if (ammo <= 5) this.hudTexts.ammo.setColor('#ffaa00');
                else this.hudTexts.ammo.setColor('#ffffff');
            }
        } else {
            this.hudTexts.ammo.setText(`AMMO: ${weaponAmmoLabel(this.currentWeapon, 0, false)}`);
            this.hudTexts.ammo.setColor('#ffffff');
        }
    }

    private formatCurrency(value: number): string {
        if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
        if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
        return `$${value.toLocaleString()}`;
    }

    private flashMuzzle(color: number, intensity = 1) {
        const flash = this.add.circle(this.playerBase.x, this.playerBase.y - 48, 28 * intensity, color, 0.72)
            .setDepth(25)
            .setBlendMode(Phaser.BlendModes.ADD);
        this.tweens.add({
            targets: flash,
            scale: 2.2,
            alpha: 0,
            duration: 140,
            ease: 'Cubic.Out',
            onComplete: () => flash.destroy()
        });
    }

    private redrawRangeRing() {
        if (!this.rangeGraphics) return;
        this.rangeGraphics.clear();
        if (!gameSettings.rangeOverlay) return;
        const config = WEAPON_CONFIGS[this.currentWeapon];
        if (config.range >= 1800) return;
        const cx = this.playerBase.x;
        const cy = this.playerBase.y;
        this.rangeGraphics.lineStyle(3, config.color, 0.34);
        this.rangeGraphics.strokeCircle(cx, cy, config.range);
        this.rangeGraphics.fillStyle(config.color, 0.045);
        this.rangeGraphics.fillCircle(cx, cy, config.range);
    }

    private updateReticle() {
        if (!this.reticleGraphics) return;
        this.reticleGraphics.clear();
        this.reticleWarning.setVisible(false);
        if (!gameSettings.rangeOverlay || !this.pointerPos.active || this.isFinishingWave) return;
        const { x, y } = this.pointerPos;
        if (y < 290 || this.armoryBounds.contains(x, y)) return;

        const config = WEAPON_CONFIGS[this.currentWeapon];
        const inRange = isTargetInWeaponRange(this.currentWeapon, this.playerBase.x, this.playerBase.y, x, y);
        const radiusMult = currentRun.activeDoctrine?.effect.explosionRadius ?? 1;
        const lineShot = config.behavior === 'gun' || config.behavior === 'railgun';
        const hydra = config.behavior === 'hydra_split';
        const blastRadius = lineShot ? config.radius : config.radius * radiusMult * (hydra ? 0.7 : 1);
        const impactXs = hydra
            ? [-185, 0, 185].map((offset) => Phaser.Math.Clamp(x + offset, 40, this.scale.width - 40))
            : [x];
        const { x: startX, y: startY } = this.playerBase;
        const angle = Phaser.Math.Angle.Between(startX, startY, x, y);
        const endX = startX + Math.cos(angle) * config.range;
        const endY = startY + Math.sin(angle) * config.range;

        let allyInBlast = false;
        if (config.behavior !== 'jammer') {
            for (const obj of this.threats.getChildren()) {
                const t = obj as Phaser.GameObjects.Container;
                if (!t.active) continue;
                const tc = t.getData('config') as ThreatConfig | undefined;
                const distance = lineShot
                    ? this.distanceToSegment(t.x, t.y, startX, startY, endX, endY)
                    : Math.min(...impactXs.map((impactX) => Math.hypot(impactX - t.x, y - t.y)));
                if (tc?.friendly && distance < blastRadius + tc.radius) {
                    allyInBlast = true;
                    break;
                }
            }
        }

        const ringColor = !inRange ? 0xff5a4f : allyInBlast ? 0x44ff88 : config.color;
        this.reticleGraphics.lineStyle(2.5, ringColor, inRange ? 0.55 : 0.7);
        for (const impactX of impactXs) this.reticleGraphics.strokeCircle(impactX, y, blastRadius);
        this.reticleGraphics.lineStyle(2, ringColor, 0.9);
        this.reticleGraphics.lineBetween(x - 14, y, x - 5, y);
        this.reticleGraphics.lineBetween(x + 5, y, x + 14, y);
        this.reticleGraphics.lineBetween(x, y - 14, x, y - 5);
        this.reticleGraphics.lineBetween(x, y + 5, x, y + 14);

        if (lineShot && inRange) {
            this.reticleGraphics.lineStyle(3, ringColor, 0.58);
            this.reticleGraphics.lineBetween(startX, startY, endX, endY);
        }

        if (allyInBlast && inRange) {
            this.reticleWarning.setPosition(x, y - Math.min(blastRadius + 22, 140)).setVisible(true);
        }
    }

    update() {
        if (this.paused || this.isFinishingWave) return;
        if (this.combo > 0 && this.time.now > this.comboExpiresAt) {
            this.combo = 0;
            this.updateHUD();
        }
        this.chainBar.width = this.combo > 0
            ? 240 * Phaser.Math.Clamp((this.comboExpiresAt - this.time.now) / 2200, 0, 1)
            : 0;
        const config = WEAPON_CONFIGS[this.currentWeapon];
        const reloadRemaining = Math.max(0, (this.readyAt.get(this.currentWeapon) ?? 0) - this.time.now);
        const reloadRatio = 1 - reloadRemaining / config.reloadTime;
        this.reloadText.setText(reloadRemaining > 0 ? `RELOADING ${Math.ceil(reloadRemaining / 100) / 10}s` : 'SYSTEM READY')
            .setColor(reloadRemaining > 0 ? '#ffd47c' : '#9dff8e');
        if (this.reloadBarFill) {
            this.reloadBarFill.width = 240 * reloadRatio;
            this.reloadBarFill.setFillStyle(reloadRatio >= 1 ? 0x9dff8e : 0xffd47c, 0.95);
        }
        this.redrawRangeRing();
        this.updateReticle();
        if (this.currentWeapon === WeaponType.GUN && !this.touchAim) this.autoFireVulcan();
        const delta = this.game.loop.delta;
        this.supplyButton.setVisible(this.shieldCharge === SHIELD_COST);
        this.sectorSeconds += delta / 1000;
        this.sectorView.draw(this.sectorSeconds, this.shieldCharge);
        this.trailAccum += delta;
        const emitTrail = this.trailAccum >= 45;
        if (emitTrail) this.trailAccum = 0;

        this.interceptorShots.forEach((shot) => {
            if (!shot.active) {
                this.interceptorShots.delete(shot);
                return;
            }
            const trajectory = shot.getData('trajectory') as {
                start: { x: number; y: number };
                control: { x: number; y: number };
                target: { x: number; y: number };
                elapsed: number;
                duration: number;
                radius: number;
                weaponName: string;
            };
            trajectory.elapsed += delta;
            const progress = trajectory.elapsed / trajectory.duration;
            const position = quadraticBezier(trajectory.start, trajectory.control, trajectory.target, progress);
            shot.setPosition(position.x, position.y);
            const next = quadraticBezier(trajectory.start, trajectory.control, trajectory.target, Math.min(1, progress + 0.02));
            shot.setRotation(Phaser.Math.Angle.Between(position.x, position.y, next.x, next.y) + Math.PI / 2);
            if (emitTrail) this.particles.emitParticleAt(position.x, position.y, 1);
            if (progress >= 1) {
                this.interceptorShots.delete(shot);
                this.detonate(shot, trajectory.target.x, trajectory.target.y, trajectory.radius, trajectory.weaponName);
            }
        });
        this.updateSeekerShots(delta);
        if (emitTrail) {
            this.seekerShots.forEach((shot) => {
                if (shot.active) this.particles.emitParticleAt(shot.x, shot.y, 1);
            });
        }

        this.threats.getChildren().slice().forEach((threat: any) => {
            const motion = threat.getData('motion') as { originX: number; phase: number; amplitude: number; frequency: number } | undefined;
            if (motion) threat.x = motion.originX + Math.sin(this.time.now * motion.frequency + motion.phase) * motion.amplitude;
            if (threat.y > this.scale.height) {
                const config = threat.getData('config') as ThreatConfig;
                if (config.friendly) {
                    this.spareFriendly(threat);
                    return;
                }
                if (this.shieldCharge === SHIELD_COST) {
                    this.shieldCharge = 0;
                    threat.destroy();
                    this.showFloatingLabel(this.playerBase.x, this.playerBase.y - 280, 'BREACH ABSORBED', '#c4ffed');
                    return;
                }
                audioManager.play('base_hit');
                threat.destroy();
                const activeTheater = currentRun.theaters['active'];
                activeTheater.readiness = Math.max(0, activeTheater.readiness - 5);
                currentRun.updateGlobalReadiness();
                this.combatSystem.recordReadinessLoss(5);
                this.updateHUD();
                if (currentRun.globalReadiness === 0) this.gameOver();
            }
        });
    }

    private autoFireVulcan() {
        const config = WEAPON_CONFIGS[WeaponType.GUN];
        if (this.time.now < (this.readyAt.get(WeaponType.GUN) ?? 0)) return;
        const { x, y } = this.playerBase;
        const target = hostileThreatsNear(this.threats, x, y)[0];
        if (!target || Math.hypot(target.x - x, target.y - y) > config.range) return;

        this.readyAt.set(WeaponType.GUN, this.time.now + config.reloadTime);
        this.combatSystem.recordWeaponFire(WeaponType.GUN);
        this.fireGun(target.x, target.y, config);
        this.updateHUD();
    }

    private gameOver() {
        if (this.isFinishingWave) return;
        this.isFinishingWave = true;
        this.paused = true;
        this.sound.stopAll();
        this.spawnTimer?.remove();
        this.waveTimer?.remove();
        this.physics.world.pause();
        const { width, height } = this.scale;
        const stats = this.combatSystem.getStats();
        if (isDailyActive()) {
            recordDailyCombat(stats, this.combatSystem.getGradeBreakdown());
            currentRun.taxpayerBurn += stats.taxpayerBurn;
        } else {
            this.recordLeaderboardSnapshot(currentRun.taxpayerBurn + stats.taxpayerBurn);
        }

        this.add.rectangle(0, 0, width, height, 0x000000, 0.85).setOrigin(0).setDepth(3000).setInteractive();
        
        const displayStats = [
            'NATIONAL SECURITY FAILURE',
            '',
            `Taxpayer Burn: ${this.formatCurrency(stats.taxpayerBurn)}`,
            `Procurement Pressure: ${Math.floor(stats.procurementPressure)}`,
            `Overmatch Ratio: ${Math.floor(stats.overmatchTotal / Math.max(1, stats.interceptorsFired))}x`,
            '',
            isDailyActive() ? '[VIEW DAILY DOSSIER]' : '[VIEW HALL OF FAME]'
        ];

        this.add.text(width / 2, height / 2, displayStats, {
            fontSize: '56px',
            color: '#ff0000',
            align: 'center',
            fontStyle: 'bold'
        }).setOrigin(0.5).setDepth(3001).setInteractive().once('pointerdown', () => {
            this.physics.world.resume();
            if (isDailyActive()) this.scene.start('DailyResultScene', { defeated: true });
            else this.scene.start('LeaderboardScene');
        });
    }
}
