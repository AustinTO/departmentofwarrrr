import { abandonDaily } from '../game/DailySession';
import * as Phaser from 'phaser';
import { audioManager } from '../managers/AudioManager';
import { currentRun } from '../state/RunState';
import { SettingsPanel } from '../ui/SettingsPanel';
import './title.css';

export class TitleScene extends Phaser.Scene {
    constructor() {
        super('TitleScene');
    }

    create() {
        abandonDaily();
        const { width, height } = this.scale;
        this.input.enabled = true;

        this.add.image(width / 2, height / 2, 'title_keyart').setDisplaySize(width, height);
        this.add.rectangle(0, 0, width, height, 0x030c15, 0.30).setOrigin(0);
        const shade = this.add.graphics();
        shade.fillGradientStyle(0x030c15, 0x030c15, 0x030c15, 0x030c15, 0.94, 0.94, 0.16, 0.16);
        shade.fillRect(0, 0, width, 1120);
        shade.fillGradientStyle(0x030c15, 0x030c15, 0x030c15, 0x030c15, 0.16, 0.16, 0.98, 0.98);
        shade.fillRect(0, 1120, width, height - 1120);
        this.createAtmosphere(width, height);

        audioManager.setScene(this);
        audioManager.playMusic('menu_music', true);

        this.add.text(width / 2, 134, 'BUREAU OF EXCESSIVE RESPONSE', {
            fontSize: '31px', color: '#ffd166', fontStyle: 'bold', letterSpacing: 3
        }).setOrigin(0.5);
        this.add.text(width / 2, 212, 'DEPARTMENT OF', {
            fontSize: '44px', color: '#b9e7ee', fontStyle: 'bold', letterSpacing: 8
        }).setOrigin(0.5);

        const titleGlow = this.add.circle(width / 2, 316, 175, 0x00c6ef, 0.14)
            .setBlendMode(Phaser.BlendModes.ADD);
        this.tweens.add({
            targets: titleGlow, scale: 1.18, alpha: 0.26, duration: 2200, yoyo: true, repeat: -1, ease: 'Sine.inOut'
        });

        this.add.text(width / 2, 316, 'WARRR', {
            fontSize: '142px', color: '#ffffff', fontStyle: 'bold',
            stroke: '#00c6ef', strokeThickness: 12,
            shadow: { offsetX: 0, offsetY: 12, color: '#001822', blur: 12, fill: true }
        }).setOrigin(0.5);

        this.add.text(width / 2, 452, 'EXPENSIVE INTERCEPTS. CHEAP THREATS.\nSOMEBODY GETS A MANSION.', {
            fontSize: '32px', color: '#ffe4a0', align: 'center', fontStyle: 'bold', lineSpacing: 8,
            stroke: '#000000', strokeThickness: 4
        }).setOrigin(0.5);

        const canContinue = currentRun.hasProgress();
        if (canContinue) this.addCampaignStatus(width / 2, 1210);

        this.addMenuButton(width / 2, 1320, 936, canContinue ? 'CONTINUE CAMPAIGN' : 'BEGIN CAMPAIGN', 0x186775, 0x8ef1e9, () => {
            if (canContinue) this.enterCampaign();
            else this.startCampaign();
        });
        this.addMenuButton(width / 2, 1464, 936, canContinue ? 'NEW CAMPAIGN' : 'SEEDED CAMPAIGN', 0x162838, 0x8ab9cf, () => {
            this.openCampaignDialog(canContinue);
        });
        this.addMenuButton(width / 2, 1752, 936, 'DAILY BUDGET CRISIS', 0x614719, 0xffd166, () => {
            this.sound.stopAll();
            this.scene.start('DailyBriefingScene');
        });
        this.addMenuButton(width / 2 - 240, 1608, 456, 'SETTINGS', 0x162838, 0x8ab9cf, () => {
            new SettingsPanel(this, { onClose: () => undefined });
        });
        this.addMenuButton(width / 2 + 240, 1608, 456, 'HALL OF FAME', 0x2b2319, 0xffd166, () => {
            this.sound.stopAll();
            this.scene.start('LeaderboardScene');
        });
    }

    private enterCampaign() {
        this.input.enabled = false;
        this.sound.stopAll();
        this.scene.start('DoctrineScene');
    }

    private startCampaign(seed?: number) {
        currentRun.reset(seed);
        currentRun.save();
        this.enterCampaign();
    }

    private openCampaignDialog(canContinue: boolean) {
        const dialog = document.createElement('dialog');
        dialog.className = 'campaign-dialog';
        dialog.setAttribute('aria-labelledby', 'campaign-dialog-title');
        dialog.innerHTML = `
            <form method="dialog">
                <h2 id="campaign-dialog-title">New campaign</h2>
                <p>${canContinue ? 'Starting a campaign replaces your current save.' : 'Enter a seed to replay or share a campaign setup.'}</p>
                <label for="campaign-seed">Campaign seed</label>
                <input id="campaign-seed" name="seed" inputmode="numeric" pattern="[0-9]{1,10}"
                    placeholder="Leave blank for random" autocomplete="off">
                <div class="campaign-presets">
                    <button type="button" data-daily>Today's seed</button>
                    ${canContinue ? '<button type="button" data-current>Current seed</button>' : ''}
                </div>
                <div class="campaign-actions">
                    <button type="submit" value="cancel" formnovalidate>Cancel</button>
                    <button type="submit" value="start">Start campaign</button>
                </div>
            </form>`;
        const input = dialog.querySelector('input')!;
        input.addEventListener('input', () => input.setCustomValidity(''));
        dialog.querySelector('[data-daily]')!.addEventListener('click', () => {
            input.value = new Date().toISOString().slice(0, 10).replaceAll('-', '');
            input.setCustomValidity('');
        });
        dialog.querySelector('[data-current]')?.addEventListener('click', () => {
            input.value = String(currentRun.campaignSeed);
            input.setCustomValidity('');
        });
        dialog.querySelector('form')!.addEventListener('submit', (event) => {
            if ((event.submitter as HTMLButtonElement | null)?.value === 'cancel') return;
            if (Number(input.value) <= 0xffffffff) return;
            event.preventDefault();
            input.setCustomValidity('Enter a seed from 0 to 4294967295.');
            input.reportValidity();
        });
        const removeDialog = () => dialog.remove();
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, removeDialog);
        dialog.addEventListener('close', () => {
            this.events.off(Phaser.Scenes.Events.SHUTDOWN, removeDialog);
            removeDialog();
            if (dialog.returnValue === 'start') this.startCampaign(input.value === '' ? undefined : Number(input.value));
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector<HTMLButtonElement>('[data-daily]')?.focus();
    }

    private createAtmosphere(width: number, height: number) {
        const lines = this.add.graphics().setDepth(1);
        lines.lineStyle(1, 0x85ddeb, 0.11);
        for (let y = 0; y < height; y += 48) lines.lineBetween(0, y, width, y);
        for (let x = 0; x < width; x += 72) lines.lineBetween(x, 0, x, height);

        const sweep = this.add.rectangle(width * 0.18, height * 0.47, 26, height * 0.85, 0x59e9ff, 0.06)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setAngle(-18);
        this.tweens.add({ targets: sweep, x: width * 0.84, duration: 6200, yoyo: true, repeat: -1, ease: 'Sine.inOut' });

        // Radar blips drifting across the background grid
        for (let i = 0; i < 6; i++) {
            const bx = width * (0.14 + i * 0.15);
            const by = height * (0.12 + (i % 3) * 0.28);
            const blip = this.add.circle(bx, by, 5, i % 2 === 0 ? 0x5de6ff : 0xffd166, 0.45)
                .setBlendMode(Phaser.BlendModes.ADD);
            this.tweens.add({
                targets: blip,
                alpha: 0.08,
                scale: 2.3,
                duration: 1400 + i * 260,
                yoyo: true,
                repeat: -1,
                delay: i * 180
            });
        }

        const beacon = this.add.circle(width * 0.81, height * 0.15, 9, 0xff4d4d, 0.95).setBlendMode(Phaser.BlendModes.ADD);
        this.tweens.add({ targets: beacon, alpha: 0.15, scale: 2.2, duration: 720, yoyo: true, repeat: -1 });
    }

    private addCampaignStatus(x: number, y: number) {
        const readiness = Math.floor(currentRun.globalReadiness);
        const color = readiness >= 65 ? '#a8ff93' : readiness >= 35 ? '#ffd166' : '#ff765e';
        this.add.rectangle(x, y, 774, 58, 0x05131d, 0.88).setStrokeStyle(2, 0x2b7d94, 0.85);
        this.add.text(x, y, `FY ${currentRun.currentFY}   •   ${currentRun.mansionsBuilt} MANSIONS   •   ${readiness}% READINESS`, {
            fontSize: '28px', color, fontStyle: 'bold', letterSpacing: 1
        }).setOrigin(0.5);
    }

    private addMenuButton(
        x: number,
        y: number,
        width: number,
        label: string,
        fill: number,
        stroke: number,
        onClick: () => void
    ) {
        const container = this.add.container(x, y);
        const shadow = this.add.rectangle(0, 8, width, 126, 0x000000, 0.64);
        const button = this.add.rectangle(0, 0, width, 126, fill, 0.98)
            .setStrokeStyle(2, stroke)
            .setInteractive({ useHandCursor: true })
            .on('pointerdown', () => {
                audioManager.unlockSynth();
                audioManager.playSynth('ui_click');
                onClick();
            });
        const accent = this.add.rectangle(-width / 2 + 16, 0, 6, 80, stroke);
        const text = this.add.text(0, 0, label, {
            fontSize: '36px', color: '#ffffff', fontStyle: 'bold', letterSpacing: 1
        }).setOrigin(0.5);
        container.add([shadow, button, accent, text]);
        button.on('pointerover', () => button.setStrokeStyle(4, 0xffffff));
        button.on('pointerout', () => button.setStrokeStyle(2, stroke));
    }
}
