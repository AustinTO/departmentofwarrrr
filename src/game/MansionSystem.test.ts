import { beforeEach, describe, expect, it } from 'vitest';
import { currentRun } from '../state/RunState';
import { MansionSystem } from './MansionSystem';
import { DISTRICTS } from '../data/mansions';
import { WeaponType } from './config';
import { ProcurementSystem } from './ProcurementSystem';
import { PROCUREMENT_BUMPERS } from './ProcurementTableDefinition';

describe('MansionSystem', () => {
    beforeEach(() => {
        currentRun.reset();
    });

    it('creates ledger entries when mansions are reconciled', () => {
        const system = new MansionSystem();
        currentRun.contractorProfit = 2_000_000_000;
        const created = system.reconcile();
        expect(created).toHaveLength(1);
        expect(currentRun.estateLedger).toHaveLength(1);
        expect(currentRun.estateLedger[0].program).toContain('Freedom Shield');
        // Also credits 30% of new profit into the Executive Slush Fund once.
        expect(currentRun.executiveWealth).toBe(600_000_000);
        expect(system.syncSlushFund()).toBe(0);
    });

    it('unlocks six districts across the campaign', () => {
        expect(DISTRICTS).toHaveLength(6);
        const system = new MansionSystem();
        expect(system.unlockedDistricts(0).map((d) => d.id)).toEqual(['original']);
        expect(system.unlockedDistricts(40).map((d) => d.id)).toHaveLength(6);
    });

    it('summarizes overflow estates beyond district capacity', () => {
        const system = new MansionSystem();
        currentRun.mansionsBuilt = 20;
        system.ensureLedger();
        const { overflow } = system.visibleEstates('original');
        expect(overflow).toBeGreaterThanOrEqual(0);
        expect(system.unlockedInfra(20).some((item) => item.id === 'helicopter')).toBe(true);
    });

    it('installs vanity amenities, grants munitions, boosts bonuses, and raises optics heat', () => {
        const system = new MansionSystem();
        currentRun.contractorProfit = 5_000_000_000;
        system.reconcile();
        const sm6Before = currentRun.theaters.active.inventory[WeaponType.INTERCEPTOR_BLOCK_II] || 0;

        const res = system.installAmenity(0, 'nobid_helipad');
        expect(res.ok).toBe(true);
        expect(currentRun.theaters.active.inventory[WeaponType.INTERCEPTOR_BLOCK_II]).toBe(sm6Before + 2);

        const bonuses = system.getBonuses();
        expect(bonuses.totalAmenities).toBe(1);
        expect(bonuses.pinballValueMultiplier).toBeGreaterThan(1.1);
        expect(bonuses.profitMultiplier).toBeGreaterThan(1.0);
        expect(bonuses.hasHelipad).toBe(true);
        expect(bonuses.opticsHeat).toBeGreaterThan(10);

        // Cannot install the same amenity twice on the same estate
        const dup = system.installAmenity(0, 'nobid_helipad');
        expect(dup.ok).toBe(false);
    });

    it('triggers a scandal readiness penalty if optics heat hits 100 and lets PR stunts cool it down', () => {
        const system = new MansionSystem();
        currentRun.contractorProfit = 10_000_000_000;
        system.reconcile();
        currentRun.executiveWealth = 5_000_000_000;
        currentRun.mcleanOpticsHeat = 92;

        const scandalRes = system.installAmenity(0, 'bunker_spa');
        expect(scandalRes.ok).toBe(true);
        expect(scandalRes.scandal).toBe(true);
        expect(currentRun.mcleanOpticsHeat).toBe(100);
        expect(currentRun.globalReadiness).toBeLessThan(100);

        const prRes = system.runPRStunt('think_tank_wing');
        expect(prRes.ok).toBe(true);
        expect(currentRun.mcleanOpticsHeat).toBe(56);
        expect(currentRun.mcleanNextFYPinballBonus).toBeCloseTo(0.15, 5);
    });

    it('applies McLean pinball value multipliers to ProcurementSystem bumpers', () => {
        const system = new MansionSystem();
        currentRun.contractorProfit = 3_000_000_000;
        system.reconcile();
        currentRun.executiveWealth = 2_000_000_000;
        system.installAmenity(0, 'scif_cellar'); // +10% pinball

        const proc = new ProcurementSystem();
        const jackpot = PROCUREMENT_BUMPERS.find((b) => b.id === 'jackpot')!;
        const result = proc.applyBumper(jackpot);
        expect(result.scaledValue).toBeCloseTo(jackpot.value * 1.1, 0);
    });

    it('remodels estate blueprints and discounts future mansions with HOA Annex', () => {
        const system = new MansionSystem();
        currentRun.contractorProfit = 2_000_000_000;
        system.reconcile();
        currentRun.executiveWealth = 2_000_000_000;

        const baseNextCost = currentRun.mansionCost();
        expect(system.setEstateVariant(0, 'helipad')).toBe(true);
        expect(currentRun.estateLedger[0].variantId).toBe('helipad');

        system.installAmenity(0, 'hoa_annex');
        expect(currentRun.mansionCost()).toBeLessThan(baseNextCost);
    });
});
