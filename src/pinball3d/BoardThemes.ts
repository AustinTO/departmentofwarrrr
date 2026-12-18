import type { PinballBoardId } from '../game/PinballBoards';

export interface BumperGagCopy {
  label: string;
  sub: string;
  tagline: string;
  color: string;
}

export interface BoardTheme {
  id: PinballBoardId;
  cabinetTitle: string;
  plaqueSubtitle: string;
  apronSlogan: string;
  playfieldAsset: string;
  playfieldGradient: readonly [string, string, string];
  sceneBg: string;
  skyLight: string;
  groundLight: string;
  keyLight: string;
  rimLight: string;
  railWood: string;
  apronColor: string;
  rampPrimary: string;
  rampAccent: string;
  slingColor: string;
  slingHighlight: string;
  flipperLeft: string;
  flipperRight: string;
  particleStyle: 'bills' | 'shreds' | 'pages';
  particleColors: readonly [string, string, string];
  bumperCopy: Record<string, BumperGagCopy>;
  idleMarquee: readonly string[];
  hitQuips: Record<string, string>;
}

export const BOARD_THEMES: Record<PinballBoardId, BoardTheme> = {
  appropriations: {
    id: 'appropriations',
    cabinetTitle: '★ APPROPRIATIONS ★',
    plaqueSubtitle: 'WAR ROOM EDITION • MONEY NOW, CAPABILITY LATER',
    apronSlogan: 'APPROVED IN PRINCIPLE • $10,000 HAMMER CERTIFIED',
    playfieldAsset: 'assets/pinball/procurement-corruption-playfield.png',
    playfieldGradient: ['#063727', '#0b543b', '#063527'],
    sceneBg: '#072219',
    skyLight: '#d8f3f0',
    groundLight: '#283842',
    keyLight: '#ffe2a6',
    rimLight: '#6ddbd0',
    railWood: '#422816',
    apronColor: '#132d2b',
    rampPrimary: '#246b72',
    rampAccent: '#e2c164',
    slingColor: '#e84232',
    slingHighlight: '#ff9b80',
    flipperLeft: '#38bfae',
    flipperRight: '#ed775e',
    particleStyle: 'bills',
    particleColors: ['#6be38c', '#b7f79e', '#f5d76e'],
    bumperCopy: {
      'cost-overrun': { label: 'TACTICAL', sub: 'HAMMER', tagline: '$10,000 CERTIFIED', color: '#ffbb52' },
      'sole-source': { label: 'SOLE', sub: 'SOURCE', tagline: '1 BIDDER • 100% WIN', color: '#50e4ce' },
      'scope-creep': { label: 'SCOPE', sub: 'CREEP', tagline: 'NOW WITH WIFI +$2B', color: '#ff725d' },
      'emergency-funding': { label: 'URGENT', sub: 'NEED', tagline: 'NO TIME FOR MATH', color: '#ca9aff' },
    },
    idleMarquee: [
      'LINE ITEM 4412: TACTICAL ESPRESSO MACHINE ($480K)',
      'BUDGET PRINTER JAMMED WITH TRILLIONS — KEEP SHOOTING',
      'CAPABILITY ETA: FY 2039 • MANSION ETA: TUESDAY',
      'COST-PLUS CONTRACT: THE MORE IT COSTS, THE MORE WE WIN',
    ],
    hitQuips: {
      'budget-printer': 'BRRRRRR! PRINTER SPITTING UNMARKED APPROPRIATIONS!',
      'cost-overrun': '$10,000 HAMMER BOUNCE! VERY TACTICAL!',
      'sole-source': 'COMPETITIVE BID WITH ONE ENTHUSIASTIC BIDDER!',
      'scope-creep': 'ADDED CUP HOLDERS TO MISSILE — +$2.5B!',
      'contract-award': 'RIBBON CUT! CHECK CLEARED BEFORE PROTOTYPE!',
      audit: 'EW! AN AUDITOR FOUND AN ACTUAL RECEIPT!',
      spinner: 'RUBBER STAMP SPINNING AT 9,000 RPM!',
      ramp: 'SUPPLEMENTAL RAMP! TAXPAYERS BLINKED!',
    },
  },

  audit_chamber: {
    id: 'audit_chamber',
    cabinetTitle: '■ AUDIT CHAMBER ■',
    plaqueSubtitle: 'UV FORENSICS EDITION • $2.3 TRILLION MISPLACED',
    apronSlogan: '[REDACTED] • CHECK THE CONGRESSIONAL SOFA CUSHIONS',
    playfieldAsset: 'assets/pinball/playfield_audit.png',
    playfieldGradient: ['#141630', '#31235c', '#101228'],
    sceneBg: '#100d24',
    skyLight: '#c4caff',
    groundLight: '#241c42',
    keyLight: '#d2b4ff',
    rimLight: '#5df2ff',
    railWood: '#221d38',
    apronColor: '#1a1536',
    rampPrimary: '#4d3685',
    rampAccent: '#75f0ff',
    slingColor: '#9b5cff',
    slingHighlight: '#e2c4ff',
    flipperLeft: '#7df4ff',
    flipperRight: '#d08cff',
    particleStyle: 'shreds',
    particleColors: ['#f2f4ff', '#d6d9ff', '#ffd166'],
    bumperCopy: {
      'cost-overrun': { label: 'SOFA', sub: 'CUSHION', tagline: '$500M FOUND INSIDE!', color: '#ffd166' },
      'sole-source': { label: 'BLACK', sub: 'LEDGER', tagline: 'MATH CLASSIFIED', color: '#63f0ff' },
      'scope-creep': { label: 'SHRED', sub: 'PARTY', tagline: 'RECEIPTS? WHAT RECEIPTS?', color: '#d08cff' },
      'emergency-funding': { label: 'ZERO', sub: 'TRAIL', tagline: 'AUDIT FAILED SUCCESSFULLY', color: '#ff7db5' },
    },
    idleMarquee: [
      'MISSING $2.3T? CHECK BETWEEN THE SUBCOMMITTEE SOFA CUSHIONS',
      'PAPER SHREDDER RUNNING AT PEAK FISCAL EFFICIENCY',
      '7TH FAILED AUDIT IN A ROW — NEW DEPARTMENT RECORD!',
      '[REDACTED] SPENT ON [REDACTED] TO PROTECT [REDACTED]',
    ],
    hitQuips: {
      'budget-printer': 'INDUSTRIAL SHREDDER ENGAGED! CONFETTI EVERYWHERE!',
      'cost-overrun': 'SOFA CUSHION JACKPOT! $500M IN LOOSE CHANGE!',
      'sole-source': 'BLACK LEDGER APPROVED UNDER MISCELLANEOUS!',
      'scope-creep': 'FOOTNOTE 814 REDACTED WITH EXTRA-THICK SHARPIE!',
      'contract-award': 'AUDIT CLOSED! EVERYBODY GETS A CONSULTING RETAINER!',
      audit: 'OH NO! SOMEBODY BROUGHT A CALCULATOR!',
      spinner: 'MAGNIFYING GLASS SPINNING — STILL FINDS NOTHING!',
      ramp: 'BLACK-BUDGET TUNNEL! GAO HAS LEFT THE CHAT!',
    },
  },

  supplemental_stadium: {
    id: 'supplemental_stadium',
    cabinetTitle: '⚡ SUPPLEMENTAL STADIUM ⚡',
    plaqueSubtitle: '2:14 AM OMNIBUS ARENA • NOBODY READ PAGE 312',
    apronSlogan: 'LIVE FROM THE 400-PAGE RIDER • R&D YACHT SHOWCASE',
    playfieldAsset: 'assets/pinball/playfield_stadium.png',
    playfieldGradient: ['#471637', '#1f4466', '#24143e'],
    sceneBg: '#230f26',
    skyLight: '#d9ecff',
    groundLight: '#3d1c38',
    keyLight: '#ffd6b0',
    rimLight: '#ff7ec4',
    railWood: '#3a172e',
    apronColor: '#261433',
    rampPrimary: '#78285c',
    rampAccent: '#ffd666',
    slingColor: '#ff5296',
    slingHighlight: '#ffc2dc',
    flipperLeft: '#ff8ec7',
    flipperRight: '#ffd666',
    particleStyle: 'pages',
    particleColors: ['#fff5d9', '#ffd166', '#ff94ca'],
    bumperCopy: {
      'cost-overrun': { label: '2:14 AM', sub: 'OMNIBUS', tagline: '400 PAGES • 2 MIN VOTE', color: '#ffd666' },
      'sole-source': { label: 'R&D', sub: 'YACHT', tagline: 'FLOATING SYNERGY LAB', color: '#78f0ff' },
      'scope-creep': { label: 'FLOOR', sub: 'RIDER', tagline: 'SNEAKY MARBLE ATRIUM', color: '#ff7cc2' },
      'emergency-funding': { label: 'STOCK', sub: 'SURGE', tagline: 'TICKER +14% ON MISS!', color: '#a8ff93' },
    },
    idleMarquee: [
      '2:14 AM OMNIBUS VOTE: 400 PAGES PASSED IN 11 SECONDS!',
      'STADIUM CROWD GOES WILD FOR UNTESTED PROTOTYPE!',
      'R&D YACHT NOW EQUIPPED WITH OPTIONAL CUP-HOLDER RADAR',
      'NO-BID STREAK! DEFENSE CONTRACTOR STOCK +14% AFTER HOURS!',
    ],
    hitQuips: {
      'budget-printer': '400-PAGE OMNIBUS STACK EXPLODED! PAGES EVERYWHERE!',
      'cost-overrun': 'MIDNIGHT RIDER PASSED! NOBODY READ PAGE 312!',
      'sole-source': 'R&D YACHT TROPHY ROCKING! CHAMPAGNE LAUNCHED!',
      'scope-creep': 'STADIUM WAVE FOR ANOTHER BILLION-DOLLAR AMENDMENT!',
      'contract-award': 'TOUCHDOWN! UNANIMOUS VOICE VOTE AT 2:19 AM!',
      audit: 'BOOOOO! STADIUM JEERS THE FISCAL RESPONSIBILITY REF!',
      spinner: 'TICKER TAPE PARADE ON WALL STREET!',
      ramp: 'UPPER DECK OMNIBUS SLAM DUNK! STOCK +22%!',
    },
  },
};

export function getBoardTheme(id: PinballBoardId): BoardTheme {
  return BOARD_THEMES[id] ?? BOARD_THEMES.appropriations;
}

export function quipForHit(id: PinballBoardId, featureId: string, isRamp = false): string {
  const theme = getBoardTheme(id);
  if (isRamp && theme.hitQuips.ramp) return theme.hitQuips.ramp;
  return theme.hitQuips[featureId] ?? theme.idleMarquee[0];
}
