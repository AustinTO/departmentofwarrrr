import * as THREE from "three";
import { PinballPhysics, type Side } from "./PinballPhysics";
import { TableView } from "./TableView";
import { ProcurementSystem } from "../game/ProcurementSystem";
import { weaponForShot, modeNames, type HearingMode } from "./ShotRewards";
import { arcadePreferences, pulseHaptic } from "../managers/ArcadePreferences";
import { currentRun } from "../state/RunState";
import { PINBALL_BOARDS, PINBALL_BOARD_ORDER, type PinballBoardId } from "../game/PinballBoards";
import { resolveBoardLayout } from "./table";
import "./pinball.css";

export interface Procurement3DOptions {
  mount: HTMLElement;
  onExit: () => void;
  onAuthorize?: () => void;
  /** Short daily form; full campaign retains three balls. */
  initialBalls?: number;
  practice?: boolean;
  /** Optional active play deadline in seconds; only used by the daily mode. */
  maxActiveSeconds?: number;
}
type Control = Side | "launch";
export class Procurement3DGame {
  private root = document.createElement("section");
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
  private qualifiedContracts = 0;
  private printerHits = 0;
  private warChests = new Set<string>();
  private dropBank = new Set<string>();
  private disposed = false;
  private paused = false;
  private authorized = false;
  private boardLocked = false;
  private balls = 3;
  private charge = 0;
  private accumulator = 0;
  private lastTime = 0;
  private raf = 0;
  private elapsed = 0;
  private comboExpiry = 0;
  private debug = false;
  private mode?: HearingMode;
  private modeUntil = 0;
  private completedModes = new Set<HearingMode>();
  private successfulModes = new Set<HearingMode>();
  private modeQueue: { mode: HearingMode; seconds: number }[] = [];
  private modeHits = 0;
  private lastPortal?: string;
  private wizardActivated = false;
  private recessGranted = false;
  private lastHudRefresh = -Infinity;
  private qualityDpr = Math.min(devicePixelRatio, 1.5);
  private lastQualityCheck = 0;
  private audio?: AudioContext;
  private muted = false;
  private switchingBoard = false;
  private boardSwitchToken = 0;
  private selectedBoard: PinballBoardId;
  private layout: ReturnType<typeof resolveBoardLayout>;
  private resizeObserver?: ResizeObserver;
  private readonly metricFrames: number[] = [];
  constructor(private options: Procurement3DOptions) {
    if (Number.isInteger(options.initialBalls) && options.initialBalls! >= 1 && options.initialBalls! <= 3) {
      this.balls = options.initialBalls!;
    }
    const available = options.practice ? PINBALL_BOARD_ORDER : currentRun.availableBoards();
    this.selectedBoard = available.includes(currentRun.selectedBoard) ? currentRun.selectedBoard : 'appropriations';
    if (!options.practice) currentRun.selectedBoard = this.selectedBoard;
    this.layout = resolveBoardLayout(this.selectedBoard);
    this.contract = new ProcurementSystem(this.selectedBoard, !!options.practice);
    this.root.className = "procurement-machine";
    this.root.setAttribute("aria-label", "Appropriations pinball");
    this.root.innerHTML = `
          <div class="machine-shell">
            <header class="machine-header"><div class="agency-line"><span class="agency-seal">★</span><span>DEPARTMENT OF WARRR <small>PROCUREMENT DIVISION</small></span><button data-action="board" aria-label="Select procurement board">BOARD</button><button data-action="camera" aria-label="Show 3D camera angle">◎</button><button data-action="pause" aria-label="Pause game">Ⅱ</button><button data-action="sound" aria-label="Mute sound">♪</button></div><div class="board-menu" hidden></div>
              <div class="scoreboard"><div><span>CONTRACT VALUE</span><strong data-readout="budget">$0</strong></div><div><span>DELIVERY DELAY</span><strong data-readout="delay">+0.0 YR</strong></div><div><span>REQUIREMENTS</span><strong data-readout="balls">● ● ●</strong></div></div><div class="daily-machine-timer" data-readout="timer" hidden></div><div class="contract-preview" data-readout="preview"></div><div class="board-rule" data-readout="board-rule"></div><div class="hearing-mode" data-readout="mode">SHOOT AWARD • BLOCK II / RAMP • HYDRA / CLASSIFIED • RAILGUN / SPINNER • SEEKER</div>
            </header>
            <div class="table-viewport" aria-label="Touch lower left or right playfield to flip. Drag the plunger down to launch."><div class="table-caption"><span>● LIVE HEARING</span><span data-readout="objective">LIGHT SUPPLEMENTAL RAMP</span></div><div class="load-message">Opening the hearing…</div><output class="debug-readout" hidden></output><span class="plunger-hint" aria-hidden="true">PULL ↓</span><div class="touch-hints" aria-hidden="true"><span>TOUCH TO FLIP</span><span>TOUCH TO FLIP</span></div></div>
            <footer class="machine-footer"><div class="mission-strip"><span class="mission-light"></span><p data-readout="status">Pull the plunger down. Touch either lower side to flip.</p><span data-readout="combo">×1</span></div>
              <div class="bottom-line"><button data-action="discard">Discard draft &amp; exit</button><button data-action="launch" aria-label="Launch pinball">Launch</button><button data-action="authorize">Authorize ↗</button></div>
            </footer><div class="machine-dialog" hidden></div>
          </div>`;
    if (options.practice) {
      this.root.querySelector('[data-action="authorize"]')!.textContent = 'Finish practice';
      this.root.querySelector('[data-action="discard"]')!.textContent = 'Exit practice';
      this.root.querySelector('.agency-line small')!.textContent = 'FREE PLAY • NO CAMPAIGN CHANGES';
    }
    this.options.mount.append(this.root);
    this.viewport = this.root.querySelector(".table-viewport")!;
    this.bindInput();
    this.renderBoardLabel();
  }
  async start() {
    let physics = await PinballPhysics.create(this.layout);
    if (this.disposed) {
      physics.dispose();
      return;
    }
    if (this.layout.id !== this.selectedBoard) {
      physics.dispose();
      this.layout = resolveBoardLayout(this.selectedBoard);
      physics = await PinballPhysics.create(this.layout);
      if (this.disposed) { physics.dispose(); return; }
    }
    this.physics = physics;
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(this.qualityDpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.28;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute(
      "aria-label",
      "Three dimensional procurement pinball table",
    );
    this.viewport.prepend(this.renderer.domElement);
    this.viewport.querySelector(".load-message")?.remove();
    this.view = new TableView(this.layout);
    this.renderBoardLabel();
    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(this.viewport);
    this.resize();
    this.renderer.domElement.addEventListener(
      "webglcontextlost",
      (e) => {
        e.preventDefault();
        this.setPaused(true);
        this.showDialog(
          "Hearing interrupted",
          "The display was interrupted. Returning discards any unapproved draft without cost, profit, or delivery. Reopen procurement to start a fresh table.",
          "Return",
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
    this.readout("status").textContent = text;
  }
  private bindInput() {
    const signal = this.abort.signal;
    this.root.querySelector('[data-action="board"]')!.addEventListener("click", () => this.toggleBoardMenu(), { signal });
    this.root.querySelector('[data-action="launch"]')!.addEventListener('click', () => { this.unlockAudio(); this.charge = .7; this.launch(); }, { signal });
    this.root.querySelector('[data-action="discard"]')!.addEventListener("click", () => this.confirmDiscard(), { signal });
    this.root.addEventListener(
      "pointerdown",
      (e) => {
        if (
          (e.target as HTMLElement).tagName !== "CANVAS" ||
          this.paused ||
          this.authorized ||
          !this.view ||
          !this.physics
        )
          return;
        const rect = this.viewport.getBoundingClientRect(),
          knob = this.view.plungerScreen(rect.width, rect.height);
        const localX = e.clientX - rect.left,
          localY = e.clientY - rect.top;
        let control: Control | undefined;
        if (
          this.physics.state === "ready" &&
          !this.plungerDrag &&
          Math.abs(localX - knob.x) < 32 &&
          Math.abs(localY - knob.y) < 48
        ) {
          control = "launch";
          this.plungerDrag = {
            id: e.pointerId,
            startY: e.clientY,
            travel: Math.max(32, Math.min(75, rect.height * 0.09)),
          };
          this.charge = 0;
        } else if (localY > rect.height * 0.4)
          control = localX < rect.width / 2 ? "left" : "right";
        if (!control) return;
        e.preventDefault();
        this.pointers.set(e.pointerId, control);
        this.root.setPointerCapture(e.pointerId);
        this.unlockAudio();
      },
      { signal },
    );
    this.root.addEventListener(
      "pointermove",
      (e) => {
        if (this.plungerDrag?.id === e.pointerId) {
          this.charge = Math.max(
            0,
            Math.min(
              1,
              (e.clientY - this.plungerDrag.startY) / this.plungerDrag.travel,
            ),
          );
        }
      },
      { signal },
    );
    const release = (e: PointerEvent) => {
      const c = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (c === "launch") {
        this.plungerDrag = undefined;
        if (e.type === "pointerup" && this.charge > 0.08) this.launch();
        else this.charge = 0;
      }
    };
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
      this.root.addEventListener(event, release as EventListener, { signal });
    window.addEventListener(
      "keydown",
      (e) => {
        const key = e.key.toLowerCase();
        if (["arrowleft", "arrowright", "a", "d", " "].includes(key)) {
          e.preventDefault();
          if (!this.paused && !this.authorized) this.keys.add(key);
          this.unlockAudio();
        }
        if (e.repeat) return;
        if (key === "escape" || key === "p") this.togglePause();
        if (key === "f2") {
          e.preventDefault();
          this.debug = !this.debug;
        }
      },
      { signal },
    );
    window.addEventListener(
      "keyup",
      (e) => {
        const key = e.key.toLowerCase(),
          had = this.keys.delete(key);
        if (key === " " && had && !this.held("launch")) this.launch();
      },
      { signal },
    );
    window.addEventListener("blur", () => this.setPaused(true), { signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) this.setPaused(true);
      },
      { signal },
    );
        this.root
          .querySelector('[data-action="pause"]')!
          .addEventListener("click", () => this.togglePause(), { signal });
        this.root
          .querySelector('[data-action="camera"]')!
          .addEventListener("click", () => { if (this.physics?.state !== "playing" && !arcadePreferences.reducedMotion) this.view?.cameraAction(); }, { signal });
    this.root.querySelector('[data-action="sound"]')!.addEventListener(
      "click",
      (e) => {
        this.muted = !this.muted;
        (e.currentTarget as HTMLElement).textContent = this.muted ? "♪̸" : "♪";
        (e.currentTarget as HTMLElement).setAttribute(
          "aria-label",
          this.muted ? "Unmute sound" : "Mute sound",
        );
      },
      { signal },
    );
    this.root
      .querySelector('[data-action="authorize"]')!
      .addEventListener("click", () => this.authorize(), { signal });
  }
  private renderBoardLabel() {
    const board = PINBALL_BOARDS[this.selectedBoard];
    this.root.querySelector<HTMLElement>('[data-action="board"]')!.textContent = board.name.replace(/ TABLE$/, "");
    this.readout("board-rule").textContent = `${board.name} — ${this.ruleLabel(this.selectedBoard)}`;
    if (this.view) this.view.scene.background = new THREE.Color(board.accent).multiplyScalar(0.08);
    this.root.dataset.board = this.selectedBoard;
  }
  private ruleLabel(id: PinballBoardId) {
    return id === "audit_chamber" ? "High-risk audits: triple penalties, markup every 2 hits" : id === "supplemental_stadium" ? "Emergency bumper starts multiball, markup every 4 hits" : "Lock both war chests for multiball; emergency ball save";
  }
  private toggleBoardMenu() {
    const menu = this.root.querySelector<HTMLElement>(".board-menu")!;
    menu.replaceChildren();
    const available = this.options.practice ? PINBALL_BOARD_ORDER : currentRun.availableBoards();
    PINBALL_BOARD_ORDER.forEach(id => {
      const def = PINBALL_BOARDS[id], button = document.createElement("button");
      button.dataset.board = id;
      const unlocked = available.includes(id);
      const gameplayLocked = this.boardLocked && id !== this.selectedBoard;
      button.textContent = !unlocked
        ? `${def.name} — LOCKED: FY ${def.unlockFy} or ${def.unlockMansions} mansions`
        : gameplayLocked ? `${def.name} — TABLE ALREADY IN PLAY` : `${def.name} — ${this.ruleLabel(id)}`;
      button.disabled = !unlocked || gameplayLocked;
      button.setAttribute("aria-pressed", String(this.selectedBoard === id));
      button.onclick = async () => {
        if (!unlocked || this.authorized || (this.boardLocked && id !== this.selectedBoard)) return;
        if (id === this.selectedBoard) { menu.hidden = true; return; }
        this.selectedBoard = id;
        this.contract.setBoard(id);
        if (!this.options.practice) { currentRun.selectedBoard = id; currentRun.save(); }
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
      if (this.disposed || this.boardLocked || token !== this.boardSwitchToken || this.selectedBoard !== id) {
        nextPhysics.dispose();
        return;
      }
      const nextView = new TableView(layout);
      const previousPhysics = this.physics;
      const previousView = this.view;
      this.physics = nextPhysics;
      this.view = nextView;
      this.layout = layout;
      this.resize();
      previousPhysics.dispose();
      this.renderer.renderLists.dispose();
      previousView.dispose();
      this.renderBoardLabel();
      this.refresh();
    } catch {
      if (token === this.boardSwitchToken && this.selectedBoard === id) {
        this.selectedBoard = this.layout.id;
        this.contract.setBoard(this.layout.id);
        if (!this.options.practice) { currentRun.selectedBoard = this.layout.id; currentRun.save(); }
        this.renderBoardLabel();
        this.say("That table could not be opened. Your current board and contract are unchanged.");
      }
    } finally {
      if (token === this.boardSwitchToken) this.switchingBoard = false;
    }
  }
  private confirmDiscard() {
    if (this.authorized) return;
    if (this.options.practice) { this.options.onExit(); return; }
    this.showDialog("Discard this draft?", "No contract has been authorized. Discarding records no taxpayer cost, contractor profit, or delivery units.", "Discard & exit", () => {
      this.contract.discard();
      this.options.onExit();
    });
  }
  private lockBoardSelection() {
    this.boardLocked = true;
    this.root.querySelectorAll<HTMLButtonElement>(".board-menu button").forEach(button => {
      const id = button.dataset.board as PinballBoardId;
      if (id === this.selectedBoard || button.disabled) return;
      button.disabled = true;
      button.textContent = `${PINBALL_BOARDS[id].name} — TABLE ALREADY IN PLAY`;
    });
  }
  private held(control: Control) {
    return (
      [...this.pointers.values()].includes(control) ||
      (control === "launch"
        ? this.keys.has(" ")
        : control === "left"
          ? this.keys.has("a") || this.keys.has("arrowleft")
          : this.keys.has("d") || this.keys.has("arrowright"))
    );
  }
  private launch() {
    if (this.paused || this.authorized || this.switchingBoard || this.balls <= 0 || this.physics?.state !== 'ready') return;
    this.lockBoardSelection();
    this.physics?.launch(Math.max(0.35, this.charge));
    this.charge = 0;
  }
  setPaused(paused: boolean) {
    if (this.disposed || this.authorized || this.balls <= 0) return;
    this.paused = paused;
    this.keys.clear();
    this.pointers.clear();
    this.plungerDrag = undefined;
    this.charge = 0;
    this.accumulator = 0;
    if (paused)
      this.showDialog(
        "Hearing in recess",
        "Your contract is safe. Return when you’re ready to keep the money moving.",
        "Resume hearing",
        () => this.setPaused(false),
      );
    else this.hideDialog();
  }
  private togglePause() {
    this.setPaused(!this.paused);
  }
  private showDialog(
    title: string,
    body: string,
    label: string,
    action: () => void,
  ) {
    const d = this.root.querySelector<HTMLElement>(".machine-dialog")!;
    d.hidden = false;
    d.replaceChildren();
    const card = document.createElement("div");
    card.className = "dialog-card";
    const seal = document.createElement("span");
    seal.className = "dialog-seal";
    seal.textContent = "★";
    const h = document.createElement("h2");
    h.textContent = title;
    const p = document.createElement("p");
    p.textContent = body;
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = action;
    card.append(seal, h, p, b);
    d.append(card);
  }
  private hideDialog() {
    this.root.querySelector<HTMLElement>(".machine-dialog")!.hidden = true;
  }
  private authorize() {
    if (this.authorized) return;
    if (this.options.practice) { this.finishPractice(); return; }
    if (this.contract.state.value <= 0) {
      this.say(
        "A contract needs a requirement. Launch and hit a funding bumper.",
      );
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
    const itemList = Object.entries(this.contract.state.items)
      .filter(([, quantity]) => (quantity ?? 0) > 0)
      .map(([weapon, quantity]) => `${quantity} × ${weapon}`).join("; ") || "No units";
    this.showDialog(
      "Settlement recorded.",
      `${units} units (${itemList}). Cost: ${this.contract.formatBudget(this.contract.state.value)}. Contractor profit: ${this.contract.formatBudget(profit)}. Delivery: FY ${deliveryYear} to Active Operation. ${summary}`,
      this.options.initialBalls === 2 ? "View daily dossier ↗" : "Visit McLean ↗",
      () => (this.options.onAuthorize ?? this.options.onExit)(),
    );
    this.tone(880, 0.3);
  }
  private finishPractice() {
    if (this.authorized) return;
    this.authorized = true;
    this.keys.clear();
    this.pointers.clear();
    const score = this.contract.state.value;
    const key = 'warrr_pinball_practice_' + this.selectedBoard;
    let best = score;
    try { const previous = Number(localStorage.getItem(key)) || 0; best = Math.max(previous, score); localStorage.setItem(key, String(best)); } catch { /* local storage optional */ }
    this.showDialog("Practice complete", "Contract value: " + this.contract.formatBudget(score) + " • Local table best: " + this.contract.formatBudget(best) + ". Campaign funds and inventory were not changed.", "Return to title", () => this.options.onExit());
  }
  private closeTimedHearing() {
    if (this.balls <= 0 || this.authorized) return;
    this.balls = 0;
    this.keys.clear();
    this.pointers.clear();
    this.plungerDrag = undefined;
    this.charge = 0;
    this.say('DAILY DEADLINE EXPIRED • FILE YOUR CONTRACT');
    this.showDialog(
      'Appropriations deadline reached',
      'The committee has adjourned. The draft can still be authorized, or you may file a dossier without a contract.',
      this.contract.state.value > 0 ? 'Authorize contract' : 'File daily dossier',
      () => this.contract.state.value > 0 ? this.authorize() : this.options.onExit(),
    );
  }

  private activateMode(mode: HearingMode, seconds: number) {
    if (this.mode === mode || this.completedModes.has(mode) || this.modeQueue.some(next => next.mode === mode)) return;
    if (this.mode && this.elapsed < this.modeUntil && mode !== 'multiball' && mode !== 'wizard') {
      this.modeQueue.push({ mode, seconds });
      return;
    }
    this.completedModes.add(mode);
    this.mode = mode;
    this.modeHits = 0;
    this.modeUntil = this.elapsed + seconds;
    this.say(modeNames[mode] + " • MODE ACTIVE");
    this.tone(980, 0.22);
    pulseHaptic(24);
  }
  private modeGoal(mode: HearingMode) {
    return mode === 'no-bid' || mode === 'audit' || mode === 'revolving-door' ? 2 : mode === 'printer' || mode === 'recess' ? 4 : mode === 'multiball' ? 7 : 10;
  }
  private finishMode(success: boolean) {
    const mode = this.mode;
    if (!mode) return;
    this.mode = undefined;
    if (success) {
      this.successfulModes.add(mode);
      const jackpot = this.contract.applyBumper({ id: 'mode-jackpot-' + mode, x: 0, y: 0, radius: 0, label: modeNames[mode] + ' JACKPOT', value: mode === 'wizard' ? 60e9 : 15e9, delay: .1, color: 0xd7ae58, weapon: weaponForShot('cost-overrun'), quantity: 0, outcome: 'inflate', badgeFrame: 0 });
      this.say(modeNames[mode] + ' COMPLETE • ' + this.contract.formatBudget(jackpot.scaledValue));
      this.tone(1200, .3);
      pulseHaptic(45);
    }
    if (!this.wizardActivated && this.successfulModes.size >= 3 && this.physics?.state === 'playing') {
      this.wizardActivated = true;
      this.activateMode('wizard', 35);
      this.physics.startMultiball(3);
      return;
    }
    const next = this.modeQueue.shift();
    if (next) this.activateMode(next.mode, next.seconds);
  }
  private countModeShot(id: string, ramp: boolean, value: number) {
    if (!this.mode || value <= 0 || this.elapsed >= this.modeUntil) return;
    const mode = this.mode;
    const qualifies = mode === 'no-bid' ? ramp : mode === 'audit' ? id === 'black-budget' : mode === 'revolving-door' ? id === 'contract-award' : mode === 'multiball' ? (this.physics?.activeBallCount ?? 0) > 1 : true;
    if (qualifies && ++this.modeHits >= this.modeGoal(mode)) this.finishMode(true);
  }
  private processEvents() {
    for (const e of this.physics!.drainEvents()) {
      if (e.type === "launch") {
        this.say("Requirement filed. Aim for the committee targets.");
        this.tone(330, 0.08);
      }
      if (e.type === "save") {
        this.say("GRACE PERIOD • Saved. Pull the plunger to refile.");
        this.tone(440, 0.15);
      }
      if (e.type === "unstuck") {
        this.say("MARSHAL NUDGE • Ball returned to the hearing.");
        this.tone(220, 0.08);
      }
      if (e.type === "teleport") {
        this.view!.teleport(e.id);
        if (this.lastPortal && this.lastPortal !== e.id) this.activateMode("revolving-door", 20);
        this.lastPortal = e.id;
        this.say("CLASSIFIED TRANSFER • Ball rerouted through a black ledger.");
        this.tone(720, 0.18);
      }
      if (e.type === "drain") {
        this.balls--;
        this.contract.state.combo = 0;
        if (this.balls > 0) {
          this.physics!.reset();
          this.say(
            `${this.balls} requirements left. Pull down the plunger to refile.`,
          );
        } else if (this.options.practice) this.finishPractice();
        else
          this.showDialog(
            "The hearing is closed.",
            `Final contract: ${this.contract.formatBudget(this.contract.state.value)}. ${this.contract.state.value > 0 ? "Authorize it and send the invoice." : "No funding secured this time."}`,
            this.contract.state.value > 0
              ? "Authorize contract"
              : this.options.initialBalls === 2 ? "View daily dossier" : "Return to McLean",
            () =>
              this.contract.state.value > 0
                ? this.authorize()
                : this.options.onExit(),
          );
        this.tone(150, 0.2);
      }
      if (e.type === "hit" || e.type === "ramp") {
        this.view!.hit(e.id);
        pulseHaptic(e.type === "ramp" ? 18 : 5);
        this.comboExpiry = this.elapsed + 6;
        if (e.id.startsWith("sling")) {
          this.tone(260, 0.04);
          continue;
        }
        let value = 2e9,
          label = "COST OVERRUN",
          delay = 0.12;
        if (["cost-overrun", "scope-creep", "emergency-funding"].includes(e.id)) {
          this.qualifiedContracts = Math.min(3, this.qualifiedContracts + 1);
          value = 1e9 * this.qualifiedContracts;
          label = `CONTRACT QUALIFIED ${this.qualifiedContracts}/3`;
        }
        if (e.id === "contract-award") {
          value = this.qualifiedContracts > 0 ? this.qualifiedContracts * 6e9 : 1e9;
          delay = this.qualifiedContracts * 0.25;
          label = this.qualifiedContracts > 0 ? "CONTRACT AWARD COLLECTED" : "EMPTY AWARD CEREMONY";
          this.qualifiedContracts = 0;
        }
        if (e.id === "budget-printer") {
          this.printerHits++;
          if (this.printerHits >= 5) this.activateMode("printer", 20);
          value = 2e9 * this.printerHits;
          label = this.printerHits >= 5 ? "UNLIMITED FUNDING LIT" : `BUDGET PRINTER ${this.printerHits}/5`;
        }
        if (e.id === "spinner") {
          value = 1.2e9;
          label = "SPINNER • MARKUP ACCELERATING";
          delay = 0.08;
        }
        if (e.id === "war-chest-left" || e.id === "war-chest-right") {
          this.warChests.add(e.id);
          if (this.warChests.size === 2 && !this.completedModes.has("multiball") && this.physics!.startMultiball(3) > 1) {
            this.activateMode("multiball", 30);
          }
          value = 3e9;
          label = this.warChests.size === 2 ? "WAR CHESTS FILLED — MULTIBALL QUALIFIED" : "WAR CHEST FILLED";
        }
        if (["drop-bid", "drop-review", "drop-approve"].includes(e.id)) {
          this.dropBank.add(e.id);
          if (this.dropBank.size === 3) this.activateMode("no-bid", 25);
          value = 1e9;
          label = this.dropBank.size === 3 ? "NO-BID CONTRACT RAMP LIT" : "PROCUREMENT BANK HIT";
        }
        if (e.id === "sole-source") {
          value = 3e9;
          label = "SOLE-SOURCE AWARD";
        }
        if (e.id === "scope-creep") {
          value = 2.5e9;
          label = "SCOPE EXPANDED";
        }
        if (e.id === "emergency-funding") {
          value = 3.5e9;
          label = "URGENT NEED — FUNDING RELEASED";
        }
        if (e.id === "classified") {
          value = 4e9;
          label = "CLASSIFIED ADDENDUM";
          this.activateMode("audit", 20);
          delay = 0.25;
        }
        if (e.id === "black-budget") {
          value = 5e9;
          label = "BLACK BUDGET UNLOCKED";
          this.activateMode("audit", 20);
          delay = 0.3;
        }
        if (e.id === "audit") {
          value = this.selectedBoard === "audit_chamber" ? -3e9 : -1e9;
          if (this.mode === "audit") this.finishMode(false);
          label = "AUDIT — EFFICIENCY DETECTED";
          delay = -0.1;
        }
        if (this.layout.bonusTargets.some((target) => target.id === e.id)) {
          this.targets.add(e.id);
          value = 1e9;
          label =
            this.targets.size === 3
              ? "SUPPLEMENTAL RAMP LIT"
              : "COMMITTEE VOTE SECURED";
          this.view!.setTargets(this.targets);
          if (this.targets.size === 3 && !this.recessGranted) {
            this.recessGranted = true;
            this.activateMode('recess', 15);
            this.physics!.extendBallSave(15);
          }
        }
        if (e.type === "ramp") {
          value = this.dropBank.size === 3 ? 25e9 : this.targets.size === 3 ? 18e9 : 8e9;
          delay = 0.4;
          label =
            this.dropBank.size === 3 ? "NO-BID CONTRACT JACKPOT" : this.targets.size === 3 ? "SUPPLEMENTAL JACKPOT" : "ELEVATED FUNDING APPROVED";
          this.targets.clear();
          this.dropBank.clear();
          this.view!.setTargets(this.targets);
        }
        if (value > 0 && this.mode && this.elapsed < this.modeUntil) {
          if (this.mode === "printer") value *= 1.5;
          if (this.mode === "no-bid" && e.type === "ramp") value *= 2;
          if (this.mode === "audit" && e.id === "black-budget") value *= 2;
          if (this.mode === "revolving-door" && e.id === "contract-award") value *= 2;
          if (this.mode === "multiball" && this.physics!.activeBallCount > 1) value *= 1.5;
          if (this.mode === "recess") value *= 1.25;
          if (this.mode === "wizard") value *= 3;
        }
        const result = this.contract.applyBumper({
          id: e.id,
          x: 0,
          y: 0,
          radius: 0,
          label,
          value,
          delay,
          color: 0xffcc66,
          weapon: weaponForShot(e.id, e.type === "ramp"),
          quantity: value < 0 ? 0 : e.type === "ramp" ? 8 : 1,
          outcome: value < 0 ? "efficiency" : "inflate",
          badgeFrame: 0,
        });
        if (this.contract.claimEmergencyMultiball()) {
          if (this.selectedBoard === "supplemental_stadium" && !this.completedModes.has("multiball") && this.physics!.startMultiball(3) > 1) {
            this.activateMode("multiball", 30);
          } else this.physics!.extendBallSave(8);
        }
        this.lockBoardSelection();
        this.say(
          `${label}  ${result.scaledValue < 0 ? "−" : "+"}${this.contract.formatBudget(Math.abs(result.scaledValue))}`,
        );
        this.tone(
          e.type === "ramp" ? 880 : e.id.startsWith("target") ? 640 : 460,
          0.09,
        );
        this.countModeShot(e.id, e.type === "ramp", value);
      }
    }
  }
  private refresh() {
    const mode = this.mode && this.elapsed < this.modeUntil ? this.mode : undefined;
    const live = this.physics?.activeBallCount ?? 0;
    this.readout("mode").textContent = mode ? `${modeNames[mode]} • ${this.modeHits}/${this.modeGoal(mode)} • ${Math.ceil(this.modeUntil - this.elapsed)}s • ${live} BALL${live === 1 ? "" : "S"}` : "AWARD: BLOCK II • RAMP: HYDRA • CLASSIFIED: RAILGUN • SPINNER: SEEKER";
    this.view?.setModeLighting(mode ?? "", new Set([...this.warChests, ...this.dropBank]));
    const timer = this.readout('timer') as HTMLElement;
    const deadline = this.options.maxActiveSeconds;
    timer.hidden = !deadline;
    if (deadline) {
      const remaining = Math.max(0, Math.ceil(deadline - this.elapsed));
      timer.textContent = 'DAILY HEARING DEADLINE  ' +
        String(Math.floor(remaining / 60)).padStart(2, '0') + ':' +
        String(remaining % 60).padStart(2, '0');
    }
    this.readout("budget").textContent = this.contract.formatBudget(
      this.contract.state.value,
    );
    this.readout("delay").textContent =
      `+${this.contract.state.leadTimeDelay.toFixed(1)} YR`;
    this.readout("balls").textContent = Array.from({ length: Math.max(this.options.initialBalls ?? 3, this.balls) }, (_, i) =>
      i < this.balls ? "●" : "○",
    ).join(" ");
    const units = Object.values(this.contract.state.items).reduce((sum, n) => sum + (n ?? 0), 0);
    const types = Object.entries(this.contract.state.items).filter(([, n]) => (n ?? 0) > 0).map(([type, quantity]) => `${quantity}×${type}`).join(", ") || "no units yet";
    const speed = currentRun.activeDoctrine?.effect.productionSpeed ?? 1;
    const eta = currentRun.currentFY + Math.max(1, Math.ceil(this.contract.state.leadTimeDelay / speed));
    const profit = this.contract.state.value * 0.15 * (currentRun.activeDoctrine?.effect.profitMargin ?? 1);
    this.readout("preview").textContent = this.options.practice ? `Practice score • ${units} virtual units • no campaign settlement` : `Draft: ${types} (${units} total) • cost ${this.contract.formatBudget(this.contract.state.value)} • profit ${this.contract.formatBudget(profit)} • FY ${eta} • Active Operation`;
    this.readout("combo").textContent = `×${this.contract.comboMultiplier()}`;
    this.readout("objective").textContent =
      this.physics?.activeBallCount && this.physics.activeBallCount > 1
        ? "MULTIBALL • KEEP ALL BALLS LIVE"
        : this.warChests.size === 1 ? "WAR CHEST 1/2 • SHOOT THE OTHER"
        : this.dropBank.size === 3
          ? "NO-BID CONTRACT RAMP LIT"
          : this.qualifiedContracts > 0
            ? `SHOOT AWARD • ${this.qualifiedContracts} CONTRACTS READY`
            : `QUALIFY CONTRACTS ${this.qualifiedContracts}/3`;
    for (const c of ["left", "right"] as Side[])
      this.root.classList.toggle(`${c}-held`, this.held(c));
    const hint = this.root.querySelector<HTMLElement>(".plunger-hint")!;
    hint.hidden =
      this.physics?.state !== "ready" || this.paused || this.authorized;
    if (this.view) {
      const rect = this.viewport.getBoundingClientRect(),
        knob = this.view.plungerScreen(rect.width, rect.height);
      hint.style.left = `${knob.x}px`;
      hint.style.top = `${knob.y - 28}px`;
    }
    this.view?.setPlunger(this.charge);
    (
      this.root.querySelector('[data-action="authorize"]') as HTMLButtonElement
    ).disabled = (!this.options.practice && this.contract.state.value <= 0) || this.authorized;
    (this.root.querySelector('[data-action="launch"]') as HTMLButtonElement).disabled = this.physics?.state !== "ready" || this.paused || this.authorized || this.balls <= 0 || this.switchingBoard;
  }
  private unlockAudio() {
    if (!this.audio && !this.muted) {
      try {
        this.audio = new AudioContext();
      } catch {}
    }
    void this.audio?.resume();
  }
  private tone(frequency: number, duration: number) {
    if (!this.audio || this.muted) return;
    const o = this.audio.createOscillator(),
      g = this.audio.createGain(),
      t = this.audio.currentTime;
    o.type = "sine";
    o.frequency.setValueAtTime(frequency, t);
    o.frequency.exponentialRampToValueAtTime(frequency * 0.65, t + duration);
    g.gain.setValueAtTime(0.035, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    o.connect(g);
    g.connect(this.audio.destination);
    o.start();
    o.stop(t + duration);
    o.onended = () => {
      o.disconnect();
      g.disconnect();
    };
  }
  private frame = (now: number) => {
    if (this.disposed || !this.physics || !this.view || !this.renderer) return;
    const rawDelta = Math.max(0, (now - this.lastTime) / 1000);
    const dt = Math.min(rawDelta, 0.05);
    this.lastTime = now;
    this.metricFrames.push(rawDelta * 1000);
    if (this.metricFrames.length > 600) this.metricFrames.shift();
    if (!this.paused && !this.authorized && this.balls > 0) {
      this.elapsed += dt;
      if (this.options.maxActiveSeconds && this.elapsed >= this.options.maxActiveSeconds) {
        this.closeTimedHearing();
      }
      if (this.balls > 0) {
        if (this.mode && this.elapsed >= this.modeUntil) this.finishMode(false);
        if (this.elapsed > this.comboExpiry) this.contract.state.combo = 0;
        if (
          this.keys.has(" ") &&
          !this.plungerDrag &&
          this.physics.state === "ready"
        )
          this.charge = Math.min(1, this.charge + dt * 0.9);
        this.accumulator += dt;
        let steps = 0;
        while (this.accumulator >= 1 / 120 && steps++ < 6) {
          this.physics.step(1 / 120, {
            left: this.held("left"),
            right: this.held("right"),
          });
          this.processEvents();
          this.accumulator -= 1 / 120;
        }
      }
    }
    this.view.sync(this.physics, dt);
    this.view.debug(this.physics, this.debug);
    if (now - this.lastHudRefresh >= 100) { this.refresh(); this.lastHudRefresh = now; }
    this.view.setPlunger(this.charge);
    if (!this.paused && now - this.lastQualityCheck > 4000 && this.metricFrames.length > 90) {
      this.lastQualityCheck = now;
      const recent = this.metricFrames.slice(-90);
      const average = recent.reduce((a, b) => a + b, 0) / recent.length;
      if (average > 24 && this.qualityDpr > 0.75) { this.qualityDpr = Math.max(0.75, this.qualityDpr - 0.25); this.renderer.setPixelRatio(this.qualityDpr); this.resize(); }
      if (average > 30) this.renderer.shadowMap.enabled = false;
    }
    this.renderer.render(this.view.scene, this.view.camera);
    const out = this.root.querySelector<HTMLOutputElement>(".debug-readout")!;
    out.hidden = !this.debug;
    if (this.debug)
      out.textContent = `${this.physics.state} · ${this.physics.velocity.length().toFixed(2)} m/s · ${this.renderer.info.render.calls} draws · ${(1000 / (this.metricFrames.reduce((a, b) => a + b, 0) / this.metricFrames.length)).toFixed(0)} FPS`;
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
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.resizeObserver?.disconnect();
    this.view?.dispose();
    this.physics?.dispose();
    this.renderer?.dispose();
    void this.audio?.close();
    this.root.remove();
    if (!this.options.practice) currentRun.save();
  }
}
