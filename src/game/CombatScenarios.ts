import { ThreatType } from './config';

export interface CombatScenario {
    id: string;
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
        location: 'ARCTIC EARLY WARNING CORRIDOR',
        objective: 'INTERCEPT EVERYTHING BEFORE CONGRESS WAKES UP',
        baseName: 'POLAR AEGIS BASTION',
        baseColor: 0x8ae8ff,
        baseKey: 'base_island',
        baseFrame: 2,
        threatBias: [ThreatType.MISSILE, ThreatType.SCOOTER],
        spawnRate: 1.1,
        backgroundKey: 'scenario_island'
    }
];

export const scenarioForFiscalYear = (fy: number, seed = 0) => {
    const offset = (seed >>> 0) % COMBAT_SCENARIOS.length;
    return COMBAT_SCENARIOS[((fy - 2026 + offset) % COMBAT_SCENARIOS.length + COMBAT_SCENARIOS.length) % COMBAT_SCENARIOS.length];
};
