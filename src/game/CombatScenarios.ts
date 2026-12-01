import { ThreatType } from './config';

export interface CombatScenario {
    id: string;
    sector: {
        name: string;
        altitude: number;
        travel: number;
        bend: number;
        period: number;
        cycles: number;
    };
    location: string;
    objective: string;
    baseName: string;
    baseColor: number;
    baseKey: string;
    baseFrame: number;
    threatBias: ThreatType[];
    spawnRate: number;
    mode?: 'defend' | 'strike';
    strikeTarget?: string;
    backgroundKey?: string;
}

export const COMBAT_SCENARIOS: CombatScenario[] = [
    {
        id: 'carrier',
        sector: { name: 'TIDAL WINDOW', altitude: .60, travel: .065, bend: .025, period: 11, cycles: 1 },
        location: 'NORTH ATLANTIC CARRIER GROUP',
        objective: 'DEFEND THE FLOATING POWERPOINT',
        baseName: 'FORWARD COMMAND SHIP',
        baseColor: 0x3ddcff,
        baseKey: 'base_carrier',
        baseFrame: 0,
        threatBias: [ThreatType.LAWN_MOWER, ThreatType.DECOY],
        spawnRate: 1,
        backgroundKey: 'combat_bg'
    },
    {
        id: 'desert',
        sector: { name: 'HEAT MIRAGE', altitude: .57, travel: .045, bend: .055, period: 8, cycles: 1.5 },
        location: 'DESERT AIRBASE 17',
        objective: 'KEEP THE RUNWAY EXPENSIVE',
        baseName: 'HARDENED AIRBASE',
        baseColor: 0xe3b15d,
        baseKey: 'base_desert',
        baseFrame: 1,
        threatBias: [ThreatType.SCOOTER, ThreatType.SWARM],
        spawnRate: 1.2,
        backgroundKey: 'scenario_desert'
    },
    {
        id: 'island',
        sector: { name: 'REEF CURRENT', altitude: .64, travel: .035, bend: .065, period: 14, cycles: 1 },
        location: 'INDO-PACIFIC FORWARD OUTPOST',
        objective: 'DEFEND THE STRATEGIC SNACK BAR',
        baseName: 'ISLAND RADAR BASE',
        baseColor: 0x7effd4,
        baseKey: 'base_island',
        baseFrame: 2,
        threatBias: [ThreatType.MISSILE, ThreatType.MYSTERY],
        spawnRate: 0.82,
        backgroundKey: 'scenario_island'
    },
    {
        id: 'homeland',
        sector: { name: 'HEARING RECESS', altitude: .59, travel: .105, bend: 0, period: 13, cycles: 0 },
        location: 'HOMELAND INTEGRATED DEFENSE ZONE',
        objective: 'PROTECT THE BUDGET HEARING',
        baseName: 'CAPITOL DEFENSE NODE',
        baseColor: 0xc8a6ff,
        baseKey: 'base_homeland',
        baseFrame: 3,
        threatBias: [ThreatType.DECOY, ThreatType.MYSTERY],
        spawnRate: 1.35,
        backgroundKey: 'scenario_homeland'
    },
    {
        id: 'strike',
        sector: { name: 'DEPOT UPLINK', altitude: .53, travel: .035, bend: .07, period: 10, cycles: .5 },
        location: 'FORWARD PRECISION OPTIMIZATION',
        objective: 'DESTROY THE STRATEGIC SNACK DEPOT',
        baseName: 'EXPEDITIONARY LAUNCH PLATFORM',
        baseColor: 0xff8c5d,
        baseKey: 'base_desert',
        baseFrame: 1,
        threatBias: [ThreatType.SCOOTER, ThreatType.DECOY],
        spawnRate: 0.9,
        mode: 'strike',
        strikeTarget: 'STRATEGIC SNACK DEPOT',
        backgroundKey: 'scenario_desert'
    },
    {
        id: 'arctic',
        sector: { name: 'AURORA BELT', altitude: .61, travel: .045, bend: .045, period: 9, cycles: 2 },
        location: 'ARCTIC EARLY WARNING CORRIDOR',
        objective: 'INTERCEPT EVERYTHING BEFORE CONGRESS WAKES UP',
        baseName: 'POLAR AEGIS BASTION',
        baseColor: 0x8ae8ff,
        baseKey: 'base_island',
        baseFrame: 2,
        threatBias: [ThreatType.MISSILE, ThreatType.SCOOTER],
        spawnRate: 1.1,
        backgroundKey: 'scenario_arctic'
    }
];

export const scenarioForFiscalYear = (fy: number, seed = 0) => {
    const offset = (seed >>> 0) % COMBAT_SCENARIOS.length;
    return COMBAT_SCENARIOS[((fy - 2026 + offset) % COMBAT_SCENARIOS.length + COMBAT_SCENARIOS.length) % COMBAT_SCENARIOS.length];
};

export const SECTOR_HALF_HEIGHT = 100;
export const SHIELD_COST = 2;

export function sectorCenterY(scenario: CombatScenario, xFraction: number, height: number, seconds: number) {
    const { altitude, travel, bend, period, cycles } = scenario.sector;
    const phase = seconds * 2 * Math.PI / period;
    return height * (altitude + travel * Math.sin(phase)
        + bend * Math.sin(phase + xFraction * cycles * 2 * Math.PI));
}
