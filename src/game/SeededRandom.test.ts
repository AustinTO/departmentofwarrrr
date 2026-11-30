import { describe, expect, it } from 'vitest';
import { createSeededRandom, seededShuffle } from './SeededRandom';
import { scenarioForFiscalYear } from './CombatScenarios';
import { RunState } from '../state/RunState';

describe('campaign randomness', () => {
    it('repeats the same sequence and shuffle for the same seed', () => {
        const a = createSeededRandom(90210);
        const b = createSeededRandom(90210);
        expect([a(), a(), a()]).toEqual([b(), b(), b()]);
        expect(seededShuffle([1, 2, 3, 4, 5], createSeededRandom(77)))
            .toEqual(seededShuffle([1, 2, 3, 4, 5], createSeededRandom(77)));
    });

    it('restarts a played campaign from the same explicit seed and round-trips it through a save', () => {
        const run = new RunState();
        run.reset(0);
        const first = run.nextRandom();
        run.nextRandom();
        run.currentFY = 2030;

        run.reset(0);
        expect(run.currentFY).toBe(2026);
        expect(run.nextRandom()).toBe(first);
        run.save();
        try {
            const restored = new RunState();
            restored.load();
            expect(restored.campaignSeed).toBe(0);
            expect(restored.nextRandom()).toBe(run.nextRandom());
        } finally {
            localStorage.removeItem('warrr_save_v1');
        }
    });

    it('selects a repeatable but seed-varied scenario', () => {
        expect(scenarioForFiscalYear(2026, 12).id).toBe(scenarioForFiscalYear(2026, 12).id);
        expect(scenarioForFiscalYear(2026, 12).id).not.toBe(scenarioForFiscalYear(2026, 13).id);
    });
});
