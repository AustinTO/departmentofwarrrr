
// A collection of satirical news headlines for the ticker.
import { currentRun } from '../state/RunState';
export const headlines = [
    "Stock price of drone manufacturer soars after rogue drone 'accidentally' destroys competitor's factory.",
    "General promotes son-in-law's startup for 'revolutionary' new camo pattern that looks suspiciously like his couch.",
    "Pentagon announces new 'transparent' accounting system; all records now stored on a single, unplugged Etch A Sketch.",
    "New fighter jet cost overruns blamed on 'deluxe Corinthian leather' for pilot seats.",
    "'We need more power,' says Admiral, unveils plans for a battleship powered by a black hole.",
    "Recruitment crisis solved: Army offers 'guaranteed non-combat' roles as professional gamers.",
    "Local resident complains about noise from new stealth bomber; is never seen again.",
    "Study finds that 90% of military spending is on PowerPoint presentations.",
    "'It's not a bug, it's a feature,' says developer of new tank that can only turn left.",
    "Contractor caught charging Pentagon $10,000 for a hammer; claims it was a 'very tactical' hammer.",
    "To save money, Navy replaces sailors with Roomba vacuum cleaners.",
    "Space Force now officially accepting applications from aliens.",
    "'We are not at war, we are in a state of kinetic diplomacy,' says press secretary.",
    "McLean zoning board approves 14th private helipad after 'urgent national security driveway' filing.",
    "Pentagon unveils $4.2B AI toaster that successfully identifies 62% of bread as 'potential swarm threat.'",
    "Defense contractor stock rallies 18% after announcing new missile will arrive 'fashionably late in FY2034.'",
    "Subcommittee applauds itself for spending $90M to study why procurement studies cost $90M."
];

export function campaignHeadlines(): string[] {
    const metrics = currentRun.combatMetrics;
    const reactive = [
        `FY${currentRun.currentFY} readiness stands at ${Math.floor(currentRun.globalReadiness)}%; officials describe the trend as “directionally classified.”`,
        `${metrics.threatsDefeated} threats defeated; ${metrics.alliedContactsSpared} allied contacts spared. The scoreboard has been submitted for review.`,
        currentRun.mcleanOpticsHeat >= 65 ? `McLean Optics Heat hits ${currentRun.mcleanOpticsHeat}/100 as reporters count private helipads from Google Earth.` : '',
        currentRun.lastEventConsequence ? `Hearing consequence: ${currentRun.lastEventConsequence}` : ''
    ].filter(Boolean);
    const headline = headlines[Math.floor(currentRun.nextRandom() * headlines.length)];
    return [headline, ...reactive];
}
