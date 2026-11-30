import * as Phaser from 'phaser';
import { audioManager } from '../managers/AudioManager';
import { NewsTicker } from '../ui/NewsTicker';
import { currentRun } from '../state/RunState';
import {
    DISTRICTS,
    ESTATE_AMENITIES,
    MANSION_VARIANTS,
    PR_STUNTS,
    ZONING_QUOTES,
    type EstateRecord
} from '../data/mansions';
import { mansionSystem } from '../game/MansionSystem';

export class MansionScene extends Phaser.Scene {
    private mapRoot!: Phaser.GameObjects.Container;
    private dioramaLayer!: Phaser.GameObjects.Container;
    private modalRoot?: Phaser.GameObjects.Container;
    private mapScroll = 0;
    private minScroll = -420;
    private rotorBlades: Phaser.GameObjects.Container[] = [];

    constructor() {
        super('MansionScene');
    }

    create() {
        const { width, height } = this.scale;
        this.modalRoot = undefined;
        this.rotorBlades = [];
        this.mapScroll = 0;

        this.add.image(width / 2, height / 2, 'mansion_bg').setDisplaySize(width, height);
        this.add.rectangle(0, 0, width, height, 0x03170e, 0.56).setOrigin(0);
        this.drawMasterPlanBackdrop(width, height);

        audioManager.setScene(this);
        audioManager.playMusic('menu_music', true);

        const slushCredited = mansionSystem.syncSlushFund();
        const newBuilds = mansionSystem.reconcile();
        mansionSystem.ensureLedger();
        currentRun.syncUnlocks();
        currentRun.save();

        this.renderExecutiveHeader(width);
        this.renderInfrastructureStrip(width);

        this.mapRoot = this.add.container(0, 0).setDepth(10);
        this.renderEstateMap(width, height);

        this.dioramaLayer = this.add.container(0, 0).setDepth(25);
        this.spawnLivingDiorama(width, height);

        this.renderNextEstateProgress(width, height);
        this.renderActionDock(width, height);
        new NewsTicker(this, height - 188);

        // Drag / swipe to scroll dense district stacks when no modal is open.
        this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
            if (!pointer.isDown || this.modalRoot) return;
            this.mapScroll = Phaser.Math.Clamp(this.mapScroll + pointer.velocity.y * 0.08, this.minScroll, 0);
            this.mapRoot.y = this.mapScroll;
        });
        this.input.on('wheel', (_pointer: Phaser.Input.Pointer, _objects: Phaser.GameObjects.GameObject[], _dx: number, dy: number) => {
            if (this.modalRoot) return;
            this.mapScroll = Phaser.Math.Clamp(this.mapScroll - dy * 0.55, this.minScroll, 0);
            this.mapRoot.y = this.mapScroll;
        });

        if (slushCredited > 0) {
            this.showToast(`+${this.formatMoney(slushCredited)} CREDITED TO EXECUTIVE SLUSH FUND`, '#a8ff93');
        }
        if (newBuilds.length > 0) {
            this.playRibbonCutting(newBuilds[newBuilds.length - 1], newBuilds.length);
        }
    }

    update(_time: number, delta: number) {
        for (const rotor of this.rotorBlades) {
            if (rotor.active) rotor.rotation += delta * 0.022;
        }
    }

    private drawMasterPlanBackdrop(width: number, height: number) {
        const g = this.add.graphics().setDepth(1);
        // Subtle architectural blueprint grid
        g.lineStyle(1, 0x86c99b, 0.08);
        for (let x = 0; x < width; x += 60) g.lineBetween(x, 0, x, height);
        for (let y = 0; y < height; y += 60) g.lineBetween(0, y, width, y);

        // Potomac River stylized ribbon curving along the top-right
        g.lineStyle(46, 0x11495c, 0.35);
        g.beginPath();
        g.moveTo(width * 0.62, 230);
        g.lineTo(width * 0.86, 360);
        g.lineTo(width + 30, 560);
        g.strokePath();
        g.lineStyle(2, 0x62d6e8, 0.25);
        g.beginPath();
        g.moveTo(width * 0.62, 230);
        g.lineTo(width * 0.86, 360);
        g.lineTo(width + 30, 560);
        g.strokePath();

        this.add.text(width - 42, 318, 'POTOMAC RIVER • PRIVATE DOCKS', {
            fontSize: '12px', color: '#78d2e2', fontStyle: 'bold', letterSpacing: 2
        }).setOrigin(1, 0.5).setAngle(22).setAlpha(0.6).setDepth(2);
    }

    private renderExecutiveHeader(width: number) {
        const bonuses = mansionSystem.getBonuses();

        // Gold-trimmed executive command header
        this.add.rectangle(width / 2, 106, width - 40, 178, 0x071d14, 0.94)
            .setStrokeStyle(3, 0xd6b868)
            .setDepth(30);

        this.add.text(width / 2, 46, 'MCLEAN EXPANSION AUTHORITY', {
            fontSize: '42px', color: '#fff4cf', fontStyle: 'bold', stroke: '#000000', strokeThickness: 6
        }).setOrigin(0.5).setDepth(31);

        // Key metrics row
        this.add.text(50, 92, `ESTATES: ${currentRun.mansionsBuilt}`, {
            fontSize: '21px', color: '#a8ff93', fontStyle: 'bold'
        }).setDepth(31);
        this.add.text(width / 2, 92, `SLUSH FUND: ${this.formatMoney(currentRun.executiveWealth)}`, {
            fontSize: '22px', color: '#ffd166', fontStyle: 'bold'
        }).setOrigin(0.5, 0).setDepth(31);
        this.add.text(width - 50, 92, `AMENITIES: ${bonuses.totalAmenities}`, {
            fontSize: '21px', color: '#8ef5ff', fontStyle: 'bold'
        }).setOrigin(1, 0).setDepth(31);

        // Active McLean empire perks strip
        const profitPct = Math.round((bonuses.profitMultiplier - 1) * 100);
        const pinballPct = Math.round((bonuses.pinballValueMultiplier - 1) * 100);
        this.add.text(50, 128, `EMPIRE PERKS:  +${profitPct}% PROFIT MARGIN   •   +${pinballPct}% PINBALL MARKUPS`, {
            fontSize: '17px', color: '#d8f4e2', fontStyle: 'bold'
        }).setDepth(31);

        // Optics Heat Meter
        const heat = bonuses.opticsHeat;
        const heatColorHex = heat >= 70 ? 0xff5a4f : heat >= 35 ? 0xffb84d : 0x5be399;
        const heatColorStr = heat >= 70 ? '#ff7a6b' : heat >= 35 ? '#ffd166' : '#a8ff93';
        this.add.text(50, 160, `OPTICS HEAT: ${heat}/100 (${bonuses.opticsStatus})`, {
            fontSize: '16px', color: heatColorStr, fontStyle: 'bold'
        }).setDepth(31);

        const meterX = 435;
        const meterW = width - 485;
        this.add.rectangle(meterX, 168, meterW, 14, 0x102a20, 1)
            .setOrigin(0, 0.5)
            .setStrokeStyle(1.5, 0x5d8774)
            .setDepth(31);
        this.add.rectangle(meterX, 168, meterW * (heat / 100), 14, heatColorHex, 0.96)
            .setOrigin(0, 0.5)
            .setDepth(32);
    }

    private renderInfrastructureStrip(width: number) {
        const unlocked = mansionSystem.unlockedInfra();
        this.add.rectangle(width / 2, 240, width - 40, 74, 0x0a2419, 0.88)
            .setStrokeStyle(2, 0x3b6e55)
            .setDepth(30);

        if (unlocked.length === 0) {
            this.add.text(width / 2, 240, 'PRIVATE INFRASTRUCTURE UNLOCKS AT 2 MANSIONS  •  TAP ANY BUILT ESTATE TO BOLT ON LUXURY AMENITIES', {
                fontSize: '15px', color: '#9ec4b0', fontStyle: 'bold', align: 'center', wordWrap: { width: width - 80 }
            }).setOrigin(0.5).setDepth(31);
            return;
        }

        unlocked.forEach((item, index) => {
            const x = 100 + index * 168;
            this.add.image(x, 228, 'sheet_mansion_infra', item.frame).setDisplaySize(46, 46).setDepth(31);
            this.add.text(x, 257, item.label, {
                fontSize: '11px', color: '#e6f5ea', fontStyle: 'bold', align: 'center', wordWrap: { width: 150 }
            }).setOrigin(0.5, 0).setDepth(31);
        });
    }

    private renderEstateMap(width: number, height: number) {
        const built = currentRun.mansionsBuilt;
        const districts = DISTRICTS.filter((district, index) =>
            district.unlockAt <= built || index === DISTRICTS.findIndex((next) => next.unlockAt > built)
        );
        const startY = 296;
        const districtHeight = 278;

        // Compute scroll bounds so dense late-game empires scroll smoothly
        const totalContentH = startY + districts.length * districtHeight + 40;
        const visibleBottom = height - 320;
        this.minScroll = Math.min(0, visibleBottom - totalContentH);

        districts.forEach((district, districtIndex) => {
            const y = startY + districtIndex * districtHeight;
            const unlocked = built >= district.unlockAt;

            // Parcel card with gold corner trim
            const panel = this.add.rectangle(width / 2, y + districtHeight / 2 - 8, width - 64, districtHeight - 22, district.color, unlocked ? 0.82 : 0.28)
                .setStrokeStyle(3, unlocked ? 0xd8bd6c : 0x4f6166);
            this.mapRoot.add(panel);

            // Decorative parcel header ribbon
            this.mapRoot.add(this.add.rectangle(width / 2, y + 26, width - 68, 44, 0x071a12, unlocked ? 0.65 : 0.45));
            this.mapRoot.add(this.add.text(56, y + 14, district.name, {
                fontSize: '21px', color: unlocked ? '#fff3bd' : '#8da0a6', fontStyle: 'bold'
            }));
            this.mapRoot.add(this.add.text(width - 56, y + 16, unlocked ? district.subtitle : `LOCKED • ${district.unlockAt} MANSIONS`, {
                fontSize: '14px', color: unlocked ? '#c7ebd4' : '#8da0a6', fontStyle: 'bold'
            }).setOrigin(1, 0));

            if (!unlocked) {
                this.mapRoot.add(this.add.text(width / 2, y + 146, `ZONING PENDING  •  BUILD ${district.unlockAt - built} MORE ESTATE${district.unlockAt - built === 1 ? '' : 'S'} TO REZONE`, {
                    fontSize: '18px', color: '#9bb2b8', fontStyle: 'bold'
                }).setOrigin(0.5));
                return;
            }

            const { visible, overflow } = mansionSystem.visibleEstates(district.id);

            if (visible.length === 0) {
                // Empty first lot satirical plaque
                this.mapRoot.add(this.add.rectangle(width / 2, y + 148, width - 160, 128, 0x0c2c1e, 0.72).setStrokeStyle(2, 0x8bc99b));
                this.mapRoot.add(this.add.text(width / 2, y + 128, 'FUTURE SITE OF EXECUTIVE COMPOUND #1', {
                    fontSize: '24px', color: '#ffd166', fontStyle: 'bold'
                }).setOrigin(0.5));
                this.mapRoot.add(this.add.text(width / 2, y + 166, 'ZONING PRE-APPROVED  •  REACH $2.0B CONTRACTOR PROFIT TO BREAK GROUND', {
                    fontSize: '16px', color: '#cfead8', fontStyle: 'bold'
                }).setOrigin(0.5));
                return;
            }

            // Draw paved private cul-de-sac road connecting lots in this district
            const road = this.add.graphics();
            road.lineStyle(10, 0x26332f, 0.72);
            road.lineBetween(115, y + 122, Math.min(width - 115, 115 + Math.min(visible.length - 1, 5) * 158), y + 122);
            if (visible.length > 6) {
                road.lineBetween(115, y + 206, Math.min(width - 115, 115 + (visible.length - 7) * 158), y + 206);
                road.lineBetween(115, y + 122, 115, y + 206);
            }
            road.lineStyle(2, 0xd8bd6c, 0.35);
            road.lineBetween(115, y + 122, Math.min(width - 115, 115 + Math.min(visible.length - 1, 5) * 158), y + 122);
            this.mapRoot.add(road);

            visible.forEach((estate, slot) => {
                const x = 122 + (slot % 6) * 158;
                const lotY = y + 114 + Math.floor(slot / 6) * 88;
                this.buildMansionLot(x, lotY, estate);
            });

            if (overflow > 0) {
                this.mapRoot.add(this.add.text(width - 62, y + districtHeight - 36, `+${overflow} CLUSTERED ESTATES`, {
                    fontSize: '16px', color: '#fff3bd', fontStyle: 'bold'
                }).setOrigin(1));
            }

            // Fresh district unlock pulse
            if (built === district.unlockAt && district.unlockAt > 0) {
                panel.setStrokeStyle(6, 0xa8ff93);
                this.tweens.add({ targets: panel, alpha: 0.5, yoyo: true, duration: 280, repeat: 3 });
            }
        });
    }

    private buildMansionLot(x: number, y: number, estate: EstateRecord) {
        const variant = mansionSystem.variantById(estate.variantId);
        const amenityCount = (estate.amenities ?? []).length;

        // Manicured lawn & gold spotlight halo for upgraded compounds
        const lawn = this.add.circle(x, y + 4, 46, 0x143d29, 0.84)
            .setStrokeStyle(amenityCount > 0 ? 3 : 2, amenityCount > 0 ? 0xffd166 : 0x8cc785, 0.9);
        this.mapRoot.add(lawn);

        if (amenityCount > 0) {
            const glow = this.add.circle(x, y + 4, 52, 0xffd166, 0.16);
            this.mapRoot.add(glow);
            this.tweens.add({
                targets: glow, scale: 1.15, alpha: 0.05, duration: 1500, yoyo: true, repeat: -1
            });
        }

        const sprite = this.add.image(x, y - 2, 'sheet_mansion_estates', variant.frame)
            .setDisplaySize(86, 62)
            .setTint(variant.tint)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => this.openEstateInspector(estate));
        sprite.on('pointerover', () => {
            audioManager.playSynth('ui_hover');
            this.tweens.add({ targets: sprite, scaleX: sprite.scaleX * 1.08, scaleY: sprite.scaleY * 1.08, duration: 80 });
        });
        sprite.on('pointerout', () => {
            sprite.setDisplaySize(86, 62);
        });
        this.mapRoot.add(sprite);

        // Amenity star pips along top of lot
        if (amenityCount > 0) {
            const pipText = '★'.repeat(Math.min(6, amenityCount));
            this.mapRoot.add(this.add.text(x, y - 34, pipText, {
                fontSize: '14px', color: '#ffd166', fontStyle: 'bold', stroke: '#000000', strokeThickness: 4
            }).setOrigin(0.5));
        }

        // Compact label
        this.mapRoot.add(this.add.text(x, y + 32, variant.name.split(' ')[0], {
            fontSize: '11px',
            color: '#ffffff',
            fontStyle: 'bold',
            stroke: '#000000',
            strokeThickness: 3
        }).setOrigin(0.5));
    }

    private spawnLivingDiorama(width: number, _height: number) {
        const bonuses = mansionSystem.getBonuses();

        // 1. VIP Black-SUV Motorcade cruising along the boulevard when >= 1 estate exists
        if (currentRun.mansionsBuilt >= 1) {
            const motorcade = this.add.container(-90, 294);
            for (let i = 0; i < 3; i++) {
                const suv = this.add.rectangle(-i * 34, 0, 24, 10, 0x0c1117, 0.96).setStrokeStyle(1, 0x8da4b0);
                const roof = this.add.rectangle(-i * 34, 0, 12, 6, 0x1d2935);
                motorcade.add([suv, roof]);
            }
            const flasher = this.add.circle(13, 0, 4, 0x5de6ff, 0.9);
            motorcade.add(flasher);
            this.dioramaLayer.add(motorcade);
            this.tweens.add({
                targets: flasher, alpha: 0.15, duration: 240, yoyo: true, repeat: -1
            });
            this.tweens.add({
                targets: motorcade, x: width + 140, duration: 11500, repeat: -1, ease: 'Linear'
            });
        }

        // 2. Executive Helicopter patrol when helipad amenity or heli infra is unlocked
        if (bonuses.hasHelipad) {
            const heli = this.add.container(width + 80, 420);
            const body = this.add.ellipse(0, 0, 34, 14, 0x1c2c38).setStrokeStyle(1.5, 0xffd166);
            const tail = this.add.rectangle(22, 0, 20, 4, 0x1c2c38);
            const rotor = this.add.container(0, 0);
            rotor.add(this.add.rectangle(0, 0, 46, 3, 0xe8f6ff, 0.8));
            rotor.add(this.add.rectangle(0, 0, 3, 46, 0xe8f6ff, 0.8));
            this.rotorBlades.push(rotor);
            heli.add([tail, body, rotor]);
            this.dioramaLayer.add(heli);
            this.tweens.add({
                targets: heli,
                x: -100,
                y: 520,
                duration: 9200,
                repeat: -1,
                yoyo: false,
                onRepeat: () => {
                    heli.x = width + 80;
                    heli.y = 350 + Math.random() * 260;
                }
            });
        }

        // 3. IG Surveillance Drone / Press Blimp when Optics Heat >= 60
        if (bonuses.opticsHeat >= 60) {
            const drone = this.add.container(140, 342);
            const cone = this.add.triangle(0, 48, -28, 42, 28, 42, 0, 0, 0xff4b4b, 0.22);
            const hull = this.add.ellipse(0, 0, 56, 22, 0x3b1212).setStrokeStyle(2, 0xff7a6b);
            const label = this.add.text(0, 0, 'IG AUDIT', {
                fontSize: '10px', color: '#ffd166', fontStyle: 'bold'
            }).setOrigin(0.5);
            drone.add([cone, hull, label]);
            this.dioramaLayer.add(drone);
            this.tweens.add({
                targets: drone, x: width - 140, duration: 7400, yoyo: true, repeat: -1, ease: 'Sine.inOut'
            });
            this.tweens.add({
                targets: cone, alpha: 0.06, duration: 480, yoyo: true, repeat: -1
            });
        }
    }

    private renderNextEstateProgress(width: number, height: number) {
        const next = mansionSystem.nextDistrict();
        const nextLabel = next ? `${next.name} AT ${next.unlockAt}` : 'ENTIRE COUNTY REZONED';
        const nextCost = currentRun.mansionCost();
        const prevCost = currentRun.mansionsBuilt > 0 ? currentRun.mansionCost(currentRun.mansionsBuilt - 1) : 0;
        const progress = Phaser.Math.Clamp(
            (currentRun.contractorProfit - prevCost) / Math.max(1, nextCost - prevCost),
            0,
            1
        );
        const barW = width - 104;
        this.add.rectangle(width / 2, height - 294, barW, 18, 0x091f16, 0.96)
            .setStrokeStyle(2, 0x72b086)
            .setDepth(30);
        this.add.rectangle(width / 2 - barW / 2, height - 294, barW * progress, 18, 0xa8ff93, 0.96)
            .setOrigin(0, 0.5)
            .setDepth(31);
        this.add.text(width / 2, height - 260, `NEXT ESTATE: ${this.formatMoney(nextCost)} (${Math.round(progress * 100)}%)  •  ${nextLabel}`, {
            fontSize: '17px', color: '#ffe68c', fontStyle: 'bold', align: 'center', wordWrap: { width: width - 80 }
        }).setOrigin(0.5).setDepth(31);
    }

    private renderActionDock(width: number, height: number) {
        const y = height - 96;

        // 1. PR Laundering button
        const prBtn = this.add.rectangle(192, y, 290, 92, 0x3b2a10, 0.96)
            .setStrokeStyle(3, 0xffd166)
            .setDepth(35)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => this.openPRLaunderingModal());
        prBtn.on('pointerover', () => { audioManager.playSynth('ui_hover'); prBtn.setStrokeStyle(5, 0xffffff); });
        prBtn.on('pointerout', () => prBtn.setStrokeStyle(3, 0xffd166));
        this.add.text(192, y, 'PR LAUNDERING\nCOOL OPTICS', {
            fontSize: '21px', color: '#ffe8a3', fontStyle: 'bold', align: 'center'
        }).setOrigin(0.5).setDepth(36);

        // 2. Upgrade Estate shortcut button
        const upgBtn = this.add.rectangle(512, y, 290, 92, 0x103d4d, 0.96)
            .setStrokeStyle(3, 0x7df4ff)
            .setDepth(35)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => {
                const latest = mansionSystem.latestBuild();
                if (!latest) {
                    audioManager.playSynth('out_of_ammo');
                    this.showToast('BUILD YOUR FIRST MANSION TO INSTALL VANITY AMENITIES', '#ffd166');
                    return;
                }
                this.openEstateInspector(latest);
            });
        upgBtn.on('pointerover', () => { audioManager.playSynth('ui_hover'); upgBtn.setStrokeStyle(5, 0xffffff); });
        upgBtn.on('pointerout', () => upgBtn.setStrokeStyle(3, 0x7df4ff));
        this.add.text(512, y, 'BOLT-ON LUXURY\nAMENITIES', {
            fontSize: '21px', color: '#dffaff', fontStyle: 'bold', align: 'center'
        }).setOrigin(0.5).setDepth(36);

        // 3. Next Fiscal Year button
        const nextBtn = this.add.rectangle(width - 196, y, 310, 92, 0x0b7a42, 0.98)
            .setStrokeStyle(3, 0xa8ff93)
            .setDepth(35)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => {
                audioManager.playSynth('ui_click', 1.1);
                this.sound.stopAll();
                this.scene.start('EventScene');
            });
        nextBtn.on('pointerover', () => { audioManager.playSynth('ui_hover'); nextBtn.setStrokeStyle(5, 0xffffff); });
        nextBtn.on('pointerout', () => nextBtn.setStrokeStyle(3, 0xa8ff93));
        this.add.text(width - 196, y, 'NEXT FISCAL\nYEAR →', {
            fontSize: '24px', color: '#ffffff', fontStyle: 'bold', align: 'center'
        }).setOrigin(0.5).setDepth(36);
    }

    private closeModal() {
        this.modalRoot?.destroy(true);
        this.modalRoot = undefined;
    }

    private openEstateInspector(estate: EstateRecord) {
        audioManager.playSynth('ui_click', 1.1);
        this.closeModal();
        const { width, height } = this.scale;
        const variant = mansionSystem.variantById(estate.variantId);
        const district = DISTRICTS.find((d) => d.id === estate.districtId);
        const installed = estate.amenities ?? [];

        const root = this.add.container(0, 0).setDepth(2200);
        this.modalRoot = root;

        root.add(this.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.78).setInteractive());
        root.add(this.add.rectangle(width / 2, height / 2, width - 72, 1340, 0x0a2117, 0.98).setStrokeStyle(5, 0xd8bd6c));

        // Top estate showcase
        root.add(this.add.text(width / 2, height / 2 - 610, `ESTATE #${estate.index + 1}  •  ${district?.name ?? 'MCLEAN'}`, {
            fontSize: '20px', color: '#9ed9b6', fontStyle: 'bold', letterSpacing: 2
        }).setOrigin(0.5));
        root.add(this.add.image(width / 2 - 260, height / 2 - 510, 'sheet_mansion_estates', variant.frame).setDisplaySize(190, 134));
        root.add(this.add.text(width / 2 - 140, height / 2 - 555, variant.name, {
            fontSize: '32px', color: '#ffd166', fontStyle: 'bold'
        }));
        root.add(this.add.text(width / 2 - 140, height / 2 - 512, `${variant.subtitle}  •  FY ${estate.fiscalYear}`, {
            fontSize: '18px', color: '#d6f2e2', fontStyle: 'bold'
        }));
        root.add(this.add.text(width / 2 - 140, height / 2 - 480, `FUNDED BY: ${estate.program}`, {
            fontSize: '16px', color: '#a8ff93', fontStyle: 'bold'
        }));

        // Blueprint swap button
        const swapBtn = this.add.rectangle(width / 2 + 275, height / 2 - 442, 230, 44, 0x1b4235, 0.95)
            .setStrokeStyle(2, 0x8ef5ff)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => {
                const idx = MANSION_VARIANTS.findIndex((v) => v.id === estate.variantId);
                const nextVariant = MANSION_VARIANTS[(idx + 1) % MANSION_VARIANTS.length];
                mansionSystem.setEstateVariant(estate.index, nextVariant.id);
                audioManager.playSynth('ui_click', 1.25);
                this.scene.restart();
            });
        root.add(swapBtn);
        root.add(this.add.text(width / 2 + 275, height / 2 - 442, 'REMODEL STYLE ↻', {
            fontSize: '16px', color: '#dffaff', fontStyle: 'bold'
        }).setOrigin(0.5));

        root.add(this.add.text(width / 2, height / 2 - 388, `VANITY AMENITIES  •  SLUSH FUND: ${this.formatMoney(currentRun.executiveWealth)}`, {
            fontSize: '21px', color: '#ffe68c', fontStyle: 'bold'
        }).setOrigin(0.5));

        // 6 Amenity rows
        ESTATE_AMENITIES.forEach((amenity, idx) => {
            const rowY = height / 2 - 306 + idx * 138;
            const hasIt = installed.includes(amenity.id);
            const canAfford = currentRun.executiveWealth >= amenity.cost;
            const bg = this.add.rectangle(width / 2, rowY, width - 130, 120, hasIt ? 0x163d2b : 0x102a20, 0.96)
                .setStrokeStyle(2, hasIt ? 0xa8ff93 : canAfford ? amenity.color : 0x455852);
            root.add(bg);

            root.add(this.add.text(102, rowY - 40, amenity.name, {
                fontSize: '23px', color: hasIt ? '#a8ff93' : '#ffffff', fontStyle: 'bold'
            }));
            root.add(this.add.text(102, rowY - 8, `${amenity.tag}   •   +${amenity.heat} OPTICS HEAT`, {
                fontSize: '16px', color: '#ffd166', fontStyle: 'bold'
            }));
            root.add(this.add.text(102, rowY + 18, amenity.blurb, {
                fontSize: '15px', color: '#cbe3d6', wordWrap: { width: width - 410 }
            }));

            const btnFill = hasIt ? 0x20543a : canAfford ? 0x0b7a42 : 0x2e3b38;
            const btn = this.add.rectangle(width - 190, rowY, 210, 66, btnFill, 0.98)
                .setStrokeStyle(2, hasIt ? 0xa8ff93 : canAfford ? 0xffffff : 0x5c6e68);
            const btnLbl = this.add.text(width - 190, rowY, hasIt ? 'INSTALLED ✓' : `INSTALL\n${this.formatMoney(amenity.cost)}`, {
                fontSize: hasIt ? '18px' : '17px',
                color: hasIt ? '#a8ff93' : canAfford ? '#ffffff' : '#8fa39d',
                fontStyle: 'bold',
                align: 'center'
            }).setOrigin(0.5);
            root.add([btn, btnLbl]);

            if (!hasIt && canAfford) {
                btn.setInteractive({ useHandCursor: true }).on('pointerdown', () => {
                    const res = mansionSystem.installAmenity(estate.index, amenity.id);
                    if (res.ok) {
                        audioManager.playSynth(res.scandal ? 'friendly_fire' : 'mansion_fanfare');
                        this.closeModal();
                        this.scene.restart();
                    }
                });
            }
        });

        // Close button
        const closeBtn = this.add.rectangle(width / 2, height / 2 + 575, 340, 78, 0x243b4a, 0.98)
            .setStrokeStyle(3, 0x7df4ff)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => {
                audioManager.playSynth('ui_click');
                this.closeModal();
            });
        root.add(closeBtn);
        root.add(this.add.text(width / 2, height / 2 + 575, 'CLOSE DOSSIER', {
            fontSize: '28px', color: '#ffffff', fontStyle: 'bold'
        }).setOrigin(0.5));
    }

    private openPRLaunderingModal() {
        audioManager.playSynth('ui_click');
        this.closeModal();
        const { width, height } = this.scale;
        const bonuses = mansionSystem.getBonuses();

        const root = this.add.container(0, 0).setDepth(2200);
        this.modalRoot = root;

        root.add(this.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.78).setInteractive());
        root.add(this.add.rectangle(width / 2, height / 2, width - 84, 1020, 0x161b26, 0.98).setStrokeStyle(5, 0xffd166));

        root.add(this.add.text(width / 2, height / 2 - 435, 'PR LAUNDERING & OPTICS CONTROL', {
            fontSize: '36px', color: '#ffd166', fontStyle: 'bold'
        }).setOrigin(0.5));
        root.add(this.add.text(width / 2, height / 2 - 380, `SLUSH FUND: ${this.formatMoney(currentRun.executiveWealth)}   •   OPTICS HEAT: ${bonuses.opticsHeat}/100 (${bonuses.opticsStatus})`, {
            fontSize: '20px', color: '#b5e8ff', fontStyle: 'bold'
        }).setOrigin(0.5));

        PR_STUNTS.forEach((stunt, idx) => {
            const rowY = height / 2 - 220 + idx * 215;
            const canAfford = currentRun.executiveWealth >= stunt.cost;
            root.add(this.add.rectangle(width / 2, rowY, width - 140, 185, 0x1b2738, 0.96)
                .setStrokeStyle(3, canAfford ? 0xffd166 : 0x4b5c6b));

            root.add(this.add.text(106, rowY - 68, stunt.name, {
                fontSize: '26px', color: '#ffffff', fontStyle: 'bold'
            }));
            const effectTags = [
                `-${stunt.heatReduction} OPTICS HEAT`,
                stunt.readinessGain > 0 ? `+${stunt.readinessGain}% READINESS` : '',
                stunt.nextFyPinballBonus > 0 ? `+${Math.round(stunt.nextFyPinballBonus * 100)}% NEXT FY PINBALL` : ''
            ].filter(Boolean).join('   •   ');
            root.add(this.add.text(106, rowY - 28, effectTags, {
                fontSize: '17px', color: '#a8ff93', fontStyle: 'bold'
            }));
            root.add(this.add.text(106, rowY + 6, stunt.blurb, {
                fontSize: '18px', color: '#d4e4f0', wordWrap: { width: width - 420 }
            }));

            const btn = this.add.rectangle(width - 196, rowY, 210, 80, canAfford ? 0x875c12 : 0x323d47, 0.98)
                .setStrokeStyle(2, canAfford ? 0xffe48f : 0x5c6d7a);
            root.add(btn);
            root.add(this.add.text(width - 196, rowY, `EXECUTE\n${this.formatMoney(stunt.cost)}`, {
                fontSize: '19px', color: canAfford ? '#ffffff' : '#8fa0ad', fontStyle: 'bold', align: 'center'
            }).setOrigin(0.5));

            if (canAfford) {
                btn.setInteractive({ useHandCursor: true }).on('pointerdown', () => {
                    const res = mansionSystem.runPRStunt(stunt.id);
                    if (res.ok) {
                        audioManager.playSynth('hearing_gavel');
                        this.closeModal();
                        this.scene.restart();
                    }
                });
            }
        });

        const closeBtn = this.add.rectangle(width / 2, height / 2 + 425, 340, 78, 0x243b4a, 0.98)
            .setStrokeStyle(3, 0x7df4ff)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => {
                audioManager.playSynth('ui_click');
                this.closeModal();
            });
        root.add(closeBtn);
        root.add(this.add.text(width / 2, height / 2 + 425, 'DONE', {
            fontSize: '28px', color: '#ffffff', fontStyle: 'bold'
        }).setOrigin(0.5));
    }

    private playRibbonCutting(estate: EstateRecord, countBuilt: number) {
        audioManager.playSynth('mansion_fanfare');
        const { width, height } = this.scale;
        const variant = mansionSystem.variantById(estate.variantId);
        const district = DISTRICTS.find((entry) => entry.id === estate.districtId);
        const quote = ZONING_QUOTES[estate.index % ZONING_QUOTES.length];

        // Gold confetti burst
        for (let i = 0; i < 24; i++) {
            const conf = this.add.rectangle(
                width / 2,
                height / 2 - 40,
                10,
                16,
                i % 3 === 0 ? 0xffd166 : i % 3 === 1 ? 0xa8ff93 : 0x7df4ff
            ).setDepth(2050);
            this.tweens.add({
                targets: conf,
                x: width / 2 + Phaser.Math.Between(-380, 380),
                y: height / 2 + Phaser.Math.Between(-360, 260),
                angle: Phaser.Math.Between(-360, 360),
                alpha: 0,
                duration: 1300 + Math.random() * 500,
                ease: 'Cubic.Out',
                onComplete: () => conf.destroy()
            });
        }

        const card = this.add.container(width / 2, height / 2).setDepth(2100).setAlpha(0);
        card.add(this.add.rectangle(0, 0, 860, 620, 0x0c2116, 0.97).setStrokeStyle(5, 0xd8bd6c));
        card.add(this.add.text(0, -245, countBuilt > 1 ? `${countBuilt} NEW ESTATES AUTHORIZED!` : 'RIBBON-CUTTING CEREMONY', {
            fontSize: '38px', color: '#ffd166', fontStyle: 'bold'
        }).setOrigin(0.5));
        card.add(this.add.image(0, -78, 'sheet_mansion_estates', variant.frame).setDisplaySize(290, 198));
        card.add(this.add.text(0, 68, variant.name, {
            fontSize: '34px', color: '#ffffff', fontStyle: 'bold'
        }).setOrigin(0.5));
        card.add(this.add.text(0, 114, `${district?.name ?? 'MCLEAN'}  •  FY ${estate.fiscalYear}  •  ${variant.perkSummary}`, {
            fontSize: '18px', color: '#a8ff93', fontStyle: 'bold', align: 'center', wordWrap: { width: 760 }
        }).setOrigin(0.5));
        card.add(this.add.text(0, 166, quote, {
            fontSize: '18px', color: '#ffe8a3', fontStyle: 'italic', align: 'center', wordWrap: { width: 740 }
        }).setOrigin(0.5));

        const dismissBtn = this.add.rectangle(0, 244, 340, 68, 0x0b7a42, 0.98)
            .setStrokeStyle(3, 0xa8ff93)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => {
                audioManager.playSynth('ui_click');
                card.destroy();
            });
        card.add(dismissBtn);
        card.add(this.add.text(0, 244, 'POP CHAMPAGNE 🥂', {
            fontSize: '24px', color: '#ffffff', fontStyle: 'bold'
        }).setOrigin(0.5));

        this.tweens.add({
            targets: card, alpha: 1, scale: { from: 0.88, to: 1 }, duration: 260, ease: 'Back.out'
        });
    }

    private showToast(message: string, color: string) {
        const { width } = this.scale;
        const toast = this.add.text(width / 2, 294, message, {
            fontSize: '20px', color, fontStyle: 'bold', backgroundColor: '#071a12',
            padding: { x: 16, y: 8 }, stroke: '#000000', strokeThickness: 4
        }).setOrigin(0.5).setDepth(2300);
        this.tweens.add({
            targets: toast, y: 266, alpha: 0, delay: 2200, duration: 500, onComplete: () => toast.destroy()
        });
    }

    private formatMoney(value: number) {
        if (value >= 1e12) return `$${(value / 1e12).toFixed(2)}T`;
        if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
        if (value >= 1e6) return `$${(value / 1e6).toFixed(0)}M`;
        return `$${Math.round(value).toLocaleString()}`;
    }
}
