import * as THREE from 'three';
import { PinballPhysics, type Side } from './PinballPhysics';
import { TableView } from './TableView';
import { ProcurementSystem } from '../game/ProcurementSystem';
import { WEAPON_CONFIGS, WeaponType } from '../game/config';
import { currentRun } from '../state/RunState';
import { PINBALL_BOARDS, PINBALL_BOARD_ORDER, type PinballBoardId } from '../game/PinballBoards';
import { resolveBoardLayout } from './table';
import { synthSfx } from '../managers/SynthSfx';
import { weaponForShot } from './ShotRewards';
import { getBoardTheme, quipForHit } from './BoardThemes';
import './pinball.css';

export interface Procurement3DOptions {
  mount: HTMLElement;
  daily?: boolean;
  onExit: () => void;
  onAuthorize?: () => void;
}

type Control = Side | 'launch';

export class Procurement3DGame {
  private root = document.createElement('section');
  private viewport!: HTMLElement;
  private renderer?: THREE.WebGLRenderer;
  private view?: TableView;
  private physics?: PinballPhysics;
  private readonly contract: ProcurementSystem;
  private readonly abort = new AbortController();
  private readonly pointers = new Map<number, Control>();
  private plungerDrag?: { id: number; startY: number; travel: number };
  private readonly keys = new Set<string>();
  private targets = new Set<string>();
  private warChests = new Set<string>();
  private dropBank = new Set<string>();
  private qualifiedContracts = 0;
  private printerHits = 0;
  private disposed = false;
  private calloutTimer?: number;
  private paused = false;
  private authorized = false;
  private boardLocked = false;
  private balls: number;
  private readonly hearingSeconds = 150;
  private hearingExpired = false;
  private skillShotCollected = false;
  private charge = 0;
  private accumulator = 0;
  private lastTime = 0;
  private raf = 0;
  private elapsed = 0;
  private comboExpiry = 0;
  private debug = false;
  private muted = false;
  private switchingBoard = false;
  private boardSwitchToken = 0;
  private prevFlippers = { left: false, right: false };
  private nudgeCount = 0;
  private lastNudgeAt = -10;
  private tiltUntil = 0;
  private layout = resolveBoardLayout(currentRun.selectedBoard);
  private resizeObserver?: ResizeObserver;
  private readonly metricFrames: number[] = [];

  constructor(private options: Procurement3DOptions) {
    this.balls = options.daily ? 2 : 3;
    const available = currentRun.availableBoards();
    if (!available.includes(currentRun.selectedBoard)) currentRun.selectedBoard = 'appropriations';
    this.contract = new ProcurementSystem(currentRun.selectedBoard);
    this.root.className = 'procurement-machine';
    this.root.dataset.board = currentRun.selectedBoard;
    this.root.setAttribute('aria-label', 'Appropriations pinball');
    this.root.innerHTML = `
      <div class="machine-shell">
        <header class="machine-header">
          <div class="agency-line">
            <strong data-readout="board-title">Procurement</strong>
            <button data-action="board" aria-label="Select procurement board">Tables</button>
            <button data-action="nudge" aria-label="Nudge table" title="Nudge table (W / Shift)">⇄</button>
            <button data-action="camera" aria-label="Show 3D camera angle">◎</button>
            <button data-action="pause" aria-label="Pause game">Ⅱ</button>
            <button data-action="sound" aria-label="Mute sound">♪</button>
          </div>
          <div class="board-menu" hidden></div>
          <div class="scoreboard">
            <div><span>VALUE</span><strong data-readout="budget">$0</strong></div>
            <div><span>DELAY</span><strong data-readout="delay">+0.0 YR</strong></div>
            <div><span>BALLS</span><strong data-readout="balls">● ● ●</strong></div>
          </div>
          ${options.daily ? '<div class="board-rule" data-readout="hearing-timer"></div>' : ''}
          <div class="contract-preview" data-readout="preview"></div>
          <div class="machine-message">
            <span data-readout="objective">Qualify contracts 0/3</span>
            <span class="pinball-callout" role="status" hidden></span>
          </div>
        </header>
        <div class="table-viewport" aria-label="Touch lower left or right playfield to flip. Drag the plunger down to launch.">
          <div class="load-message">Opening the hearing…</div>
          <output class="debug-readout" hidden></output>
          <div class="plunger-gauge" hidden><span class="plunger-gauge-fill"></span></div>
          <span class="plunger-hint" aria-hidden="true">PULL ↓</span>
          <div class="touch-flippers">
            <button type="button" data-flipper="left" aria-label="Left flipper">LEFT FLIP</button>
            <button type="button" data-flipper="right" aria-label="Right flipper">RIGHT FLIP</button>
          </div>
        </div>
        <footer class="machine-footer">
          <div class="mission-strip">
            <span class="mission-light"></span>
            <p data-readout="status">Pull the plunger down. Touch either lower side to flip.</p>
            <span data-readout="combo">×1</span>
          </div>
          <div class="bottom-line">
            <button data-action="discard">Discard draft &amp; exit</button>
            <button data-action="authorize">Authorize ↗</button>
          </div>
        </footer>
        <div class="machine-dialog" hidden></div>
      </div>`;
    this.options.mount.append(this.root);
    this.viewport = this.root.querySelector('.table-viewport')!;
    this.bindInput();
    this.renderBoardLabel();
  }

  async start() {
    let physics = await PinballPhysics.create(this.layout);
    if (this.disposed) {
      physics.dispose();
      return;
    }
    if (this.layout.id !== currentRun.selectedBoard) {
      physics.dispose();
      this.layout = resolveBoardLayout(currentRun.selectedBoard);
      physics = await PinballPhysics.create(this.layout);
      if (this.disposed) {
        physics.dispose();
        return;
      }
    }
    this.physics = physics;
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute('aria-label', 'Three dimensional procurement pinball table');
    this.viewport.prepend(this.renderer.domElement);
    this.viewport.querySelector('.load-message')?.remove();

    this.view = new TableView(this.layout);
    this.view.initEnvironment(this.renderer);
    this.renderBoardLabel();
    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(this.viewport);
    this.resize();
    this.renderer.domElement.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault();
        this.setPaused(true);
        this.showDialog(
          'Hearing interrupted',
          'The display was interrupted. Returning discards any unapproved draft without cost, profit, or delivery. Reopen procurement to start a fresh table.',
          'Return',
          () => this.options.onExit(),
        );
      },
      { signal: this.abort.signal },
    );
    this.lastTime = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    this.refresh();
  }

  private readout(name: string) {
    return this.root.querySelector(`[data-readout="${name}"]`)!;
  }

  private say(text: string) {
    this.readout('status').textContent = text;
  }

  private bindInput() {
    const signal = this.abort.signal;
    this.root.querySelector('[data-action="board"]')!.addEventListener('click', () => this.toggleBoardMenu(), { signal });
    this.root.querySelector('[data-action="discard"]')!.addEventListener('click', () => this.confirmDiscard(), { signal });
    this.root.addEventListener(
      'pointerdown',
      (e) => {
        const target = e.target as HTMLElement;
        const flipper = target.dataset.flipper;
        if ((!flipper && target.tagName !== 'CANVAS') || this.paused || this.authorized || !this.view || !this.physics) {
          return;
        }
        const rect = this.viewport.getBoundingClientRect();
        const knob = this.view.plungerScreen(rect.width, rect.height);
        const localX = e.clientX - rect.left;
        const localY = e.clientY - rect.top;
        let control: Control | undefined;
        if (flipper === 'left' || flipper === 'right') {
          control = flipper;
        } else if (
          this.physics.state === 'ready' &&
          !this.plungerDrag &&
          Math.abs(localX - knob.x) < 38 &&
          Math.abs(localY - knob.y) < 54
        ) {
          control = 'launch';
          this.plungerDrag = {
            id: e.pointerId,
            startY: e.clientY,
            travel: Math.max(32, Math.min(75, rect.height * 0.09)),
          };
          this.charge = 0;
        } else if (localY > rect.height * 0.4) {
          control = localX < rect.width / 2 ? 'left' : 'right';
        }
        if (!control) return;
        e.preventDefault();
        this.pointers.set(e.pointerId, control);
        this.root.setPointerCapture(e.pointerId);
        this.unlockAudio();
      },
      { signal },
    );
    this.root.addEventListener(
      'pointermove',
      (e) => {
        if (this.plungerDrag?.id === e.pointerId) {
          this.charge = Math.max(0, Math.min(1, (e.clientY - this.plungerDrag.startY) / this.plungerDrag.travel));
        }
      },
      { signal },
    );
    const release = (e: PointerEvent) => {
      const c = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (c === 'launch') {
        this.plungerDrag = undefined;
        if (e.type === 'pointerup' && this.charge > 0.08) this.launch();
        else this.charge = 0;
      }
    };
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.root.addEventListener(event, release as EventListener, { signal });
    }
    window.addEventListener(
      'keydown',
      (e) => {
        const key = e.key.toLowerCase();
        if (['arrowleft', 'arrowright', 'a', 'd', ' '].includes(key)) {
          e.preventDefault();
          if (!this.paused && !this.authorized) this.keys.add(key);
          this.unlockAudio();
        }
        if (e.repeat) return;
        if (key === 'w' || key === 'arrowup' || key === 'shift') {
          e.preventDefault();
          this.nudgeTable('up');
        }
        if (key === 'z') this.nudgeTable('left');
        if (key === '/') this.nudgeTable('right');
        if (key === 'escape' || key === 'p') this.togglePause();
        if (key === 'f2') {
          e.preventDefault();
          this.debug = !this.debug;
        }
      },
      { signal },
    );
    window.addEventListener(
      'keyup',
      (e) => {
        const key = e.key.toLowerCase();
        const had = this.keys.delete(key);
        if (key === ' ' && had && !this.held('launch')) this.launch();
      },
      { signal },
    );
    window.addEventListener('blur', () => this.setPaused(true), { signal });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) this.setPaused(true);
      },
      { signal },
    );
    this.root.querySelector('[data-action="nudge"]')!.addEventListener('click', () => this.nudgeTable('up'), { signal });
    this.root.querySelector('[data-action="pause"]')!.addEventListener('click', () => this.togglePause(), { signal });
    this.root.querySelector('[data-action="camera"]')!.addEventListener('click', () => this.view?.cameraAction(), { signal });
    this.root.querySelector('[data-action="sound"]')!.addEventListener(
      'click',
      (e) => {
        this.muted = !this.muted;
        synthSfx.setMuted(this.muted);
        (e.currentTarget as HTMLElement).textContent = this.muted ? '♪̸' : '♪';
        (e.currentTarget as HTMLElement).setAttribute('aria-label', this.muted ? 'Unmute sound' : 'Mute sound');
      },
      { signal },
    );
    this.root.querySelector('[data-action="authorize"]')!.addEventListener('click', () => this.authorize(), { signal });
  }

  private renderBoardLabel() {
    const board = PINBALL_BOARDS[currentRun.selectedBoard];
    const theme = getBoardTheme(currentRun.selectedBoard);
    this.root.dataset.board = currentRun.selectedBoard;
    this.readout('board-title').textContent = theme.cabinetTitle.replace(/[★■⚡]/g, '').trim();
    const picker = this.root.querySelector<HTMLButtonElement>('[data-action="board"]')!;
    picker.textContent = 'Tables';
    picker.title = board.name;
    picker.setAttribute('aria-label', `Select procurement board. Current board: ${board.name}`);
    if (this.view) this.view.scene.background = new THREE.Color(theme.sceneBg);
  }

  private ruleLabel(id: PinballBoardId) {
    return id === 'audit_chamber'
      ? 'Audit finds markup every 2 hits (×3 cap) • Paper Shredder & Sofa Cushion'
      : id === 'supplemental_stadium'
        ? 'Stadium markup every 4 hits (×5 cap) • 400-Page Omnibus & R&D Yacht'
        : 'Markup every 3 hits (×4 cap) • Budget Printer & $10K Tactical Hammer';
  }

  private toggleBoardMenu() {
    const menu = this.root.querySelector<HTMLElement>('.board-menu')!;
    menu.replaceChildren();
    const available = currentRun.availableBoards();
    PINBALL_BOARD_ORDER.forEach((id) => {
      const def = PINBALL_BOARDS[id];
      const button = document.createElement('button');
      button.dataset.board = id;
      const unlocked = available.includes(id);
      const gameplayLocked = this.boardLocked && id !== currentRun.selectedBoard;
      button.textContent = !unlocked
        ? `${def.name} — LOCKED: FY ${def.unlockFy} or ${def.unlockMansions} mansions`
        : gameplayLocked
          ? `${def.name} — TABLE ALREADY IN PLAY`
          : `${def.name} — ${this.ruleLabel(id)}`;
      button.disabled = !unlocked || gameplayLocked;
      button.setAttribute('aria-pressed', String(currentRun.selectedBoard === id));
      button.onclick = async () => {
        if (!unlocked || this.authorized || (this.boardLocked && id !== currentRun.selectedBoard)) return;
        if (id === currentRun.selectedBoard) {
          menu.hidden = true;
          return;
        }
        currentRun.selectedBoard = id;
        this.contract.setBoard(id);
        currentRun.save();
        menu.hidden = true;
        await this.switchBoard(id);
        this.renderBoardLabel();
      };
      menu.append(button);
    });
    menu.hidden = !menu.hidden;
  }

  private async switchBoard(id: PinballBoardId) {
    if (!this.renderer || !this.view || !this.physics || this.boardLocked || this.disposed) return;
    const token = ++this.boardSwitchToken;
    this.switchingBoard = true;
    const layout = resolveBoardLayout(id);
    try {
      const nextPhysics = await PinballPhysics.create(layout);
      if (this.disposed || this.boardLocked || token !== this.boardSwitchToken || currentRun.selectedBoard !== id) {
        nextPhysics.dispose();
        return;
      }
      const nextView = new TableView(layout);
      nextView.initEnvironment(this.renderer);
      const previousPhysics = this.physics;
      const previousView = this.view;
      this.physics = nextPhysics;
      this.view = nextView;
      this.layout = layout;
      previousPhysics.dispose();
      this.renderer.renderLists.dispose();
      previousView.dispose();
      this.resize();
      this.renderBoardLabel();
      this.refresh();
    } catch {
      if (token === this.boardSwitchToken && currentRun.selectedBoard === id) {
        currentRun.selectedBoard = this.layout.id;
        this.contract.setBoard(this.layout.id);
        currentRun.save();
        this.renderBoardLabel();
        this.say('That table could not be opened. Your current board and contract are unchanged.');
      }
    } finally {
      if (token === this.boardSwitchToken) this.switchingBoard = false;
    }
  }

  private confirmDiscard() {
    if (this.authorized) return;
    this.showDialog(
      'Discard this draft?',
      'No contract has been authorized. Discarding records no taxpayer cost, contractor profit, or delivery units.',
      'Discard & exit',
      () => {
        this.contract.discard();
        this.options.onExit();
      },
    );
  }

  private lockBoardSelection() {
    this.boardLocked = true;
    this.root.querySelectorAll<HTMLButtonElement>('.board-menu button').forEach((button) => {
      const id = button.dataset.board as PinballBoardId;
      if (id === currentRun.selectedBoard || button.disabled) return;
      button.disabled = true;
      button.textContent = `${PINBALL_BOARDS[id].name} — TABLE ALREADY IN PLAY`;
    });
  }

  private held(control: Control) {
    return (
      [...this.pointers.values()].includes(control) ||
      (control === 'launch'
        ? this.keys.has(' ')
        : control === 'left'
          ? this.keys.has('a') || this.keys.has('arrowleft')
          : this.keys.has('d') || this.keys.has('arrowright'))
    );
  }

  private launch() {
    if (this.paused || this.authorized || this.hearingExpired || this.switchingBoard) return;
    this.lockBoardSelection();
    this.physics?.launch(Math.max(0.35, this.charge), !this.skillShotCollected);
    this.charge = 0;
  }

  setPaused(paused: boolean) {
    if (this.disposed || this.authorized || this.hearingExpired || this.balls <= 0) return;
    this.paused = paused;
    this.keys.clear();
    this.pointers.clear();
    this.plungerDrag = undefined;
    this.charge = 0;
    this.accumulator = 0;
    if (paused) {
      this.showDialog(
        'Hearing in recess',
        'Your contract is safe. Return when you’re ready to keep the money moving.',
        'Resume hearing',
        () => this.setPaused(false),
      );
    } else {
      this.hideDialog();
    }
  }

  private togglePause() {
    this.setPaused(!this.paused);
  }

  private showDialog(title: string, body: string, label: string, action: () => void) {
    const d = this.root.querySelector<HTMLElement>('.machine-dialog')!;
    d.hidden = false;
    d.replaceChildren();
    const card = document.createElement('div');
    card.className = 'dialog-card';
    const seal = document.createElement('span');
    seal.className = 'dialog-seal';
    seal.textContent = '★';
    const h = document.createElement('h2');
    h.textContent = title;
    const p = document.createElement('p');
    p.textContent = body;
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = action;
    card.append(seal, h, p, b);
    d.append(card);
  }

  private hideDialog() {
    this.root.querySelector<HTMLElement>('.machine-dialog')!.hidden = true;
  }

  private authorize() {
    if (this.authorized) return;
    if (this.contract.state.value <= 0) {
      this.say('A contract needs a requirement. Launch and hit a funding bumper.');
      return;
    }
    this.authorized = true;
    this.keys.clear();
    this.pointers.clear();
    const settlement = this.contract.authorize();
    if (!settlement.authorized) {
      this.authorized = false;
      this.say(settlement.summary);
      return;
    }
    const { summary, batches } = settlement;
    const units = batches.reduce((total, batch) => total + batch.quantity, 0);
    const deliveryYear = batches[0]?.fiscalYear ?? currentRun.currentFY;
    const profitMultiplier = currentRun.activeDoctrine?.effect.profitMargin ?? 1;
    const profit = this.contract.state.value * 0.15 * profitMultiplier;
    const itemList =
      Object.entries(this.contract.state.items)
        .filter(([, quantity]) => (quantity ?? 0) > 0)
        .map(([weapon, quantity]) => `${quantity} × ${weapon}`)
        .join('; ') || 'No units';
    this.showDialog(
      'Settlement recorded.',
      `${units} units (${itemList}). Cost: ${this.contract.formatBudget(this.contract.state.value)}. Contractor profit: ${this.contract.formatBudget(profit)}. Delivery: FY ${deliveryYear} to Active Operation. ${summary}`,
      this.options.daily ? 'View daily dossier ↗' : 'Visit McLean ↗',
      () => (this.options.onAuthorize ?? this.options.onExit)(),
    );
    synthSfx.play('pinball_authorize');
  }

  private nudgeTable(direction: 'left' | 'right' | 'up') {
    if (this.paused || this.authorized || !this.physics || !this.view) return;
    if (this.physics.state !== 'playing') return;
    if (this.elapsed < this.tiltUntil) return;
    if (this.elapsed - this.lastNudgeAt > 6) this.nudgeCount = 0;
    this.lastNudgeAt = this.elapsed;
    this.nudgeCount++;
    if (this.nudgeCount >= 3) {
      this.tiltUntil = this.elapsed + 2.2;
      this.nudgeCount = 0;
      this.view.shake(0.025);
      this.view.flashMarquee('ETHICS TILT!', 'FLIPPERS FROZEN DURING SUBCOMMITTEE RECESS');
      synthSfx.play('pinball_tilt');
      this.say('ETHICS TILT! Flippers locked during subcommittee recess.');
      this.spawnCallout('ETHICS TILT!', 'tilt');
      return;
    }
    this.physics.nudge(direction);
    this.view.nudgeVisual(direction);
    synthSfx.play('pinball_nudge');
    if (this.nudgeCount === 2) {
      this.say('TILT WARNING • One more shove triggers an Ethics Recess.');
      this.spawnCallout('TILT WARNING', 'warn');
    } else {
      this.say('LOBBYIST NUDGE • Table adjusted.');
    }
  }

  private spawnCallout(text: string, variant: 'normal' | 'jackpot' | 'warn' | 'tilt' = 'normal') {
    const notice = this.root.querySelector<HTMLElement>('.pinball-callout')!;
    const objective = this.readout('objective');
    window.clearTimeout(this.calloutTimer);
    notice.dataset.variant = variant;
    notice.textContent = text;
    notice.hidden = false;
    objective.classList.add('message-replaced');
    this.calloutTimer = window.setTimeout(() => {
      notice.hidden = true;
      objective.classList.remove('message-replaced');
    }, 1650);
  }

  private weaponForFeature(id: string, isRamp: boolean): WeaponType {
    const preferred = weaponForShot(id, isRamp);
    const available = currentRun.availableWeapons();
    if (available.includes(preferred)) return preferred;
    return available.includes(WeaponType.INTERCEPTOR_BLOCK_II)
      ? WeaponType.INTERCEPTOR_BLOCK_II
      : WeaponType.INTERCEPTOR;
  }

  private processEvents() {
    for (const e of this.physics!.drainEvents()) {
      if (e.type === 'launch') {
        this.say('Center post armed for one kickback. Aim for the committee targets.');
        synthSfx.play('pinball_launch');
      }
      if (e.type === 'kickback') {
        this.say('Center post fired. Catch the return with a flipper.');
        this.spawnCallout('KICKBACK', 'normal');
        synthSfx.play('pinball_nudge');
      }
      if (e.type === 'skill-shot') {
        this.skillShotCollected = true;
        const reward = this.contract.recordSkillShot();
        this.say(reward.status);
        this.spawnCallout(`SKILL SHOT +${this.contract.formatBudget(reward.scaledValue)}`, 'jackpot');
        this.view?.flashMarquee('SKILL SHOT!', `+${this.contract.formatBudget(reward.scaledValue)} FAST-TRACKED!`);
        synthSfx.play('pinball_jackpot');
      }
      if (e.type === 'save') {
        this.say('GRACE PERIOD • Saved. Pull the plunger to refile.');
        this.spawnCallout('BALL SAVED', 'normal');
        synthSfx.play('pinball_target', 1.1);
      }
      if (e.type === 'unstuck') {
        this.say('MARSHAL NUDGE • Ball returned to the hearing.');
        synthSfx.play('pinball_nudge');
      }
      if (e.type === 'teleport') {
        this.view!.teleport(e.id);
        this.view!.flashMarquee('BLACK LEDGER WARP', 'FUNDS TELEPORTED OFF-BOOK!');
        this.say('CLASSIFIED TRANSFER • Ball rerouted through a black ledger.');
        this.spawnCallout('BLACK LEDGER WARP', 'normal');
        synthSfx.play('pinball_teleport');
      }
      if (e.type === 'drain') {
        this.balls--;
        this.skillShotCollected = false;
        this.contract.state.combo = 0;
        this.nudgeCount = 0;
        this.tiltUntil = 0;
        if (this.balls > 0) {
          this.physics!.reset();
          this.say(`${this.balls} requirements left. Pull down the plunger to refile.`);
        } else {
          this.showDialog(
            'The hearing is closed.',
            `Final contract: ${this.contract.formatBudget(this.contract.state.value)}. ${this.contract.state.value > 0 ? 'Authorize it and send the invoice.' : 'No funding secured this time.'}`,
            this.contract.state.value > 0
              ? 'Authorize contract'
              : this.options.daily
                ? 'File daily dossier'
                : 'Return to McLean',
            () => (this.contract.state.value > 0 ? this.authorize() : this.options.onExit()),
          );
        }
        synthSfx.play('pinball_drain');
      }
      if (e.type === 'hit' || e.type === 'ramp') {
        this.view!.hit(e.id);
        this.comboExpiry = this.elapsed + 6;
        if (e.id.startsWith('sling')) {
          synthSfx.play('pinball_sling', 0.95 + Math.random() * 0.12);
          continue;
        }
        let value = 2e9;
        let label = 'COST OVERRUN';
        let delay = 0.12;
        if (e.id === 'sole-source') {
          value = 3e9;
          label = 'SOLE-SOURCE AWARD';
        }
        if (e.id === 'scope-creep') {
          value = 2.5e9;
          label = 'SCOPE EXPANDED';
        }
        if (e.id === 'emergency-funding') {
          value = 3.5e9;
          label = 'URGENT NEED — FUNDING RELEASED';
        }
        if (e.id === 'classified') {
          value = 4e9;
          label = 'CLASSIFIED ADDENDUM';
          delay = 0.25;
        }
        if (e.id === 'black-budget') {
          value = 5e9;
          label = 'BLACK BUDGET UNLOCKED';
          delay = 0.3;
        }
        if (e.id === 'audit') {
          value = -1e9;
          label = 'AUDIT — EFFICIENCY DETECTED';
          delay = -0.1;
        }
        if (e.id === 'contract-award') {
          value = this.qualifiedContracts > 0 ? 6e9 * this.qualifiedContracts : 2e9;
          delay = this.qualifiedContracts * 0.25;
          label = this.qualifiedContracts > 0 ? 'CONTRACT AWARD COLLECTED' : 'EMPTY AWARD CEREMONY';
          this.qualifiedContracts = 0;
          if (this.warChests.size === 2) {
            this.warChests.clear();
            value += 10e9;
            label = 'WAR CHEST JACKPOT';
            if (this.balls < 5) {
              this.balls++;
              label += ' + EXTRA BALL';
            }
          }
        }
        if (e.id === 'budget-printer') {
          this.printerHits++;
          if (this.printerHits >= 3) {
            this.printerHits = 0;
            this.qualifiedContracts = Math.min(3, this.qualifiedContracts + 1);
            value = 4.5e9;
            label = 'CONTRACT QUALIFIED! SHOOT AWARD';
          } else {
            value = 2e9;
            label = `BUDGET PRINTER ${this.printerHits}/3`;
          }
        }
        if (e.id === 'spinner') {
          value = 1.5e9;
          label = 'RUBBER STAMP SPINNER';
        }
        if (e.id === 'war-chest-left' || e.id === 'war-chest-right') {
          this.warChests.add(e.id);
          value = 3e9;
          label = this.warChests.size === 2 ? 'WAR CHESTS FILLED • SHOOT AWARD' : 'WAR CHEST FILLED';
        }
        if (['drop-bid', 'drop-review', 'drop-approve'].includes(e.id)) {
          this.dropBank.add(e.id);
          value = 1.5e9;
          label = this.dropBank.size === 3 ? 'NO-BID RAMP LIT!' : `APPROVAL BANK ${this.dropBank.size}/3`;
        }
        if (this.layout.bonusTargets.some((target) => target.id === e.id)) {
          this.targets.add(e.id);
          if (e.id === 'ramp-review') {
            value = 1e9;
            label = 'RAMP REVIEW SECURED';
          }
          if (this.targets.size === 3) label += ' • SUPPLEMENTAL RAMP LIT';
          this.view!.setTargets(this.targets);
        }
        if (e.type === 'ramp') {
          this.view!.cameraAction();
          value = this.targets.size === 3 || this.dropBank.size === 3 ? 25e9 : 8e9;
          delay = 0.4;
          label = this.targets.size === 3 || this.dropBank.size === 3 ? 'SUPPLEMENTAL JACKPOT' : 'ELEVATED FUNDING APPROVED';
          this.targets.clear();
          this.dropBank.clear();
          this.view!.setTargets(this.targets);
        }

        const awardedWeapon = this.weaponForFeature(e.id, e.type === 'ramp');
        const result = this.contract.applyBumper({
          id: e.id,
          x: 0,
          y: 0,
          radius: 0,
          label,
          value,
          delay,
          color: 0xffcc66,
          weapon: awardedWeapon,
          quantity: value < 0 ? 0 : e.type === 'ramp' ? 8 : awardedWeapon === WeaponType.INTERCEPTOR ? 2 : 1,
          outcome: value < 0 ? 'efficiency' : 'inflate',
          badgeFrame: 0,
        });
        if (this.contract.claimEmergencyMultiball()) {
          const extra = Math.min(2, 5 - this.balls);
          this.balls += extra;
          this.say(`${label} • ${extra} additional requirement${extra === 1 ? '' : 's'} authorized`);
          this.spawnCallout(`+${extra} EXTRA BALLS!`, 'jackpot');
        }
        this.lockBoardSelection();
        const deltaText = `${result.scaledValue < 0 ? '−' : '+'}${this.contract.formatBudget(Math.abs(result.scaledValue))}`;
        this.say(`${label}  ${deltaText}`);

        // Update the 3D backwall Jumbotron with board-specific satire!
        const quip = quipForHit(this.layout.id, e.id, e.type === 'ramp');
        this.view!.flashMarquee(`${label} ${deltaText}`, quip);

        const isBigHit = e.type === 'ramp' || Math.abs(result.scaledValue) >= 6e9;
        if (isBigHit || e.id === 'audit' || e.id === 'contract-award') {
          this.spawnCallout(`${label} ${deltaText}`, e.id === 'audit' ? 'warn' : isBigHit ? 'jackpot' : 'normal');
        }
        const pitch = Math.min(1.5, 0.95 + this.contract.comboMultiplier() * 0.12);
        if (e.type === 'ramp') {
          synthSfx.play(value >= 18e9 ? 'pinball_jackpot' : 'pinball_ramp');
        } else if (e.id === 'spinner') {
          synthSfx.play('pinball_spinner', pitch);
        } else if (e.id.startsWith('target') || e.id.startsWith('drop-')) {
          synthSfx.play('pinball_target', pitch);
        } else {
          synthSfx.play('pinball_bumper', pitch);
        }
      }
    }
  }

  private refresh() {
    this.readout('budget').textContent = this.contract.formatBudget(this.contract.state.value);
    this.readout('delay').textContent = `+${this.contract.state.leadTimeDelay.toFixed(1)} YR`;
    if (this.options.daily) {
      const remaining = Math.max(0, Math.ceil(this.hearingSeconds - this.elapsed));
      this.readout('hearing-timer').textContent = `HEARING DEADLINE • ${remaining}s`;
    }
    this.readout('balls').textContent = Array.from(
      { length: Math.max(this.options.daily ? 2 : 3, this.balls) },
      (_, i) => (i < this.balls ? '●' : '○'),
    ).join(' ');
    const units = Object.values(this.contract.state.items).reduce((sum, n) => sum + (n ?? 0), 0);
    const types =
      Object.entries(this.contract.state.items)
        .filter(([, n]) => (n ?? 0) > 0)
        .map(([type, quantity]) => `${quantity}× ${WEAPON_CONFIGS[type as WeaponType]?.shortLabel ?? type}`)
        .join(', ') || 'no units yet';
    const speed = currentRun.activeDoctrine?.effect.productionSpeed ?? 1;
    const eta = currentRun.currentFY + Math.max(1, Math.ceil(this.contract.state.leadTimeDelay / speed));
    const profit = this.contract.state.value * 0.15 * (currentRun.activeDoctrine?.effect.profitMargin ?? 1);
    this.readout('preview').textContent = `Draft: ${types} (${units} total) • profit ${this.contract.formatBudget(profit)} • FY ${eta}`;
    const comboMult = this.contract.comboMultiplier();
    const comboEl = this.readout('combo');
    comboEl.textContent = `×${comboMult}`;
    comboEl.classList.toggle('combo-hot', comboMult >= 3);
    this.view?.setComboLevel(comboMult);

    const skillTarget = this.physics?.skillTarget;
    const objectiveCue = skillTarget
      ? skillTarget
      : this.warChests.size === 2 || this.qualifiedContracts > 0
        ? 'contract-award'
        : this.dropBank.size === 3 || this.targets.size === 3
          ? 'ramp'
          : undefined;
    this.view?.setObjectiveCue(objectiveCue);

    this.readout('objective').textContent = skillTarget
      ? `SKILL SHOT • SHOOT ${skillTarget.slice(5).toUpperCase()}`
      : this.warChests.size === 2
        ? 'SHOOT AWARD • WAR CHEST JACKPOT'
        : this.dropBank.size === 3
          ? 'NO-BID CONTRACT RAMP LIT'
          : this.targets.size === 3
            ? 'SHOOT SUPPLEMENTAL RAMP'
            : this.qualifiedContracts > 0
              ? `SHOOT AWARD • ${this.qualifiedContracts} CONTRACTS READY`
              : `QUALIFY CONTRACTS ${this.qualifiedContracts}/3`;

    for (const c of ['left', 'right'] as Side[]) {
      this.root.classList.toggle(`${c}-held`, this.held(c));
    }
    const hint = this.root.querySelector<HTMLElement>('.plunger-hint')!;
    hint.hidden = this.physics?.state !== 'ready' || this.paused || this.authorized;
    const gauge = this.root.querySelector<HTMLElement>('.plunger-gauge')!;
    const gaugeFill = this.root.querySelector<HTMLElement>('.plunger-gauge-fill')!;
    const charging = this.physics?.state === 'ready' && this.charge > 0.02 && !this.paused && !this.authorized;
    gauge.hidden = !charging;
    if (charging) {
      gaugeFill.style.height = `${Math.round(this.charge * 100)}%`;
    }
    if (this.view) {
      const rect = this.viewport.getBoundingClientRect();
      const knob = this.view.plungerScreen(rect.width, rect.height);
      hint.style.left = `${knob.x}px`;
      hint.style.top = `${knob.y - 28}px`;
    }
    this.view?.setPlunger(this.charge);
    (this.root.querySelector('[data-action="authorize"]') as HTMLButtonElement).disabled =
      this.contract.state.value <= 0 || this.authorized;
  }

  private unlockAudio() {
    synthSfx.unlock();
  }

  private frame = (now: number) => {
    if (this.disposed || !this.physics || !this.view || !this.renderer) return;
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    this.metricFrames.push(dt * 1000);
    if (this.metricFrames.length > 600) this.metricFrames.shift();
    if (!this.paused && !this.authorized && !this.hearingExpired && this.balls > 0) {
      this.elapsed += dt;
      if (this.options.daily && this.elapsed >= this.hearingSeconds) {
        this.hearingExpired = true;
        const hasContract = this.contract.state.value > 0;
        this.showDialog(
          'Daily hearing closed',
          'The hearing deadline has passed.',
          hasContract ? 'Authorize contract' : 'File daily dossier',
          () => (hasContract ? this.authorize() : this.options.onExit()),
        );
      }
      if (this.elapsed > this.comboExpiry) this.contract.state.combo = 0;
      if (this.keys.has(' ') && !this.plungerDrag && this.physics.state === 'ready') {
        this.charge = Math.min(1, this.charge + dt * 0.9);
      }
      const tilted = this.elapsed < this.tiltUntil;
      const leftHeld = !tilted && this.held('left');
      const rightHeld = !tilted && this.held('right');
      if (leftHeld && !this.prevFlippers.left) synthSfx.play('pinball_flipper', 0.96);
      if (rightHeld && !this.prevFlippers.right) synthSfx.play('pinball_flipper', 1.05);
      this.prevFlippers.left = leftHeld;
      this.prevFlippers.right = rightHeld;
      this.accumulator += dt;
      let steps = 0;
      while (!this.hearingExpired && this.accumulator >= 1 / 120 && steps++ < 6) {
        this.physics.step(1 / 120, { left: leftHeld, right: rightHeld });
        this.processEvents();
        this.accumulator -= 1 / 120;
      }
    }
    this.view.sync(this.physics, dt);
    this.view.debug(this.physics, this.debug);
    this.refresh();
    this.renderer.render(this.view.scene, this.view.camera);
    const out = this.root.querySelector<HTMLOutputElement>('.debug-readout')!;
    out.hidden = !this.debug;
    if (this.debug) {
      out.textContent = `${this.physics.state} · ${this.physics.velocity.length().toFixed(2)} m/s · ${this.renderer.info.render.calls} draws · ${(1000 / (this.metricFrames.reduce((a, b) => a + b, 0) / this.metricFrames.length)).toFixed(0)} FPS`;
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  private resize = () => {
    if (!this.renderer || !this.view) return;
    const { width, height } = this.viewport.getBoundingClientRect();
    this.renderer.setSize(width, height, false);
    this.view.resize(width, height);
  };

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    window.clearTimeout(this.calloutTimer);
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.resizeObserver?.disconnect();
    this.view?.dispose();
    this.physics?.dispose();
    this.renderer?.dispose();
    synthSfx.setMuted(false);
    this.root.remove();
    currentRun.save();
  }
}
