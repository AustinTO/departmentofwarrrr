import { WeaponType } from '../game/config';

export interface MansionVariant {
    id: string;
    name: string;
    subtitle: string;
    tint: number;
    accent: number;
    frame: number;
    /** Preferred district ids for thematic placement. */
    districts: string[];
    /** Passive bonus flavor shown in the estate dossier. */
    perkSummary: string;
}

export interface DistrictDef {
    id: string;
    name: string;
    unlockAt: number;
    color: number;
    subtitle: string;
    capacity: number;
}

export interface InfraUnlock {
    id: string;
    label: string;
    unlockAt: number;
    frame: number;
}

export interface EstateAmenity {
    id: string;
    name: string;
    tag: string;
    cost: number;
    heat: number;
    profitBonus: number;
    pinballBonus: number;
    stockGrant?: { weapon: WeaponType; quantity: number };
    mansionDiscount?: number;
    blurb: string;
    color: number;
}

export interface PRStuntDef {
    id: string;
    name: string;
    cost: number;
    heatReduction: number;
    readinessGain: number;
    nextFyPinballBonus: number;
    blurb: string;
    headline: string;
}

export const MANSION_VARIANTS: MansionVariant[] = [
    { id: 'colonial', name: 'PATRIOTIC COLONIAL', subtitle: 'FOUR-CAR SECURITY GARAGE', tint: 0xffffff, accent: 0xd6c680, frame: 0, districts: ['original', 'culdesac'], perkSummary: '+3% contractor margin & HOA immunity' },
    { id: 'brutalist', name: 'BRUTALIST COMPOUND', subtitle: 'HARDENED WINE CELLAR', tint: 0xffffff, accent: 0x9edcff, frame: 1, districts: ['procurement', 'greater'], perkSummary: '+3% margin & blast-rated pantry' },
    { id: 'missile_pool', name: 'MISSILE POOL ESTATE', subtitle: 'WATER FEATURE: CLASSIFIED', tint: 0xffffff, accent: 0x57b8ff, frame: 2, districts: ['culdesac', 'club'], perkSummary: '+3% margin & radar-heated infinity pool' },
    { id: 'gazebo', name: 'CLASSIFIED GAZEBO', subtitle: 'STRATEGIC OUTDOOR KITCHEN', tint: 0xffffff, accent: 0xa8ff93, frame: 3, districts: ['original', 'culdesac'], perkSummary: '+3% margin & SCIF-certified grill' },
    { id: 'hearing_cellar', name: 'HEARING ROOM CELLAR', subtitle: 'BIPARTISAN BARREL VAULT', tint: 0xffffff, accent: 0xffca4f, frame: 4, districts: ['procurement', 'greater'], perkSummary: '+3% margin & acoustics tuned for denials' },
    { id: 'helipad', name: 'HELIPAD COMPOUND', subtitle: 'STRATEGIC AIRLIFT DRIVEWAY', tint: 0xffffff, accent: 0xff8a3d, frame: 5, districts: ['heli', 'greater'], perkSummary: '+3% margin & zero Beltway commute' },
    { id: 'terminal', name: 'PRIVATE TERMINAL', subtitle: 'SOLE-SOURCE TARMAC', tint: 0xffffff, accent: 0xdb8dff, frame: 6, districts: ['heli', 'greater'], perkSummary: '+3% margin & untraceable tail numbers' },
    { id: 'club', name: 'COUNTRY CLUB ANNEX', subtitle: 'BIPARTISAN TENNIS COURT', tint: 0xffffff, accent: 0x8dff74, frame: 7, districts: ['club', 'greater'], perkSummary: '+3% margin & back-channel tee times' }
];

export const ESTATE_AMENITIES: EstateAmenity[] = [
    {
        id: 'scif_cellar',
        name: 'SCIF WINE CELLAR',
        tag: '+10% PINBALL',
        cost: 350_000_000,
        heat: 9,
        profitBonus: 0,
        pinballBonus: 0.10,
        blurb: 'Top-secret Bordeaux vault. Senators leave with warm feelings and larger markups.',
        color: 0xffca4f
    },
    {
        id: 'radar_pool',
        name: 'RADAR-HEATED INFINITY POOL',
        tag: '+8% PROFIT',
        cost: 480_000_000,
        heat: 11,
        profitBonus: 0.08,
        pinballBonus: 0,
        blurb: 'Powered by surplus Aegis emitters. Boils lobsters and contractor margins alike.',
        color: 0x57c7ff
    },
    {
        id: 'nobid_helipad',
        name: 'NO-BID HELIPAD',
        tag: '+14% PINBALL • +2 SM-6',
        cost: 750_000_000,
        heat: 15,
        profitBonus: 0,
        pinballBonus: 0.14,
        stockGrant: { weapon: WeaponType.INTERCEPTOR_BLOCK_II, quantity: 2 },
        blurb: 'Bypass the Beltway forever. Comes with two “demonstration” SM-6 canisters.',
        color: 0xff8a3d
    },
    {
        id: 'revolving_guesthouse',
        name: 'REVOLVING DOOR GUESTHOUSE',
        tag: '+15% PROFIT',
        cost: 950_000_000,
        heat: 17,
        profitBonus: 0.15,
        pinballBonus: 0,
        blurb: 'Complimentary suite for retiring four-stars awaiting their board seat.',
        color: 0xa8ff93
    },
    {
        id: 'hoa_annex',
        name: 'PRIVATE HOA ANNEX',
        tag: '+18% PINBALL • -8% BUILD COST',
        cost: 1_250_000_000,
        heat: 20,
        profitBonus: 0,
        pinballBonus: 0.18,
        mansionDiscount: 0.08,
        blurb: 'Rezones the neighboring wetland into a “Strategic Deterrence Lawn.”',
        color: 0xdb8dff
    },
    {
        id: 'bunker_spa',
        name: 'EMP-HARDENED BUNKER SPA',
        tag: '+20% PROFIT • +3 HYDRA',
        cost: 1_800_000_000,
        heat: 24,
        profitBonus: 0.20,
        pinballBonus: 0,
        stockGrant: { weapon: WeaponType.HYDRA, quantity: 3 },
        blurb: 'Gold-plated steam room & champagne vault. Billed under “force resilience.”',
        color: 0xff6b8b
    }
];

export const PR_STUNTS: PRStuntDef[] = [
    {
        id: 'charity_gala',
        name: 'BLACK-TIE CHARITY GALA',
        cost: 250_000_000,
        heatReduction: 28,
        readinessGain: 3,
        nextFyPinballBonus: 0,
        blurb: 'Spend $250M on champagne & ice sculptures to raise $14,000 for awareness.',
        headline: 'McLean Gala Praised for Raising Nearly Enough for One Folding Chair'
    },
    {
        id: 'think_tank_wing',
        name: 'ENDOW “INDEPENDENT” THINK TANK',
        cost: 480_000_000,
        heatReduction: 44,
        readinessGain: 2,
        nextFyPinballBonus: 0.15,
        blurb: 'Commission a 300-page whitepaper proving your driveways deter adversaries.',
        headline: 'Independent Study Concludes McLean Helipads Are Vital to Deterrence'
    },
    {
        id: 'zoning_amnesty',
        name: 'DECLARE “HISTORIC LANDMARK”',
        cost: 150_000_000,
        heatReduction: 18,
        readinessGain: 5,
        nextFyPinballBonus: 0,
        blurb: 'Classify your 2026 marble patio as a Heritage Site. Instant tax & audit shield.',
        headline: 'Newly Poured Contractor Patio Granted Federal Heritage Protection'
    }
];

export const ZONING_QUOTES = [
    '“Approved unanimously after a brief tour of the wine cellar.” — McLean Zoning Board',
    '“Technically, a 14-car garage counts as surge logistics capacity.” — Outside Counsel',
    '“Neighbors who objected have been offered generous consulting retainers.” — HOA Chair',
    '“We didn’t rezone the park; we upgraded it to an executive perimeter.” — Press Office',
    '“Every square foot of Italian marble represents peace through overmatch.” — Keynote Speech'
];

export const DISTRICTS: DistrictDef[] = [
    { id: 'original', name: 'ORIGINAL ESTATE', unlockAt: 0, color: 0x4f7d54, subtitle: 'ONE TASTEFULLY DEFENSIBLE MANSION', capacity: 4 },
    { id: 'culdesac', name: 'CUL-DE-SAC OF NECESSITY', unlockAt: 3, color: 0x658f59, subtitle: 'THREE HOMES, ZERO QUESTIONS', capacity: 6 },
    { id: 'procurement', name: 'GATED PROCUREMENT HEIGHTS', unlockAt: 8, color: 0x847a4b, subtitle: 'ACCESS RESTRICTED FOR SECURITY', capacity: 8 },
    { id: 'heli', name: 'HELICOPTER ENCLAVE', unlockAt: 16, color: 0x73546e, subtitle: 'NOW WITH STRATEGIC AIRLIFT', capacity: 8 },
    { id: 'club', name: 'COUNTRY CLUB CORRIDOR', unlockAt: 28, color: 0x5a6e4a, subtitle: 'MEMBERSHIP IS A LINE ITEM', capacity: 10 },
    { id: 'greater', name: 'GREATER MCLEAN ESTATE ZONE', unlockAt: 40, color: 0x5a667d, subtitle: 'THE MAP HAS BEEN REZONED', capacity: 12 }
];

export const INFRA_UNLOCKS: InfraUnlock[] = [
    { id: 'road', label: 'PRIVATE ROAD NETWORK', unlockAt: 2, frame: 0 },
    { id: 'pool', label: 'CLASSIFIED POOLS', unlockAt: 5, frame: 1 },
    { id: 'gate', label: 'SECURITY GATES', unlockAt: 8, frame: 2 },
    { id: 'helicopter', label: 'HELICOPTER FLEET', unlockAt: 16, frame: 3 },
    { id: 'terminal', label: 'PRIVATE TERMINAL', unlockAt: 28, frame: 4 },
    { id: 'command', label: 'COMMAND ENCROACHMENT', unlockAt: 40, frame: 5 }
];

export interface EstateRecord {
    index: number;
    variantId: string;
    districtId: string;
    fiscalYear: number;
    program: string;
    amenities?: string[];
}
