import { currentRun } from '../state/RunState';

const templates = [
    {
        headline: 'Department Reports {readiness}% Readiness After Record Investment',
        body: 'In FY{FY}, under the {doctrine} framework, officials reported {readiness}% global readiness after spending {burn}. Contractor profit reached {profit}, producing {mansions} McLean estates. The Department called the result “fully aligned with the metric.” {callback}'
    },
    {
        headline: 'Audit Finds {allies} Allied Contacts Unharmed; Review Declared Ongoing',
        body: 'The annual operation recorded {threats} threats defeated and {allies} allied contacts spared. Taxpayer burn totaled {burn}; contractor profit reached {profit}. Officials confirmed {mansions} executive estates and said the review would continue until the findings improved. {callback}'
    },
    {
        headline: 'Strategic Year Concludes With {threats} Threats Defeated',
        body: 'The Department of WARRR concluded FY{FY} with {threats} threats defeated, {readiness}% readiness, and {alliesHit} allied contacts struck. The campaign has spent {burn}, generated {profit} in contractor profit, and built {mansions} mansions. {callback}'
    },
    {
        headline: 'McLean Real Estate Surges as FY{FY} Appropriations Clear Committee',
        body: 'Following {burn} in cumulative taxpayer outlays and {profit} in realized contractor margin, McLean celebrated its {mansions} executive estates. Spokespeople insisted that {doctrine} “remains the gold standard for fiscally energetic deterrence.” {callback}'
    },
    {
        headline: 'Pentagon Declares {readiness}% Readiness “Statistically Indistinguishable From Victory”',
        body: 'With {threats} hostile contacts neutralized across FY{FY}, leadership praised the {doctrine} posture and noted {allies} allied couriers cleared safely. Analysts projected {mansions} mansions would require additional driveway appropriations. {callback}'
    },
    {
        headline: 'Bipartisan Panel Praises {burn} Outlay as “A Down Payment on Future Hearings”',
        body: 'Lawmakers hailed the Department’s {profit} contractor surplus while requesting an urgent supplemental to investigate why {alliesHit} allied incidents occurred alongside {threats} successful intercepts. Global readiness holds at {readiness}%. {callback}'
    }
];

function formatCurrency(amount: number): string {
    if (amount >= 1_000_000_000_000) return `$${(amount / 1_000_000_000_000).toFixed(2)}T`;
    if (amount >= 1_000_000_000) return `$${(amount / 1_000_000_000).toFixed(2)}B`;
    if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(2)}M`;
    return `$${Math.round(amount).toLocaleString()}`;
}

export function generatePressRelease(): { headline: string; body: string } {
    const metrics = currentRun.combatMetrics;
    const candidates = templates.filter((template) => template.headline !== currentRun.lastPressReleaseHeadline);
    const template = candidates[Math.floor(currentRun.nextRandom() * candidates.length)] || templates[0];
    const callback = currentRun.lastEventConsequence
        ? `Officials also noted: “${currentRun.lastEventConsequence}”`
        : 'No hearing-related operational consequences were reported.';
    const values: Record<string, string> = {
        FY: String(currentRun.currentFY),
        readiness: String(Math.floor(currentRun.globalReadiness)),
        burn: formatCurrency(currentRun.taxpayerBurn),
        profit: formatCurrency(currentRun.contractorProfit),
        mansions: String(currentRun.mansionsBuilt),
        threats: String(metrics.threatsDefeated),
        allies: String(metrics.alliedContactsSpared),
        alliesHit: String(metrics.alliedContactsHit),
        doctrine: currentRun.activeDoctrine?.name ?? 'INTERIM CONTINUING RESOLUTION',
        callback
    };
    const fill = (text: string) => text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '0');
    currentRun.lastPressReleaseHeadline = template.headline;
    currentRun.save();
    return { headline: fill(template.headline), body: fill(template.body) };
}
