import * as Phaser from 'phaser';
import { currentRun } from '../state/RunState';
import { ProductionSystem } from '../game/ProductionSystem';
import { WeaponType } from '../game/config';
import { audioManager } from '../managers/AudioManager';

function improveReadiness(amount: number) {
    Object.values(currentRun.theaters).forEach((theater) => {
        theater.readiness = Math.min(100, theater.readiness + amount);
    });
    currentRun.updateGlobalReadiness();
}

export class EventScene extends Phaser.Scene {
    constructor() {
        super('EventScene');
    }

    create() {
        const { width, height } = this.scale;

        this.add.image(width / 2, height / 2, 'event_bg').setDisplaySize(width, height);
        this.add.rectangle(0, 0, width, height, 0x040910, 0.68).setOrigin(0);

        this.add.text(width / 2, 118, `SUBCOMMITTEE ON APPROPRIATIONS  •  FY ${currentRun.currentFY}`, {
            fontSize: '20px', color: '#ffd166', fontStyle: 'bold', letterSpacing: 2
        }).setOrigin(0.5);

        this.add.text(width / 2, 182, 'CONGRESSIONAL HEARING', {
            fontSize: '56px',
            color: '#ffffff',
            fontStyle: 'bold',
            stroke: '#000000',
            strokeThickness: 8
        }).setOrigin(0.5);

        this.triggerRandomEvent(width, height);
    }

    private triggerRandomEvent(width: number, height: number) {
        const events = [
            {
                title: 'AUDIT SUCCESSFUL?',
                speaker: 'COMPTROLLER GENERAL',
                desc: 'The Pentagon failed another audit. $500M was "found" in the sofa cushions.',
                choices: [
                    { label: 'SPEND IT: +$500M burn, +$75M margin', consequence: 'The sofa-cushion audit will be cited as precedent.', effect: () => { currentRun.taxpayerBurn += 500000000; currentRun.contractorProfit += 75000000; } },
                    { label: 'RETURN IT: readiness +5 across theaters', consequence: 'Auditors expect the recovered funds to improve readiness.', effect: () => { improveReadiness(5); } }
                ]
            },
            {
                title: 'LOBBYIST GIFT',
                speaker: 'DEFENSE INDUSTRY LIAISON',
                desc: 'A donor sends you a new "Research and Development" yacht with optional radar.',
                choices: [
                    { label: 'ACCEPT: +$50M contractor margin', consequence: 'The yacht is now listed as a strategic asset.', effect: () => { currentRun.contractorProfit += 50000000; } },
                    { label: 'DECLINE: readiness +4', consequence: 'The declined gift earns a temporary readiness commendation.', effect: () => { improveReadiness(4); } }
                ]
            },
            {
                title: 'THREAT INFLATION',
                speaker: 'STRATEGIC THINK TANK',
                desc: 'A think tank claims party balloons are actually hypersonic stealth platforms.',
                choices: [
                    { label: 'BUY 10 SM-6: active stock +10', consequence: 'The balloon assessment will shape next year’s threat brief.', effect: () => {
                        const active = currentRun.theaters['active'];
                        active.inventory[WeaponType.INTERCEPTOR_BLOCK_II] =
                            (active.inventory[WeaponType.INTERCEPTOR_BLOCK_II] || 0) + 10;
                    } },
                    { label: 'CHALLENGE THE STUDY: readiness +6', consequence: 'The threat study is under review; readiness confidence improves.', effect: () => { improveReadiness(6); } }
                ]
            },
            {
                title: 'MIRV PILOT PROGRAM',
                speaker: 'SKUNKWORKS DIRECTOR',
                desc: 'Industry gifts a Hydra cluster demo loadout "strictly for evaluation".',
                choices: [
                    { label: 'ACCEPT: +4 HYDRA, unlock weapon', consequence: 'The Hydra demo is now a permanent line item.', effect: () => {
                        const active = currentRun.theaters.active;
                        active.inventory[WeaponType.HYDRA] = (active.inventory[WeaponType.HYDRA] || 0) + 4;
                        if (!currentRun.unlockedWeapons.includes(WeaponType.HYDRA)) {
                            currentRun.unlockedWeapons.push(WeaponType.HYDRA);
                        }
                        currentRun.syncUnlocks();
                    } },
                    { label: 'DECLINE: readiness +4', consequence: 'The pilot is deferred pending a cost effectiveness review.', effect: () => { improveReadiness(4); } }
                ]
            },
            {
                title: 'RAILGUN EARMARK',
                speaker: 'SENATE ARMED SERVICES CHAIR',
                desc: 'A senator sneaks electromagnetic kinetic funding into the agricultural bill.',
                choices: [
                    { label: 'ACCEPT: +8 RAILGUN, unlock weapon', consequence: 'Capacitor maintenance is now a recurring concern.', effect: () => {
                        const active = currentRun.theaters.active;
                        active.inventory[WeaponType.RAILGUN] = (active.inventory[WeaponType.RAILGUN] || 0) + 8;
                        if (!currentRun.unlockedWeapons.includes(WeaponType.RAILGUN)) {
                            currentRun.unlockedWeapons.push(WeaponType.RAILGUN);
                        }
                        currentRun.syncUnlocks();
                    } },
                    { label: 'REDIRECT FUNDS: readiness +4', consequence: 'The earmark was redirected to maintenance crews.', effect: () => { improveReadiness(4); } }
                ]
            },
            {
                title: 'SWARM SEEKER SHOWCASE',
                speaker: 'AUTONOMOUS SYSTEMS VP',
                desc: 'A contractor unveils micro-drones that hunt threats autonomously—and bill per wingbeat.',
                choices: [
                    { label: 'FIELD TEST: +5 SEEKER, unlock weapon', consequence: 'Autonomous swarms are now billed under office supplies.', effect: () => {
                        const active = currentRun.theaters.active;
                        active.inventory[WeaponType.SEEKER] = (active.inventory[WeaponType.SEEKER] || 0) + 5;
                        if (!currentRun.unlockedWeapons.includes(WeaponType.SEEKER)) {
                            currentRun.unlockedWeapons.push(WeaponType.SEEKER);
                        }
                        currentRun.syncUnlocks();
                    } },
                    { label: 'REQUEST SAFETY STUDY: readiness +5', consequence: 'Safety reviewers applauded the cautious timeline.', effect: () => { improveReadiness(5); } }
                ]
            },
            {
                title: 'TACTICAL COFFEE CUP SCANDAL',
                speaker: 'INVESTIGATIVE REPORTER',
                desc: 'Reporters discover $1,280 heated mugs in the command center. Congress demands answers.',
                choices: [
                    { label: 'REBRAND AS "THERMAL ASSETS": +$120M margin', consequence: 'The mugs are now classified as morale multipliers.', effect: () => { currentRun.taxpayerBurn += 800000000; currentRun.contractorProfit += 120000000; } },
                    { label: 'SWITCH TO THERMOSES: readiness +7', consequence: 'Crew morale dipped briefly, then stabilized.', effect: () => { improveReadiness(7); } }
                ]
            },
            {
                title: 'EMERGENCY SUPPLEMENTAL RIDER',
                speaker: 'APPROPRIATIONS WHIP',
                desc: 'At 2:14 AM, lawmakers offer a 400-page rider funding extra SM-3 interceptors.',
                choices: [
                    { label: 'SIGN WITHOUT READING: +25 SM-3, +$300M burn', consequence: 'Nobody read page 312, which funded a marble atrium.', effect: () => {
                        currentRun.theaters.active.inventory[WeaponType.INTERCEPTOR] = (currentRun.theaters.active.inventory[WeaponType.INTERCEPTOR] || 0) + 25;
                        currentRun.taxpayerBurn += 300000000;
                        currentRun.contractorProfit += 45000000;
                    } },
                    { label: 'DEMAND LINE-ITEM REVIEW: readiness +5', consequence: 'The bill was delayed until the next fiscal panic.', effect: () => { improveReadiness(5); } }
                ]
            },
            {
                title: 'DEFENSE MEGA-MERGER',
                speaker: 'ANTITRUST PANEL',
                desc: 'Your two largest missile vendors want to merge into "Global Synergy Dynamics."',
                choices: [
                    { label: 'APPROVE MERGER: +$180M contractor profit', consequence: 'Competition was streamlined down to one enthusiastic bidder.', effect: () => { currentRun.contractorProfit += 180000000; currentRun.taxpayerBurn += 1200000000; } },
                    { label: 'BLOCK MERGER: +15 SM-3 to Reserve, readiness +4', consequence: 'Rival vendors discounted spare stock out of spite.', effect: () => {
                        currentRun.theaters.reserve.inventory[WeaponType.INTERCEPTOR] = (currentRun.theaters.reserve.inventory[WeaponType.INTERCEPTOR] || 0) + 15;
                        improveReadiness(4);
                    } }
                ]
            },
            {
                title: 'WHISTLEBLOWER POWERPOINT',
                speaker: 'INSPECTOR GENERAL',
                desc: 'A 94-slide deck leaks showing 60% of missile budgets went to consulting retreats.',
                choices: [
                    { label: 'HIRE CONSULTANTS TO INVESTIGATE: +$95M margin', consequence: 'The investigation concluded more retreats were required.', effect: () => { currentRun.taxpayerBurn += 650000000; currentRun.contractorProfit += 95000000; } },
                    { label: 'IMPLEMENT REFORMS: readiness +8', consequence: 'Maintenance crews received actual spare parts for once.', effect: () => { improveReadiness(8); } }
                ]
            }
        ];

        const event = events[Math.floor(currentRun.nextRandom() * events.length)];

        // Dossier panel
        this.add.rectangle(width / 2, height / 2 - 40, width - 86, 520, 0x0d1d2a, 0.92)
            .setStrokeStyle(4, 0xd8b85e);

        this.add.text(width / 2, height / 2 - 235, `WITNESS: ${event.speaker}`, {
            fontSize: '20px', color: '#8fd7e8', fontStyle: 'bold', letterSpacing: 2
        }).setOrigin(0.5);

        this.add.text(width / 2, height / 2 - 160, event.title, {
            fontSize: '46px',
            color: '#ffd166',
            fontStyle: 'bold',
            align: 'center',
            wordWrap: { width: width - 160 }
        }).setOrigin(0.5);

        this.add.text(width / 2, height / 2 - 28, event.desc, {
            fontSize: '31px',
            color: '#f2f8fc',
            align: 'center',
            wordWrap: { width: width - 180 },
            lineSpacing: 8
        }).setOrigin(0.5);

        event.choices.forEach((choice, index) => {
            const y = height / 2 + 275 + index * 126;
            const fill = index === 0 ? 0x0c6b3d : 0x5c4616;
            const stroke = index === 0 ? 0xa8ff93 : 0xffd166;
            const button = this.add.rectangle(width / 2, y, Math.min(width - 80, 920), 100, fill, 0.96)
                .setStrokeStyle(3, stroke)
                .setInteractive({ useHandCursor: true });
            this.add.text(width / 2, y, choice.label, {
                fontSize: '26px', color: '#ffffff', fontStyle: 'bold', align: 'center', wordWrap: { width: width - 130 }
            }).setOrigin(0.5);
            button.on('pointerover', () => {
                audioManager.playSynth('ui_hover');
                button.setStrokeStyle(5, 0xffffff);
            });
            button.on('pointerout', () => button.setStrokeStyle(3, stroke));
            button.on('pointerdown', () => {
                audioManager.playSynth('hearing_gavel');
                choice.effect();
                currentRun.lastEventConsequence = choice.consequence;
                currentRun.eventHistory.push(`${currentRun.currentFY}: ${event.title} — ${choice.label}`);
                currentRun.eventHistory = currentRun.eventHistory.slice(-6);
                currentRun.updateGlobalReadiness();
                new ProductionSystem().processEndOfYear();
                currentRun.save();
                this.scene.start('PressReleaseScene');
            });
        });
    }
}
