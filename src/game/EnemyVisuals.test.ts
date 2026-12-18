import { describe, expect, it } from 'vitest';
import { ThreatType } from './config';
import {
  ENEMY_VISUAL_PROFILES,
  computeBankingAngle,
  computeCloakAlpha,
  computeDamageTier,
} from './EnemyVisuals';

describe('EnemyVisuals profiles and animation math', () => {
  it('defines a distinct animated visual profile for every ThreatType', () => {
    for (const type of Object.values(ThreatType)) {
      const profile = ENEMY_VISUAL_PROFILES[type];
      expect(profile).toBeDefined();
      expect(profile.shadowOffsetY).toBeGreaterThan(0);
      expect(profile.maxBankRad).toBeGreaterThan(0);
    }
    expect(ENEMY_VISUAL_PROFILES[ThreatType.SCOOTER].hasRadarCone).toBe(true);
    expect(ENEMY_VISUAL_PROFILES[ThreatType.MISSILE].hasRocketPlume).toBe(true);
    expect(ENEMY_VISUAL_PROFILES[ThreatType.DECOY].hasGondola).toBe(true);
    expect(ENEMY_VISUAL_PROFILES[ThreatType.MYSTERY].hasOpticalCloak).toBe(true);
    expect(ENEMY_VISUAL_PROFILES[ThreatType.FRIENDLY].archetype).toBe('friendly');
  });

  it('clamps velocity banking angles symmetrically', () => {
    expect(computeBankingAngle(0, 0.35)).toBe(0);
    expect(computeBankingAngle(500, 0.35)).toBeCloseTo(0.35, 5);
    expect(computeBankingAngle(-500, 0.35)).toBeCloseTo(-0.35, 5);
  });

  it('oscillates stealth cloak alpha and reveals fully when exposed', () => {
    const cloaked = computeCloakAlpha(0, false);
    expect(cloaked).toBeGreaterThanOrEqual(0.3);
    expect(cloaked).toBeLessThanOrEqual(0.95);
    expect(computeCloakAlpha(0, true)).toBeGreaterThan(0.95);
  });

  it('maps health ratios into progressive damage tiers', () => {
    expect(computeDamageTier(0.9)).toBe('intact');
    expect(computeDamageTier(0.5)).toBe('smoking');
    expect(computeDamageTier(0.2)).toBe('critical');
  });
});
