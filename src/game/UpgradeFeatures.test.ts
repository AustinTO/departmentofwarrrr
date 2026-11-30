import { describe, expect, it, beforeEach } from 'vitest';
import { DOCTRINES } from './config';
import { COMBAT_SCENARIOS, scenarioForFiscalYear } from './CombatScenarios';
import { PinballPhysics } from '../pinball3d/PinballPhysics';
import { synthSfx } from '../managers/SynthSfx';
import { gameSettings } from '../managers/GameSettings';
import { generatePressRelease } from '../helpers/PressReleaseGenerator';
import { currentRun } from '../state/RunState';

describe('major upgrade features', () => {
    beforeEach(() => {
        currentRun.reset();
    });

    it('ships 6 distinct doctrines including Skunkworks Black Ops and Precision Restraint Act', () => {
        expect(DOCTRINES.length).toBeGreaterThanOrEqual(6);
        const ids = DOCTRINES.map((d) => d.id);
        expect(ids).toContain('skunkworks_black_ops');
        expect(ids).toContain('precision_restraint');
    });

    it('includes the Arctic Early Warning Corridor scenario in rotation', () => {
        expect(COMBAT_SCENARIOS.some((s) => s.id === 'arctic')).toBe(true);
        const seen = new Set<string>();
        for (let fy = 2026; fy < 2026 + COMBAT_SCENARIOS.length; fy++) {
            seen.add(scenarioForFiscalYear(fy, 0).id);
        }
        expect(seen.has('arctic')).toBe(true);
    });

    it('supports PinballPhysics.nudge only while playing and alters ball velocity', async () => {
        const physics = await PinballPhysics.create();
        expect(physics.nudge('up')).toBe(false);

        physics.setBall([0, 0.03, 0.1], [0, 0, 0.4]);
        const before = physics.velocity.clone();
        expect(physics.nudge('left')).toBe(true);
        const after = physics.velocity;
        expect(after.x).toBeLessThan(before.x);
        expect(after.z).toBeLessThan(before.z);
        physics.dispose();
    });

    it('persists screenShake and rangeOverlay preferences in GameSettings', () => {
        gameSettings.setScreenShake(false);
        gameSettings.setRangeOverlay(false);
        expect(gameSettings.screenShake).toBe(false);
        expect(gameSettings.rangeOverlay).toBe(false);

        gameSettings.load();
        expect(gameSettings.screenShake).toBe(false);
        expect(gameSettings.rangeOverlay).toBe(false);

        gameSettings.setScreenShake(true);
        gameSettings.setRangeOverlay(true);
    });

    it('plays procedural synth cues safely in headless environments', () => {
        expect(() => {
            synthSfx.play('vulcan');
            synthSfx.play('railgun');
            synthSfx.play('pinball_jackpot');
            synthSfx.play('mansion_fanfare');
        }).not.toThrow();
    });

    it('generates press releases without unresolved template tokens', () => {
        currentRun.activeDoctrine = DOCTRINES[0];
        currentRun.taxpayerBurn = 2_450_000_000;
        currentRun.contractorProfit = 420_000_000;
        const release = generatePressRelease();
        expect(release.headline).not.toMatch(/\{\w+\}/);
        expect(release.body).not.toMatch(/\{\w+\}/);
    });
});
