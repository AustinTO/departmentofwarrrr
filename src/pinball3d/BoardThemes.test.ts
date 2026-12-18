import { describe, expect, it } from 'vitest';
import { PINBALL_BOARD_ORDER } from '../game/PinballBoards';
import { BOARD_THEMES, getBoardTheme, quipForHit } from './BoardThemes';

describe('pinball 3D board themes and satire', () => {
  it('gives each of the three boards a distinct visual theme, texture, particle style, and cabinet slogan', () => {
    const themes = PINBALL_BOARD_ORDER.map((id) => getBoardTheme(id));
    expect(themes).toHaveLength(3);
    expect(new Set(themes.map((t) => t.playfieldAsset)).size).toBe(3);
    expect(new Set(themes.map((t) => t.sceneBg)).size).toBe(3);
    expect(new Set(themes.map((t) => t.particleStyle)).size).toBe(3);
    expect(new Set(themes.map((t) => t.cabinetTitle)).size).toBe(3);
    expect(new Set(themes.map((t) => t.apronSlogan)).size).toBe(3);
  });

  it('provides distinct funny marquee reactions for hits and ramps across boards', () => {
    const printerQuips = PINBALL_BOARD_ORDER.map((id) => quipForHit(id, 'budget-printer'));
    const rampQuips = PINBALL_BOARD_ORDER.map((id) => quipForHit(id, 'supplemental', true));
    expect(new Set(printerQuips).size).toBe(3);
    expect(new Set(rampQuips).size).toBe(3);
    for (const id of PINBALL_BOARD_ORDER) {
      expect(BOARD_THEMES[id].idleMarquee.length).toBeGreaterThanOrEqual(4);
    }
  });
});
