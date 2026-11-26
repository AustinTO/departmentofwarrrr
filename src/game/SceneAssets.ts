import type * as Phaser from 'phaser';
import { SHEETS } from './Sprites';
const packs = {
  "title": [
    [
      "title_keyart",
      "assets/title-keyart-v1.png"
    ]
  ],
  "doctrine": [
    [
      "doctrine_bg",
      "assets/doctrine_bg.png"
    ]
  ],
  "readiness": [
    [
      "readiness_bg",
      "assets/readiness_bg.png"
    ]
  ],
  "mansion": [
    [
      "mansion_bg",
      "assets/mansion_bg.png"
    ],
    [
      "luxury_mansion",
      "assets/luxury_mansion.png"
    ]
  ],
  "event": [
    [
      "event_bg",
      "assets/event_bg.png"
    ]
  ],
  "combat": [
    [
      "combat_bg",
      "assets/combat_bg.png"
    ],
    [
      "interceptor_sm3",
      "assets/interceptor_sm3.png"
    ],
    [
      "interceptor_sm6",
      "assets/interceptor_sm6.png"
    ],
    [
      "threat_shahed",
      "assets/threat_shahed.png"
    ],
    [
      "threat_scooter",
      "assets/threat_scooter.png"
    ],
    [
      "threat_missile",
      "assets/threat_missile.png"
    ],
    [
      "threat_balloon",
      "assets/threat_balloon.png"
    ],
    [
      "threat_heavy",
      "assets/threats/heavy.png"
    ],
    [
      "threat_scout",
      "assets/threats/scout.png"
    ],
    [
      "threat_swarm_leader",
      "assets/threats/swarm-leader.png"
    ],
    [
      "threat_balloon_cluster",
      "assets/threats/balloon-cluster.png"
    ],
    [
      "threat_stealth_anomaly",
      "assets/threats/stealth-anomaly.png"
    ],
    [
      "threat_pack_jet",
      "assets/threats/pack_jet.png"
    ],
    [
      "threat_pack_scout",
      "assets/threats/pack_scout.png"
    ],
    [
      "threat_pack_swarm",
      "assets/threats/pack_swarm.png"
    ],
    [
      "threat_pack_balloon",
      "assets/threats/pack_balloon.png"
    ],
    [
      "threat_pack_mystery",
      "assets/threats/pack_mystery.png"
    ],
    [
      "money_bill",
      "assets/money_bill.png"
    ],
    [
      "peter_kegsbreath",
      "assets/characters/peter-kegsbreath.png"
    ],
    [
      "general_ledger",
      "assets/characters/general-ledger.png"
    ],
    [
      "miranda_margin",
      "assets/characters/miranda-margin.png"
    ],
    [
      "senator_addington",
      "assets/characters/senator-addington.png"
    ],
    [
      "avery_audit",
      "assets/characters/avery-audit.png"
    ],
    [
      "weapon_hydra",
      "assets/weapons/hydra.png"
    ],
    [
      "weapon_railgun",
      "assets/weapons/railgun.png"
    ],
    [
      "weapon_seeker",
      "assets/weapons/seeker.png"
    ],
    [
      "proj_hydra_missile",
      "assets/weapons/hydra_missile.png"
    ],
    [
      "proj_hydra_sub",
      "assets/weapons/hydra_sub.png"
    ],
    [
      "proj_railgun_slug",
      "assets/weapons/railgun_slug.png"
    ],
    [
      "proj_seeker_drone",
      "assets/weapons/seeker_drone.png"
    ],
    [
      "scenario_desert",
      "assets/scenarios/theater_desert.png"
    ],
    [
      "scenario_island",
      "assets/scenarios/theater_island.png"
    ],
    [
      "scenario_homeland",
      "assets/scenarios/theater_homeland.png"
    ],
    [
      "base_carrier",
      "assets/bases/carrier.png"
    ],
    [
      "base_desert",
      "assets/bases/desert.png"
    ],
    [
      "base_island",
      "assets/bases/island.png"
    ],
    [
      "base_homeland",
      "assets/bases/homeland.png"
    ]
  ]
} as const;
export type AssetPack = keyof typeof packs;
export function loadSceneAssets(scene: Phaser.Scene, pack: AssetPack) {
    let queued = false;
    for (const [key, url] of packs[pack]) if (!scene.textures.exists(key)) { scene.load.image(key, url); queued = true; }
    const sheets = pack === 'combat' ? [SHEETS.friendlyCourier, SHEETS.explosion, SHEETS.weaponIcons, SHEETS.threatHeavy, SHEETS.threatScout] : pack === 'mansion' ? [SHEETS.mansionEstates, SHEETS.mansionInfra] : [];
    for (const sheet of sheets) if (!scene.textures.exists(sheet.key)) { scene.load.spritesheet(sheet.key, sheet.path, { frameWidth: sheet.frameWidth, frameHeight: sheet.frameHeight }); queued = true; }
    const sounds = pack === 'combat' ? ['interceptor_fire','threat_explode','base_hit','combat_music'] : ['title','readiness','mansion','doctrine'].includes(pack) ? ['menu_music'] : [];
    for (const key of sounds) if (!scene.cache.audio.exists(key)) { scene.load.audio(key, 'assets/audio/' + key + '.mp3'); queued = true; }
    if (pack !== 'title' && queued) {
        const label = scene.add.text(scene.scale.width / 2, scene.scale.height / 2, 'OPENING CLASSIFIED FILES…', { fontSize: '34px', color: '#e6c875', fontStyle: 'bold' }).setOrigin(0.5);
        scene.load.once('complete', () => label.destroy());
    }
}
