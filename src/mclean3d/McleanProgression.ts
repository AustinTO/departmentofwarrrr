export interface MacroLandmarks {
  surveySite: boolean;
  gatehouse: boolean;
  culDeSac: boolean;
  motorcade: boolean;
  yachtDock: boolean;
  countryClub: boolean;
  helipad: boolean;
  runway: boolean;
  executiveJet: boolean;
  goldenMonument: boolean;
}

export interface McleanGrowthStage {
  tier: number;
  title: string;
  subtitle: string;
  minEstates: number;
  nextMilestoneAt: number | null;
  nextMilestoneLabel: string;
  clearedRadius: number;
  landmarks: MacroLandmarks;
}

export interface ParcelPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  terrace: number;
}

export interface OpticsAtmosphere {
  status: 'DISCREET' | 'NOSY PRESS' | 'IG SUBPOENA' | 'SCANDAL';
  skyTop: string;
  skyBottom: string;
  fogColor: string;
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  ambientColor: string;
  ambientIntensity: number;
  pressVans: number;
  igBlimp: boolean;
  pressChoppers: number;
  banner: string;
}

export const MACRO_MILESTONES = [
  { at: 0, label: 'Timber Parcel & Zoning Billboard' },
  { at: 1, label: 'Security Gatehouse & Entry Boulevard' },
  { at: 3, label: 'Cul-de-Sac, VIP Motorcade & Potomac Yacht Dock' },
  { at: 6, label: 'Terraced Hillside, Country Club & Tennis Court' },
  { at: 11, label: 'Illuminated Helipad & Executive Chopper Patrol' },
  { at: 16, label: 'Private Runway, Untraceable Jet & Golden Monument' },
] as const;

/** Deterministic rolling Virginia hillside elevation around the Potomac River valley. */
export function terrainHeight(x: number, z: number): number {
  const distFromCenter = Math.hypot(x, z);
  // Carve the Potomac River valley along the northeast corridor (x + z < -11 or x > 14, z < -4)
  const riverCenter = riverCenterX(z);
  const riverDist = Math.abs(x - riverCenter);
  const riverCarve = riverDist < 5.5 ? -1.45 * Math.cos((riverDist / 5.5) * (Math.PI / 2)) : 0;

  // Flat plateau around the central enclave, rising gently into wooded hills on the west/south
  const ridge = Math.max(0, (distFromCenter - 11.5) * 0.14);
  const hillWave =
    Math.sin(x * 0.14 + 0.6) * Math.cos(z * 0.12 - 0.3) * 0.55 +
    Math.sin(x * 0.06 - z * 0.09) * 0.45;
  const plateauFlatten = Math.min(1, Math.max(0, (distFromCenter - 8.5) / 8));
  // West hillside terrace steps up gracefully for mid/late-game compounds
  const westTerrace = x < -4.5 ? Math.min(1.35, (-4.5 - x) * 0.11) : 0;

  return Math.max(-1.45, riverCarve + westTerrace + (ridge + hillWave) * plateauFlatten);
}

/** Meandering Potomac River centerline X coordinate for a given Z. */
export function riverCenterX(z: number): number {
  return 16.5 + Math.sin(z * 0.09) * 2.4 - z * 0.18;
}

export function resolveGrowthStage(mansionsBuilt: number): McleanGrowthStage {
  const count = Math.max(0, Math.floor(mansionsBuilt));
  const landmarks: MacroLandmarks = {
    surveySite: count === 0,
    gatehouse: count >= 1,
    culDeSac: count >= 3,
    motorcade: count >= 3,
    yachtDock: count >= 3,
    countryClub: count >= 6,
    helipad: count >= 11,
    runway: count >= 16,
    executiveJet: count >= 16,
    goldenMonument: count >= 16,
  };

  if (count === 0) {
    return {
      tier: 0,
      title: 'UNDEVELOPED VIRGINIA TIMBER',
      subtitle: 'Survey stakes planted. Zoning board pre-bribed.',
      minEstates: 0,
      nextMilestoneAt: 1,
      nextMilestoneLabel: '1 estate: Security Gatehouse & Compound #1',
      clearedRadius: 4.2,
      landmarks,
    };
  }
  if (count < 3) {
    return {
      tier: 1,
      title: 'GATED STARTER COMPOUND',
      subtitle: 'Private driveway paved. Guard booth operational.',
      minEstates: 1,
      nextMilestoneAt: 3,
      nextMilestoneLabel: '3 estates: Cul-de-Sac, VIP Motorcade & Potomac Yacht Dock',
      clearedRadius: 8.5,
      landmarks,
    };
  }
  if (count < 6) {
    return {
      tier: 2,
      title: 'EXECUTIVE CUL-DE-SAC',
      subtitle: 'Black SUV motorcade active. Yacht moored on the Potomac.',
      minEstates: 3,
      nextMilestoneAt: 6,
      nextMilestoneLabel: '6 estates: Terraced Hillside & Country Club Annex',
      clearedRadius: 12.2,
      landmarks,
    };
  }
  if (count < 11) {
    return {
      tier: 3,
      title: 'PROCUREMENT HEIGHTS ENCLAVE',
      subtitle: 'Private tennis court, putting green & terraced estates online.',
      minEstates: 6,
      nextMilestoneAt: 11,
      nextMilestoneLabel: '11 estates: Illuminated Helipad & Executive Chopper',
      clearedRadius: 15.6,
      landmarks,
    };
  }
  if (count < 16) {
    return {
      tier: 4,
      title: 'BELTWAY AIRLIFT CORRIDOR',
      subtitle: 'Zero commute: executive helicopter patrolling the Potomac.',
      minEstates: 11,
      nextMilestoneAt: 16,
      nextMilestoneLabel: '16 estates: Private Runway, Stealth Jet & Golden Monument',
      clearedRadius: 18.8,
      landmarks,
    };
  }
  return {
    tier: 5,
    title: 'SOVEREIGN CONTRACTOR PRINCIPALITY',
    subtitle: 'Private runway, untraceable jet & golden deterrence roundabout.',
    minEstates: 16,
    nextMilestoneAt: null,
    nextMilestoneLabel: 'Entire Fairfax County rezoned to Executive Deterrence',
    clearedRadius: 23.0,
    landmarks,
  };
}

// Hand-curated non-overlapping 3D estate parcels spiraling from the central cul-de-sac
// onto the scenic river bluff and western hillside terraces.
const CURATED_PARCELS: ReadonlyArray<{ x: number; z: number; yaw: number; terrace: number }> = [
  { x: -1.8, z: 2.2, yaw: 0.25, terrace: 0 },
  { x: 3.4, z: 1.8, yaw: -0.4, terrace: 0 },
  { x: -3.2, z: -2.4, yaw: 0.72, terrace: 0 },
  { x: 2.4, z: -3.1, yaw: -0.65, terrace: 0 },
  { x: 6.8, z: -0.4, yaw: -1.25, terrace: 0 },
  { x: -6.2, z: 4.2, yaw: 0.52, terrace: 1 },
  { x: -7.6, z: -0.6, yaw: 1.15, terrace: 1 },
  { x: -6.8, z: -5.4, yaw: 0.95, terrace: 1 },
  { x: 6.4, z: -5.8, yaw: -1.05, terrace: 1 },
  { x: 8.4, z: 4.4, yaw: -1.45, terrace: 1 },
  { x: -2.2, z: -7.6, yaw: 0.12, terrace: 1 },
  { x: 2.6, z: -8.2, yaw: -0.22, terrace: 1 },
  { x: -10.8, z: 2.8, yaw: 1.32, terrace: 2 },
  { x: -11.4, z: -2.8, yaw: 1.48, terrace: 2 },
  { x: -10.2, z: -8.2, yaw: 0.88, terrace: 2 },
  { x: -5.8, z: -11.0, yaw: 0.35, terrace: 2 },
  { x: 0.4, z: -12.0, yaw: -0.1, terrace: 2 },
  { x: 5.8, z: -10.8, yaw: -0.68, terrace: 2 },
  { x: 10.6, z: -3.4, yaw: -1.38, terrace: 2 },
  { x: 11.4, z: 2.2, yaw: -1.62, terrace: 2 },
  { x: -10.0, z: 8.0, yaw: 0.78, terrace: 2 },
  { x: -5.2, z: 9.2, yaw: 0.25, terrace: 2 },
  { x: 5.2, z: 9.0, yaw: -0.35, terrace: 2 },
  { x: 9.8, z: 7.8, yaw: -0.82, terrace: 2 },
];

export function parcelTransform(index: number): ParcelPlacement {
  if (index < CURATED_PARCELS.length) {
    const p = CURATED_PARCELS[index];
    return {
      x: p.x,
      y: terrainHeight(p.x, p.z),
      z: p.z,
      yaw: p.yaw,
      terrace: p.terrace,
    };
  }
  // Golden-angle outer estate ring for ultra-late fiscal years (25+ estates)
  const extra = index - CURATED_PARCELS.length;
  const angle = 2.1 + extra * 0.72;
  const radius = 14.5 + Math.floor(extra / 8) * 3.8;
  // Keep clear of the Potomac river channel on the east side
  const rawX = Math.cos(angle) * radius;
  const z = Math.sin(angle) * radius;
  const maxSafeX = riverCenterX(z) - 6.2;
  const x = Math.min(rawX, maxSafeX);
  return {
    x,
    y: terrainHeight(x, z),
    z,
    yaw: Math.atan2(-x, -z),
    terrace: 3,
  };
}

export function resolveOpticsAtmosphere(heat: number): OpticsAtmosphere {
  const clamped = Math.max(0, Math.min(100, Math.round(heat)));
  if (clamped >= 100) {
    return {
      status: 'SCANDAL',
      skyTop: '#240c16',
      skyBottom: '#6a2320',
      fogColor: '#3a1619',
      fogDensity: 0.017,
      sunColor: '#ff7a52',
      sunIntensity: 1.9,
      ambientColor: '#a65c5c',
      ambientIntensity: 0.95,
      pressVans: 3,
      igBlimp: true,
      pressChoppers: 1,
      banner: 'FRONT-PAGE SCANDAL: PRESS CHOPPERS CIRCLING • RUN A PR STUNT TO COOL OPTICS',
    };
  }
  if (clamped >= 70) {
    return {
      status: 'IG SUBPOENA',
      skyTop: '#162038',
      skyBottom: '#78483c',
      fogColor: '#312536',
      fogDensity: 0.014,
      sunColor: '#ffb16b',
      sunIntensity: 2.2,
      ambientColor: '#9fb0cc',
      ambientIntensity: 1.0,
      pressVans: 2,
      igBlimp: true,
      pressChoppers: 0,
      banner: 'IG AUDIT BLIMP OVERHEAD: SEARCHLIGHT SWEEPING DRIVEWAYS',
    };
  }
  if (clamped >= 35) {
    return {
      status: 'NOSY PRESS',
      skyTop: '#274d78',
      skyBottom: '#e5a96b',
      fogColor: '#6d6b6e',
      fogDensity: 0.011,
      sunColor: '#ffd18a',
      sunIntensity: 2.7,
      ambientColor: '#bfd4e8',
      ambientIntensity: 1.15,
      pressVans: 2,
      igBlimp: false,
      pressChoppers: 0,
      banner: 'NOSY PRESS OUTSIDE GATEHOUSE: SATELLITE VANS COUNTING HELIPADS',
    };
  }
  return {
    status: 'DISCREET',
    skyTop: '#29659e',
    skyBottom: '#f2c88b',
    fogColor: '#8eb2be',
    fogDensity: 0.0085,
    sunColor: '#ffe6b5',
    sunIntensity: 3.1,
    ambientColor: '#cde8f5',
    ambientIntensity: 1.3,
    pressVans: 0,
    igBlimp: false,
    pressChoppers: 0,
    banner: 'GOLDEN HOUR IN MCLEAN: ZONING BOARD UNANIMOUSLY COOPERATIVE',
  };
}
