import { WeaponType } from '../game/config';
export type HearingMode = 'printer' | 'no-bid' | 'audit' | 'revolving-door' | 'multiball' | 'recess' | 'wizard';
/** Explicit shot identity, shared by rules and player-facing instructions. */
export function weaponForShot(id: string, ramp = false): WeaponType {
    if (ramp || id === 'supplemental') return WeaponType.HYDRA;
    if (id === 'black-budget' || id === 'classified') return WeaponType.RAILGUN;
    if (id === 'spinner' || id.startsWith('classified-transfer')) return WeaponType.SEEKER;
    if (id === 'contract-award' || id === 'sole-source' || id === 'emergency-funding') return WeaponType.INTERCEPTOR_BLOCK_II;
    return WeaponType.INTERCEPTOR;
}
export const modeNames: Record<HearingMode, string> = { printer: 'MONEY PRINTER', 'no-bid': 'NO-BID BONANZA', audit: 'AUDIT EVASION', 'revolving-door': 'REVOLVING DOOR', multiball: 'EMERGENCY MULTIBALL', recess: 'CONGRESSIONAL RECESS', wizard: 'BLANK CHECK' };
