import * as Phaser from 'phaser';
import { ThreatType } from './config';

export interface EnemyVisualProfile {
  type: ThreatType;
  archetype: 'heavy' | 'scout' | 'swarm' | 'missile' | 'balloon' | 'anomaly' | 'friendly';
  accentColor: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowScale: number;
  maxBankRad: number;
  hasRadarCone: boolean;
  hasRocketPlume: boolean;
  hasRotorBlur: boolean;
  hasOpticalCloak: boolean;
  hasGondola: boolean;
  wreckageColor: number;
}

export const ENEMY_VISUAL_PROFILES: Record<ThreatType, EnemyVisualProfile> = {
  [ThreatType.LAWN_MOWER]: {
    type: ThreatType.LAWN_MOWER,
    archetype: 'heavy',
    accentColor: 0xff8b42,
    shadowOffsetX: 28,
    shadowOffsetY: 36,
    shadowScale: 1.05,
    maxBankRad: 0.14,
    hasRadarCone: false,
    hasRocketPlume: true,
    hasRotorBlur: true,
    hasOpticalCloak: false,
    hasGondola: false,
    wreckageColor: 0xd4965b,
  },
  [ThreatType.SCOOTER]: {
    type: ThreatType.SCOOTER,
    archetype: 'scout',
    accentColor: 0x5de6ff,
    shadowOffsetX: 22,
    shadowOffsetY: 28,
    shadowScale: 0.85,
    maxBankRad: 0.36,
    hasRadarCone: true,
    hasRocketPlume: false,
    hasRotorBlur: true,
    hasOpticalCloak: false,
    hasGondola: false,
    wreckageColor: 0x8ad8eb,
  },
  [ThreatType.SWARM]: {
    type: ThreatType.SWARM,
    archetype: 'swarm',
    accentColor: 0xff5a4f,
    shadowOffsetX: 18,
    shadowOffsetY: 24,
    shadowScale: 0.72,
    maxBankRad: 0.42,
    hasRadarCone: false,
    hasRocketPlume: false,
    hasRotorBlur: true,
    hasOpticalCloak: false,
    hasGondola: false,
    wreckageColor: 0xff8a7a,
  },
  [ThreatType.MISSILE]: {
    type: ThreatType.MISSILE,
    archetype: 'missile',
    accentColor: 0xffc857,
    shadowOffsetX: 34,
    shadowOffsetY: 42,
    shadowScale: 0.78,
    maxBankRad: 0.28,
    hasRadarCone: false,
    hasRocketPlume: true,
    hasRotorBlur: false,
    hasOpticalCloak: false,
    hasGondola: false,
    wreckageColor: 0xffb35c,
  },
  [ThreatType.DECOY]: {
    type: ThreatType.DECOY,
    archetype: 'balloon',
    accentColor: 0xe3f0ff,
    shadowOffsetX: 38,
    shadowOffsetY: 50,
    shadowScale: 0.9,
    maxBankRad: 0.2,
    hasRadarCone: false,
    hasRocketPlume: false,
    hasRotorBlur: false,
    hasOpticalCloak: false,
    hasGondola: true,
    wreckageColor: 0xdceeff,
  },
  [ThreatType.MYSTERY]: {
    type: ThreatType.MYSTERY,
    archetype: 'anomaly',
    accentColor: 0xc28cff,
    shadowOffsetX: 26,
    shadowOffsetY: 34,
    shadowScale: 0.92,
    maxBankRad: 0.18,
    hasRadarCone: false,
    hasRocketPlume: false,
    hasRotorBlur: false,
    hasOpticalCloak: true,
    hasGondola: false,
    wreckageColor: 0xc89bff,
  },
  [ThreatType.FRIENDLY]: {
    type: ThreatType.FRIENDLY,
    archetype: 'friendly',
    accentColor: 0x44ff88,
    shadowOffsetX: 24,
    shadowOffsetY: 32,
    shadowScale: 0.95,
    maxBankRad: 0.24,
    hasRadarCone: false,
    hasRocketPlume: false,
    hasRotorBlur: true,
    hasOpticalCloak: false,
    hasGondola: false,
    wreckageColor: 0x76ffaa,
  },
};

export function computeBankingAngle(vx: number, maxBankRad: number): number {
  const raw = vx * 0.0024;
  return Math.max(-maxBankRad, Math.min(maxBankRad, raw));
}

export function computeCloakAlpha(elapsedSec: number, exposed = false): number {
  if (exposed) return 0.98;
  return 0.34 + 0.56 * (0.5 + 0.5 * Math.sin(elapsedSec * 4.2));
}

export function computeDamageTier(hpRatio: number): 'intact' | 'smoking' | 'critical' {
  if (hpRatio <= 0.35) return 'critical';
  if (hpRatio <= 0.65) return 'smoking';
  return 'intact';
}

/**
 * Multi-part animated tactical visual rig attached to each combat threat/courier container.
 * Gives every enemy class distinct silhouette motion, altitude shadows, plumes/rotors/radar/cloaking,
 * and progressive visual feedback without altering Phaser Arcade Physics hitboxes.
 */
export class EnemyVisualRig {
  readonly profile: EnemyVisualProfile;
  private elapsed = Math.random() * 6;
  private contrailAccum = 0;

  private readonly shadow: Phaser.GameObjects.Ellipse;
  private readonly bodySprite: Phaser.GameObjects.Image;
  private readonly fxGraphics: Phaser.GameObjects.Graphics;
  private readonly strobeLeft?: Phaser.GameObjects.Arc;
  private readonly strobeRight?: Phaser.GameObjects.Arc;
  private readonly rotorGroup?: Phaser.GameObjects.Container;
  private readonly plumeOuter?: Phaser.GameObjects.Triangle;
  private readonly plumeInner?: Phaser.GameObjects.Triangle;
  private readonly radarCone?: Phaser.GameObjects.Triangle;
  private readonly gondolaGroup?: Phaser.GameObjects.Container;
  private readonly cloakRing?: Phaser.GameObjects.Arc;
  private readonly iffRing?: Phaser.GameObjects.Arc;
  private readonly iffAlertRing?: Phaser.GameObjects.Arc;

  constructor(
    private readonly scene: Phaser.Scene,
    readonly container: Phaser.GameObjects.Container,
    bodySprite: Phaser.GameObjects.Image,
    type: ThreatType,
    private readonly size: number,
  ) {
    this.profile = ENEMY_VISUAL_PROFILES[type];
    this.bodySprite = bodySprite;

    // 1. Offset 2.5D altitude drop-shadow underneath the unit
    this.shadow = scene.add.ellipse(
      this.profile.shadowOffsetX,
      this.profile.shadowOffsetY,
      size * 0.72 * this.profile.shadowScale,
      size * 0.34 * this.profile.shadowScale,
      0x020912,
      0.34,
    );
    container.addAt(this.shadow, 0);

    // Per-unit dynamic graphics layer (brackets, radar sweeps, tether lines, shock bow)
    this.fxGraphics = scene.add.graphics();
    container.addAt(this.fxGraphics, 1);

    // 2. Class-specific animated sub-parts
    if (this.profile.hasRadarCone) {
      this.radarCone = scene.add
        .triangle(0, size * 0.52, -size * 0.42, size * 0.78, size * 0.42, size * 0.78, 0, 0, 0x5de6ff, 0.16)
        .setBlendMode(Phaser.BlendModes.ADD);
      container.addAt(this.radarCone, 1);
    }

    if (this.profile.hasRocketPlume) {
      const isHeavy = this.profile.archetype === 'heavy';
      const plumeY = -size * (isHeavy ? 0.36 : 0.46);
      const pw = isHeavy ? size * 0.22 : size * 0.19;
      const ph = isHeavy ? size * 0.48 : size * 0.62;
      this.plumeOuter = scene.add
        .triangle(0, plumeY, -pw, 0, pw, 0, 0, -ph, isHeavy ? 0xff7b2e : 0xffaa2b, 0.85)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.plumeInner = scene.add
        .triangle(0, plumeY, -pw * 0.5, 0, pw * 0.5, 0, 0, -ph * 0.62, 0xfff8d6, 0.96)
        .setBlendMode(Phaser.BlendModes.ADD);
      container.addAt(this.plumeOuter, 1);
      container.addAt(this.plumeInner, 2);
    }

    if (this.profile.hasRotorBlur) {
      this.rotorGroup = scene.add.container(0, this.profile.archetype === 'heavy' ? -size * 0.34 : 0);
      const bladeLen = this.profile.archetype === 'heavy' ? size * 0.54 : size * 0.72;
      const blurRing = scene.add
        .circle(0, 0, bladeLen * 0.48, 0xd8f3ff, 0.12)
        .setStrokeStyle(2, 0xbfefff, 0.35);
      const bladeA = scene.add.rectangle(0, 0, bladeLen, 4, 0xeefaff, 0.72);
      const bladeB = scene.add.rectangle(0, 0, 4, bladeLen, 0xeefaff, 0.52);
      this.rotorGroup.add([blurRing, bladeA, bladeB]);
      container.add(this.rotorGroup);
    }

    if (this.profile.hasGondola) {
      this.gondolaGroup = scene.add.container(0, size * 0.46);
      const tetherL = scene.add.line(0, 0, -10, -24, -4, 6, 0xdceeff, 0.65);
      const tetherR = scene.add.line(0, 0, 10, -24, 4, 6, 0xdceeff, 0.65);
      const wingL = scene.add.rectangle(-16, 10, 16, 8, 0x2663a8, 0.95).setStrokeStyle(1.5, 0x8de0ff);
      const wingR = scene.add.rectangle(16, 10, 16, 8, 0x2663a8, 0.95).setStrokeStyle(1.5, 0x8de0ff);
      const pod = scene.add.rectangle(0, 10, 12, 12, 0xdbe6ed, 0.98).setStrokeStyle(1.5, 0x4b6475);
      // Orbiting mini sub-balloon
      const sub = scene.add.circle(size * 0.38, -size * 0.45, 11, 0xf2f8ff, 0.85).setStrokeStyle(2, 0x99d6ff);
      this.gondolaGroup.add([tetherL, tetherR, wingL, wingR, pod, sub]);
      container.add(this.gondolaGroup);
    }

    if (this.profile.hasOpticalCloak) {
      this.cloakRing = scene.add
        .circle(0, 0, size * 0.48, 0xc28cff, 0.08)
        .setStrokeStyle(3, 0x8df0ff, 0.85);
      container.add(this.cloakRing);
    }

    if (this.profile.archetype === 'friendly') {
      this.iffRing = scene.add
        .circle(0, 0, size * 0.52, 0x44ff88, 0.14)
        .setStrokeStyle(4, 0x44ff88, 0.92);
      this.iffAlertRing = scene.add
        .circle(0, 0, size * 0.68, 0x44ff88, 0.18)
        .setStrokeStyle(5, 0xbaffcc, 0.95)
        .setVisible(false);
      container.addAt(this.iffRing, 1);
      container.addAt(this.iffAlertRing, 1);
    }

    // Wingtip navigation strobes (aircraft & drones)
    if (['heavy', 'scout', 'swarm', 'friendly'].includes(this.profile.archetype)) {
      const wingX = size * 0.38;
      const isAlly = this.profile.archetype === 'friendly';
      this.strobeLeft = scene.add.circle(-wingX, 0, 4.5, isAlly ? 0x6bffa6 : 0xff4b4b, 0.95);
      this.strobeRight = scene.add.circle(wingX, 0, 4.5, isAlly ? 0xffffff : 0x6ef2ff, 0.95);
      container.add([this.strobeLeft, this.strobeRight]);
    }
  }

  update(dtMs: number, vx: number, vy: number, allyTargeted = false, jammed = false) {
    if (!this.container.active) return;
    const dt = dtMs / 1000;
    this.elapsed += dt;

    // Velocity-linked banking roll & pitch bob
    const bank = computeBankingAngle(vx, this.profile.maxBankRad);
    if (this.profile.archetype === 'missile') {
      const heading = Math.atan2(vy, vx) - Math.PI / 2;
      this.bodySprite.setRotation(Phaser.Math.Angle.RotateTo(this.bodySprite.rotation, heading, dt * 8));
    } else if (this.profile.archetype === 'balloon') {
      const sway = Math.sin(this.elapsed * 2.1) * 0.16;
      this.bodySprite.setRotation(sway);
      this.bodySprite.setScale(
        this.bodySprite.scaleX,
        this.bodySprite.scaleY,
      );
      if (this.gondolaGroup) {
        this.gondolaGroup.setRotation(-sway * 1.35);
      }
    } else {
      const jitter = this.profile.archetype === 'heavy' ? Math.sin(this.elapsed * 28) * 0.018 : 0;
      this.bodySprite.setRotation(Phaser.Math.Linear(this.bodySprite.rotation, bank + jitter, Math.min(1, dt * 10)));
    }

    // Subtle 2.5D altitude breathing on the offset shadow
    const bob = Math.sin(this.elapsed * 3.2) * 4;
    this.shadow.setPosition(this.profile.shadowOffsetX + bob * 0.5, this.profile.shadowOffsetY + bob);

    // Spinning propeller / rotor blur
    if (this.rotorGroup) {
      this.rotorGroup.rotation += dt * (this.profile.archetype === 'heavy' ? 18 : 26);
    }

    // Flickering Mach-diamond rocket / afterburner plume + smoke contrails
    if (this.plumeOuter && this.plumeInner) {
      const flicker = 0.82 + Math.sin(this.elapsed * 52) * 0.22 + Math.cos(this.elapsed * 31) * 0.12;
      this.plumeOuter.setScale(0.9 + Math.sin(this.elapsed * 40) * 0.12, flicker);
      this.plumeInner.setScale(0.85, flicker * 0.92);

      this.contrailAccum += dtMs;
      const trailInterval = this.profile.archetype === 'missile' ? 55 : 130;
      if (this.contrailAccum >= trailInterval && this.container.y > 0) {
        this.contrailAccum = 0;
        this.spawnContrailPuff(this.profile.archetype === 'missile' ? 0xeef7ff : 0x8f9aa3);
      }
    }

    // Sweeping scout radar cone
    if (this.radarCone) {
      this.radarCone.setRotation(Math.sin(this.elapsed * 3.4) * 0.42);
      this.radarCone.setAlpha(0.11 + 0.08 * Math.sin(this.elapsed * 7));
    }

    // Optical-cloak shimmer + glitch scanlines for Stealth Anomaly
    if (this.profile.hasOpticalCloak) {
      const alpha = computeCloakAlpha(this.elapsed, jammed);
      this.bodySprite.setAlpha(alpha);
      const glitchX = !jammed && Math.sin(this.elapsed * 19) > 0.88 ? (Math.random() - 0.5) * 14 : 0;
      this.bodySprite.setX(glitchX);
      if (this.cloakRing) {
        this.cloakRing.setScale(0.92 + Math.sin(this.elapsed * 6) * 0.14);
        this.cloakRing.setAlpha(jammed ? 0.95 : 1 - alpha * 0.65);
      }
      this.fxGraphics.clear();
      this.fxGraphics.lineStyle(2, jammed ? 0x63f5ff : 0xc28cff, 0.55);
      const orbitA = this.elapsed * 3.6;
      for (let i = 0; i < 3; i++) {
        const a = orbitA + (i * Math.PI * 2) / 3;
        this.fxGraphics.fillStyle(0x9ef5ff, 0.85);
        this.fxGraphics.fillCircle(Math.cos(a) * (this.size * 0.48), Math.sin(a) * (this.size * 0.48), 4);
      }
    }

    // Allied Courier IFF pulse & proximity alarm flare
    if (this.iffRing && this.iffAlertRing) {
      const pulse = 1 + Math.sin(this.elapsed * 5.2) * 0.1;
      this.iffRing.setScale(pulse);
      this.iffAlertRing.setVisible(allyTargeted);
      if (allyTargeted) {
        this.iffAlertRing.setScale(1.02 + Math.sin(this.elapsed * 18) * 0.12);
      }
    }

    // Wingtip strobes
    if (this.strobeLeft && this.strobeRight) {
      const blink = Math.sin(this.elapsed * 11) > 0.25;
      this.strobeLeft.setAlpha(blink ? 1 : 0.18);
      this.strobeRight.setAlpha(!blink ? 1 : 0.18);
    }
  }

  private spawnContrailPuff(color: number) {
    const puff = this.scene.add
      .circle(
        this.container.x + (Math.random() - 0.5) * 6,
        this.container.y - this.size * 0.36,
        this.profile.archetype === 'missile' ? 7 : 5,
        color,
        0.42,
      )
      .setDepth(1);
    this.scene.tweens.add({
      targets: puff,
      scale: 2.3,
      alpha: 0,
      duration: 420,
      ease: 'Cubic.Out',
      onComplete: () => puff.destroy(),
    });
  }
}

/** Ejects tumbling 2.5D metallic wreckage shards & embers on threat destruction. */
export function spawnWreckageBurst(
  scene: Phaser.Scene,
  x: number,
  y: number,
  type: ThreatType,
  reducedMotion = false,
) {
  if (reducedMotion) return;
  const profile = ENEMY_VISUAL_PROFILES[type];
  const count = profile.archetype === 'heavy' ? 7 : 4;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.7;
    const dist = 58 + Math.random() * 92;
    const shard = scene.add
      .rectangle(x, y, 8 + Math.random() * 12, 4 + Math.random() * 6, i % 2 === 0 ? profile.wreckageColor : 0xffe49e, 0.95)
      .setDepth(37)
      .setRotation(Math.random() * Math.PI);
    scene.tweens.add({
      targets: shard,
      x: x + Math.cos(angle) * dist,
      y: y + Math.sin(angle) * dist + 28,
      rotation: shard.rotation + (Math.random() > 0.5 ? 5.5 : -5.5),
      scale: 0.2,
      alpha: 0,
      duration: 420 + Math.random() * 240,
      ease: 'Cubic.Out',
      onComplete: () => shard.destroy(),
    });
  }
}

/**
 * Draws lightweight theater-specific weather & tactical atmosphere behind combat contacts
 * (Arctic snow + Aurora Borealis, Desert dust haze, Carrier/Island sea mist + naval radar sweep,
 * Homeland Capitol searchlights).
 */
export class BattleAtmosphere {
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly motes: Array<{ x: number; y: number; vx: number; vy: number; r: number; a: number }> = [];
  private phase = 0;

  constructor(
    scene: Phaser.Scene,
    private readonly scenarioId: string,
    private readonly width: number,
    private readonly height: number,
  ) {
    this.gfx = scene.add.graphics().setDepth(1);
    const count = scenarioId === 'arctic' ? 42 : scenarioId === 'desert' || scenarioId === 'strike' ? 28 : 20;
    for (let i = 0; i < count; i++) {
      this.motes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: scenarioId === 'arctic' ? -45 - Math.random() * 35 : 55 + Math.random() * 60,
        vy: scenarioId === 'arctic' ? 95 + Math.random() * 75 : -8 + Math.random() * 18,
        r: scenarioId === 'arctic' ? 2 + Math.random() * 3.2 : 1.8 + Math.random() * 2.5,
        a: 0.16 + Math.random() * 0.34,
      });
    }
  }

  update(dtMs: number) {
    const dt = dtMs / 1000;
    this.phase += dt;
    const g = this.gfx.clear();

    if (this.scenarioId === 'arctic') {
      // Undulating emerald/cyan Aurora Borealis curtains across upper sky
      for (let band = 0; band < 2; band++) {
        const color = band === 0 ? 0x52ffbe : 0x5ce1ff;
        g.lineStyle(26 - band * 8, color, 0.085);
        g.beginPath();
        for (let x = 0; x <= this.width; x += 60) {
          const y = 390 + band * 55 + Math.sin(x * 0.006 + this.phase * (0.9 + band * 0.3)) * 34;
          if (x === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.strokePath();
      }
      // Drifting polar snow
      for (const m of this.motes) {
        m.x = (m.x + m.vx * dt + this.width) % this.width;
        m.y = (m.y + m.vy * dt + this.height) % this.height;
        g.fillStyle(0xe8f8ff, m.a);
        g.fillCircle(m.x, m.y, m.r);
      }
    } else if (this.scenarioId === 'desert' || this.scenarioId === 'strike') {
      // Warm windswept desert dust streaks
      for (const m of this.motes) {
        m.x = (m.x + m.vx * dt + this.width) % this.width;
        m.y = (m.y + m.vy * dt + this.height) % this.height;
        g.lineStyle(m.r, 0xf2cb8d, m.a * 0.65);
        g.lineBetween(m.x, m.y, m.x + 36, m.y + 4);
      }
    } else if (this.scenarioId === 'homeland') {
      // Sweeping Capitol night searchlights
      for (let i = 0; i < 2; i++) {
        const originX = i === 0 ? this.width * 0.18 : this.width * 0.82;
        const sway = Math.sin(this.phase * (0.55 + i * 0.25) + i * 2) * 340;
        g.fillStyle(0xbdeeff, 0.055);
        g.fillTriangle(originX, this.height - 320, originX + sway - 95, 220, originX + sway + 95, 220);
      }
    } else {
      // Carrier / Island naval radar sweep & sea spray mist
      const cx = this.width / 2;
      const cy = this.height - 420;
      const a = this.phase * 0.85;
      g.lineStyle(2, 0x6ddbd0, 0.16);
      g.lineBetween(cx, cy, cx + Math.cos(a) * 680, cy + Math.sin(a) * 680);
      for (const m of this.motes) {
        m.x = (m.x + m.vx * 0.45 * dt + this.width) % this.width;
        m.y = (m.y + m.vy * dt + this.height) % this.height;
        g.fillStyle(0xc8f0f7, m.a * 0.5);
        g.fillCircle(m.x, m.y, m.r);
      }
    }
  }

  destroy() {
    this.gfx.destroy();
  }
}
