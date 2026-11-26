import { describe, expect, it } from 'vitest';
import { WeaponType } from '../game/config';
import { weaponForShot } from './ShotRewards';
describe('shot rewards', () => { it('routes unique skill shots to distinct campaign munitions', () => { expect(weaponForShot('spinner')).toBe(WeaponType.SEEKER); expect(weaponForShot('black-budget')).toBe(WeaponType.RAILGUN); expect(weaponForShot('contract-award')).toBe(WeaponType.INTERCEPTOR_BLOCK_II); expect(weaponForShot('supplemental', true)).toBe(WeaponType.HYDRA); expect(weaponForShot('cost-overrun')).toBe(WeaponType.INTERCEPTOR); }); });
