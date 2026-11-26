type ArcadePreferences = { holdFire: boolean; haptics: boolean; reducedMotion: boolean; leftHanded: boolean };
const key = 'warrr_arcade_preferences_v1';
const defaults: ArcadePreferences = { holdFire: true, haptics: true, leftHanded: false, reducedMotion: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches };
export const arcadePreferences: ArcadePreferences = { ...defaults };
try { const saved = JSON.parse(localStorage.getItem(key) ?? '{}'); for (const k of Object.keys(defaults) as (keyof ArcadePreferences)[]) if (typeof saved[k] === 'boolean') arcadePreferences[k] = saved[k]; } catch { /* optional preferences */ }
export function setArcadePreference(k: keyof ArcadePreferences, value: boolean) { arcadePreferences[k] = value; try { localStorage.setItem(key, JSON.stringify(arcadePreferences)); } catch { /* unavailable storage */ } }
let lastHaptic = -Infinity;
export function pulseHaptic(ms: number) { const now = Date.now(); if (!arcadePreferences.haptics || now - lastHaptic < 65) return; lastHaptic = now; try { if (typeof navigator !== 'undefined') navigator.vibrate?.(ms); } catch { /* unsupported platform */ } }
