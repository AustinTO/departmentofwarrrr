import { currentRun } from '../state/RunState';
import {
    DISTRICTS,
    ESTATE_AMENITIES,
    INFRA_UNLOCKS,
    MANSION_VARIANTS,
    PR_STUNTS,
    type DistrictDef,
    type EstateAmenity,
    type EstateRecord,
    type InfraUnlock,
    type MansionVariant,
    type PRStuntDef
} from '../data/mansions';

const PROGRAMS = [
    'Freedom Shield Block II',
    'Silent Shield Sustainment',
    'Emergency Supplemental Bridge',
    'Overmatch Initiative Spares',
    'Cost-Plus Continuity Package',
    'Strategic Pivot Realignment'
];

export type OpticsStatus = 'DISCREET' | 'NOSY PRESS' | 'IG SUBPOENA' | 'SCANDAL';

export interface MansionBonuses {
    profitMultiplier: number;
    pinballValueMultiplier: number;
    totalAmenities: number;
    opticsHeat: number;
    opticsStatus: OpticsStatus;
    hasHelipad: boolean;
}

/** Estate map logic: districts, ledger, infrastructure, vanity amenities, PR stunts & campaign perks. */
export class MansionSystem {
    /** Credit 30% of newly realized contractor profit into the McLean Executive Slush Fund. */
    syncSlushFund(): number {
        const delta = Math.max(0, currentRun.contractorProfit - currentRun.mcleanProfitCredited);
        if (delta <= 0) return 0;
        const credit = Math.round(delta * 0.3);
        currentRun.executiveWealth += credit;
        currentRun.mcleanProfitCredited = currentRun.contractorProfit;
        return credit;
    }

    reconcile(): EstateRecord[] {
        this.syncSlushFund();
        const before = currentRun.mansionsBuilt;
        currentRun.reconcileMansions();
        const after = currentRun.mansionsBuilt;
        const created: EstateRecord[] = [];

        for (let index = before; index < after; index++) {
            const record = this.buildRecord(index);
            currentRun.estateLedger.push(record);
            created.push(record);
            // Each new estate naturally attracts a little Beltway gossip.
            currentRun.mcleanOpticsHeat = Math.min(100, currentRun.mcleanOpticsHeat + 4);
        }
        return created;
    }

    buildRecord(index: number): EstateRecord {
        const district = this.districtForIndex(index);
        const variant = this.pickVariant(district.id, index);
        return {
            index,
            variantId: variant.id,
            districtId: district.id,
            fiscalYear: currentRun.currentFY,
            program: PROGRAMS[index % PROGRAMS.length],
            amenities: []
        };
    }

    ensureLedger(): void {
        while (currentRun.estateLedger.length < currentRun.mansionsBuilt) {
            currentRun.estateLedger.push(this.buildRecord(currentRun.estateLedger.length));
        }
        if (currentRun.estateLedger.length > currentRun.mansionsBuilt) {
            currentRun.estateLedger = currentRun.estateLedger.slice(0, currentRun.mansionsBuilt);
        }
        currentRun.estateLedger.forEach((estate) => {
            if (!Array.isArray(estate.amenities)) estate.amenities = [];
        });
    }

    amenityById(id: string): EstateAmenity | undefined {
        return ESTATE_AMENITIES.find((a) => a.id === id);
    }

    prStuntById(id: string): PRStuntDef | undefined {
        return PR_STUNTS.find((s) => s.id === id);
    }

    /** Bolt a cynical luxury amenity onto a specific McLean estate. */
    installAmenity(estateIndex: number, amenityId: string): { ok: boolean; scandal: boolean; message: string } {
        this.ensureLedger();
        const estate = currentRun.estateLedger[estateIndex];
        const amenity = this.amenityById(amenityId);
        if (!estate || !amenity) return { ok: false, scandal: false, message: 'Estate or amenity not found.' };
        const installed = estate.amenities ?? [];
        if (installed.includes(amenityId)) {
            return { ok: false, scandal: false, message: `${amenity.name} is already installed here.` };
        }
        if (currentRun.executiveWealth < amenity.cost) {
            return { ok: false, scandal: false, message: 'Insufficient Executive Slush Fund.' };
        }

        currentRun.executiveWealth -= amenity.cost;
        installed.push(amenityId);
        estate.amenities = installed;

        if (amenity.stockGrant) {
            const active = currentRun.theaters.active;
            active.inventory[amenity.stockGrant.weapon] =
                (active.inventory[amenity.stockGrant.weapon] || 0) + amenity.stockGrant.quantity;
        }

        const prevHeat = currentRun.mcleanOpticsHeat;
        currentRun.mcleanOpticsHeat = Math.min(100, currentRun.mcleanOpticsHeat + amenity.heat);
        let scandal = false;
        if (prevHeat < 100 && currentRun.mcleanOpticsHeat >= 100) {
            scandal = true;
            Object.values(currentRun.theaters).forEach((t) => {
                t.readiness = Math.max(0, t.readiness - 4);
            });
            currentRun.updateGlobalReadiness();
            currentRun.lastEventConsequence = `FRONT-PAGE SCANDAL: ${amenity.name} triggered an emergency Inspector General inquiry (-4% readiness).`;
        }

        currentRun.save();
        return {
            ok: true,
            scandal,
            message: scandal
                ? `${amenity.name} installed — FRONT-PAGE SCANDAL! (-4% readiness)`
                : `${amenity.name} installed! ${amenity.tag}`
        };
    }

    /** Swap an estate's architectural blueprint style. */
    setEstateVariant(estateIndex: number, variantId: string): boolean {
        this.ensureLedger();
        const estate = currentRun.estateLedger[estateIndex];
        if (!estate || !MANSION_VARIANTS.some((v) => v.id === variantId)) return false;
        estate.variantId = variantId;
        currentRun.save();
        return true;
    }

    /** Execute a cynical PR laundering stunt to cool Optics Heat & gain favors. */
    runPRStunt(stuntId: string): { ok: boolean; message: string } {
        const stunt = this.prStuntById(stuntId);
        if (!stunt) return { ok: false, message: 'Unknown PR operation.' };
        if (currentRun.executiveWealth < stunt.cost) {
            return { ok: false, message: 'Insufficient Executive Slush Fund.' };
        }

        currentRun.executiveWealth -= stunt.cost;
        currentRun.mcleanOpticsHeat = Math.max(0, currentRun.mcleanOpticsHeat - stunt.heatReduction);
        if (stunt.readinessGain > 0) {
            Object.values(currentRun.theaters).forEach((t) => {
                t.readiness = Math.min(100, t.readiness + stunt.readinessGain);
            });
            currentRun.updateGlobalReadiness();
        }
        if (stunt.nextFyPinballBonus > 0) {
            currentRun.mcleanNextFYPinballBonus = Math.min(0.45, currentRun.mcleanNextFYPinballBonus + stunt.nextFyPinballBonus);
        }
        currentRun.lastEventConsequence = stunt.headline;
        currentRun.save();
        return { ok: true, message: `${stunt.name} complete — Optics Heat -${stunt.heatReduction}` };
    }

    /** Aggregate live gameplay bonuses from your McLean compound. */
    getBonuses(): MansionBonuses {
        let profitBonus = currentRun.mansionsBuilt * 0.03;
        let pinballBonus = currentRun.mcleanNextFYPinballBonus;
        let totalAmenities = 0;
        let hasHelipad = currentRun.mansionsBuilt >= 16;

        for (const estate of currentRun.estateLedger) {
            if (estate.variantId === 'helipad' || estate.variantId === 'terminal') hasHelipad = true;
            for (const id of estate.amenities ?? []) {
                const a = this.amenityById(id);
                if (!a) continue;
                totalAmenities++;
                profitBonus += a.profitBonus;
                pinballBonus += a.pinballBonus;
                if (id === 'nobid_helipad') hasHelipad = true;
            }
        }

        const heat = currentRun.mcleanOpticsHeat;
        const opticsStatus: OpticsStatus =
            heat >= 100 ? 'SCANDAL'
                : heat >= 70 ? 'IG SUBPOENA'
                    : heat >= 35 ? 'NOSY PRESS'
                        : 'DISCREET';

        return {
            profitMultiplier: Number((1 + profitBonus).toFixed(3)),
            pinballValueMultiplier: Number((1 + pinballBonus).toFixed(3)),
            totalAmenities,
            opticsHeat: heat,
            opticsStatus,
            hasHelipad
        };
    }

    districtForIndex(index: number): DistrictDef {
        let chosen = DISTRICTS[0];
        for (const district of DISTRICTS) {
            if (index >= district.unlockAt) chosen = district;
        }
        return chosen;
    }

    pickVariant(districtId: string, index: number): MansionVariant {
        const preferred = MANSION_VARIANTS.filter((variant) => variant.districts.includes(districtId));
        const pool = preferred.length > 0 ? preferred : MANSION_VARIANTS;
        return pool[index % pool.length];
    }

    variantById(id: string): MansionVariant {
        return MANSION_VARIANTS.find((variant) => variant.id === id) ?? MANSION_VARIANTS[0];
    }

    unlockedDistricts(built = currentRun.mansionsBuilt): DistrictDef[] {
        return DISTRICTS.filter((district) => district.unlockAt <= built);
    }

    nextDistrict(built = currentRun.mansionsBuilt): DistrictDef | undefined {
        return DISTRICTS.find((district) => district.unlockAt > built);
    }

    unlockedInfra(built = currentRun.mansionsBuilt): InfraUnlock[] {
        return INFRA_UNLOCKS.filter((item) => item.unlockAt <= built);
    }

    estatesInDistrict(districtId: string): EstateRecord[] {
        this.ensureLedger();
        return currentRun.estateLedger.filter((estate) => estate.districtId === districtId);
    }

    /** Visible individual lots vs summarized overflow for dense districts. */
    visibleEstates(districtId: string): { visible: EstateRecord[]; overflow: number } {
        const district = DISTRICTS.find((entry) => entry.id === districtId) ?? DISTRICTS[0];
        const all = this.estatesInDistrict(districtId);
        const visible = all.slice(-district.capacity);
        return { visible, overflow: Math.max(0, all.length - visible.length) };
    }

    latestBuild(): EstateRecord | undefined {
        this.ensureLedger();
        return currentRun.estateLedger[currentRun.estateLedger.length - 1];
    }
}

export const mansionSystem = new MansionSystem();
