import { describe, expect, it } from 'vitest';
import {
  MACRO_MILESTONES,
  parcelTransform,
  resolveGrowthStage,
  resolveOpticsAtmosphere,
  riverCenterX,
} from './McleanProgression';

describe('Mclean 3D progression and atmosphere', () => {
  it('advances macro world tiers and unlocks observable landmarks from 0 to 20 estates', () => {
    const stages = [0, 1, 3, 6, 11, 16, 20].map(resolveGrowthStage);
    expect(stages[0].tier).toBe(0);
    expect(stages[0].landmarks.surveySite).toBe(true);
    expect(stages[0].landmarks.gatehouse).toBe(false);

    expect(stages[1].tier).toBe(1);
    expect(stages[1].landmarks.surveySite).toBe(false);
    expect(stages[1].landmarks.gatehouse).toBe(true);
    expect(stages[1].landmarks.motorcade).toBe(false);

    expect(stages[2].tier).toBe(2);
    expect(stages[2].landmarks.culDeSac).toBe(true);
    expect(stages[2].landmarks.motorcade).toBe(true);
    expect(stages[2].landmarks.yachtDock).toBe(true);

    expect(stages[3].tier).toBe(3);
    expect(stages[3].landmarks.countryClub).toBe(true);

    expect(stages[4].tier).toBe(4);
    expect(stages[4].landmarks.helipad).toBe(true);
    expect(stages[4].landmarks.runway).toBe(false);

    expect(stages[5].tier).toBe(5);
    expect(stages[5].landmarks.runway).toBe(true);
    expect(stages[5].landmarks.executiveJet).toBe(true);
    expect(stages[5].landmarks.goldenMonument).toBe(true);
    expect(stages[6].clearedRadius).toBeGreaterThan(stages[0].clearedRadius);
    expect(MACRO_MILESTONES.length).toBe(6);
  });

  it('places every estate parcel at distinct finite coordinates clear of the Potomac channel', () => {
    const placements = Array.from({ length: 30 }, (_, i) => parcelTransform(i));
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)).toBe(true);
      expect(p.x).toBeLessThan(riverCenterX(p.z) - 4.0);
      for (let j = i + 1; j < placements.length; j++) {
        const q = placements[j];
        expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(2.2);
      }
    }
  });

  it('escalates optics atmosphere across all four scrutiny tiers', () => {
    const discreet = resolveOpticsAtmosphere(10);
    const press = resolveOpticsAtmosphere(45);
    const subpoena = resolveOpticsAtmosphere(80);
    const scandal = resolveOpticsAtmosphere(100);

    expect(discreet.status).toBe('DISCREET');
    expect(discreet.pressVans).toBe(0);
    expect(discreet.igBlimp).toBe(false);

    expect(press.status).toBe('NOSY PRESS');
    expect(press.pressVans).toBeGreaterThan(0);
    expect(press.igBlimp).toBe(false);

    expect(subpoena.status).toBe('IG SUBPOENA');
    expect(subpoena.igBlimp).toBe(true);
    expect(subpoena.pressChoppers).toBe(0);

    expect(scandal.status).toBe('SCANDAL');
    expect(scandal.igBlimp).toBe(true);
    expect(scandal.pressChoppers).toBeGreaterThan(0);
  });
});
