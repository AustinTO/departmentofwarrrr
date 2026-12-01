import { WeaponType } from '../game/config';
/** Explicit shot identity, shared by rules and player-facing instructions. */
export function weaponForShot(id: string, ramp = false): WeaponType {
    if (ramp || id === 'supplemental' || id === 'budget-printer') return WeaponType.HYDRA;
    if (id === 'black-budget' || id === 'classified') return WeaponType.RAILGUN;
    if (id === 'spinner' || id.startsWith('war-chest-') || id.startsWith('classified-transfer')) return WeaponType.SEEKER;
    if (id === 'contract-award' || id === 'sole-source' || id === 'emergency-funding') return WeaponType.INTERCEPTOR_BLOCK_II;
    return WeaponType.INTERCEPTOR;
}
