import * as THREE from 'three';
import {
  DISTRICTS,
  ESTATE_AMENITIES,
  MANSION_VARIANTS,
  PR_STUNTS,
  ZONING_QUOTES,
  type EstateRecord,
} from '../data/mansions';
import { mansionSystem } from '../game/MansionSystem';
import { synthSfx } from '../managers/SynthSfx';
import { currentRun } from '../state/RunState';
import { Mclean3DView } from './Mclean3DView';
import { resolveGrowthStage, resolveOpticsAtmosphere } from './McleanProgression';
import './mclean3d.css';

export interface Mclean3DOverlayOptions {
  mount: HTMLElement;
  newBuilds: EstateRecord[];
  slushCredited: number;
  onNextYear: () => void;
}

function formatMoney(value: number): string {
  if (value >= 1e12) return `$${(value / 1e12).toFixed(2)}T`;
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(0)}M`;
  return `$${Math.round(value).toLocaleString()}`;
}

/**
 * Interactive 3D McLean Estate Empire DOM shell + WebGL canvas mounted over Phaser.
 * Handles touch orbit/pinch/tap raycasting, live Estate Dossier remodeling/amenities,
 * PR Laundering, and Ribbon-Cutting celebrations with zero scene reloads.
 */
export class Mclean3DOverlay {
  private readonly root = document.createElement('section');
  private readonly viewport: HTMLElement;
  private readonly sheet: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly abort = new AbortController();

  private renderer?: THREE.WebGLRenderer;
  private view?: Mclean3DView;
  private resizeObserver?: ResizeObserver;
  private raf = 0;
  private lastTime = 0;
  private disposed = false;

  // Touch & pointer orbit/pinch state
  private readonly activePointers = new Map<number, { x: number; y: number }>();
  private dragStart: { x: number; y: number; moved: boolean } | null = null;
  private lastPinchDist = 0;
  private selectedEstateIdx: number | null = null;
  private toastTimer?: number;

  constructor(private readonly options: Mclean3DOverlayOptions) {
    this.root.className = 'mclean-3d-root';
    this.root.setAttribute('aria-label', 'McLean 3D Expansion Authority');
    this.root.innerHTML = `
      <div class="mclean-shell">
        <header class="mclean-hud">
          <div class="mclean-title-row">
            <div>
              <h1>MCLEAN EXPANSION AUTHORITY</h1>
              <p class="mclean-stage-subtitle" data-el="stage-line"></p>
            </div>
            <span class="mclean-tier-pill" data-el="tier-pill">TIER 0</span>
          </div>
          <div class="mclean-metrics">
            <div><span>ESTATES</span><strong data-el="estates">0</strong></div>
            <div><span>SLUSH FUND</span><strong data-el="slush">$0</strong></div>
            <div><span>PERKS</span><strong data-el="perks">+0% / +0%</strong></div>
          </div>
          <div class="mclean-heat-row">
            <span data-el="heat-label">OPTICS 0/100 (DISCREET)</span>
            <div class="mclean-heat-track"><div class="mclean-heat-fill" data-el="heat-fill"></div></div>
          </div>
          <div class="mclean-progress-row">
            <span data-el="next-label">NEXT ESTATE</span>
            <div class="mclean-progress-track"><div class="mclean-progress-fill" data-el="next-fill"></div></div>
          </div>
        </header>

        <div class="mclean-viewport" aria-label="Drag to orbit McLean in 3D. Pinch to zoom. Tap any estate to inspect.">
          <div class="mclean-optics-banner" data-el="optics-banner"></div>
          <div class="mclean-cam-controls">
            <button type="button" data-cam="tour" aria-pressed="false" title="Auto-orbit tour">TOUR</button>
            <button type="button" data-cam="zoom-in" aria-label="Zoom in">＋</button>
            <button type="button" data-cam="zoom-out" aria-label="Zoom out">－</button>
            <button type="button" data-cam="overview" title="Reset overview">◎</button>
          </div>
          <div class="mclean-toast" data-el="toast" hidden></div>
        </div>

        <footer class="mclean-dock">
          <button type="button" class="mclean-btn mclean-btn--pr" data-action="pr">PR LAUNDERING</button>
          <button type="button" class="mclean-btn mclean-btn--inspect" data-action="inspect">UPGRADE ESTATE</button>
          <button type="button" class="mclean-btn mclean-btn--next" data-action="next">NEXT FISCAL YEAR →</button>
        </footer>

        <div class="mclean-sheet-backdrop" data-el="sheet-backdrop" hidden></div>
        <aside class="mclean-sheet" data-el="sheet" hidden></aside>
      </div>
    `;

    this.options.mount.append(this.root);
    this.viewport = this.root.querySelector<HTMLElement>('.mclean-viewport')!;
    this.sheet = this.root.querySelector<HTMLElement>('[data-el="sheet"]')!;
    this.toastEl = this.root.querySelector<HTMLElement>('[data-el="toast"]')!;
  }

  start() {
    if (this.disposed) return;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.viewport.prepend(this.renderer.domElement);

    this.view = new Mclean3DView();
    this.syncWorld();
    this.view.resetOverview(currentRun.mansionsBuilt);

    this.resizeObserver = new ResizeObserver(this.handleResize);
    this.resizeObserver.observe(this.viewport);
    this.handleResize();
    this.bindControls();

    if (this.options.slushCredited > 0) {
      this.showToast(`+${formatMoney(this.options.slushCredited)} CREDITED TO EXECUTIVE SLUSH FUND`);
    }

    if (this.options.newBuilds.length > 0) {
      const latest = this.options.newBuilds[this.options.newBuilds.length - 1];
      this.view.celebrate(latest.index);
      this.view.setSelectedEstate(latest.index);
      synthSfx.play('mansion_fanfare');
      this.openRibbonCuttingSheet(latest, this.options.newBuilds.length);
    }

    this.lastTime = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private el(name: string): HTMLElement {
    return this.root.querySelector<HTMLElement>(`[data-el="${name}"]`)!;
  }

  private syncWorld() {
    mansionSystem.ensureLedger();
    const bonuses = mansionSystem.getBonuses();
    const stage = resolveGrowthStage(currentRun.mansionsBuilt);
    const atmosphere = resolveOpticsAtmosphere(bonuses.opticsHeat);

    this.view?.rebuild(currentRun.estateLedger, bonuses);

    this.el('tier-pill').textContent = `TIER ${stage.tier}`;
    this.el('stage-line').textContent = `${stage.title} — ${stage.subtitle}`;
    this.el('estates').textContent = `${currentRun.mansionsBuilt} (${mansionSystem.unlockedDistricts().length}/6 DISTRICTS)`;
    this.el('slush').textContent = formatMoney(currentRun.executiveWealth);

    const profitPct = Math.round((bonuses.profitMultiplier - 1) * 100);
    const pinballPct = Math.round((bonuses.pinballValueMultiplier - 1) * 100);
    this.el('perks').textContent = `+${profitPct}% PROFIT · +${pinballPct}% PINBALL`;

    const heat = bonuses.opticsHeat;
    this.el('heat-label').textContent = `OPTICS HEAT: ${heat}/100 (${bonuses.opticsStatus})`;
    const heatFill = this.el('heat-fill');
    heatFill.style.width = `${heat}%`;
    heatFill.dataset.level = heat >= 100 ? 'scandal' : heat >= 70 ? 'high' : heat >= 35 ? 'med' : 'low';

    const nextCost = currentRun.mansionCost();
    const prevCost = currentRun.mansionsBuilt > 0 ? currentRun.mansionCost(currentRun.mansionsBuilt - 1) : 0;
    const pct = Math.max(0, Math.min(100, Math.round(((currentRun.contractorProfit - prevCost) / Math.max(1, nextCost - prevCost)) * 100)));
    this.el('next-label').textContent = `NEXT ESTATE: ${formatMoney(nextCost)} (${pct}%) • ${stage.nextMilestoneLabel}`;
    this.el('next-fill').style.width = `${pct}%`;

    const banner = this.el('optics-banner');
    banner.textContent = atmosphere.banner;
    banner.dataset.status = atmosphere.status.toLowerCase().replace(' ', '-');
  }

  private bindControls() {
    const signal = this.abort.signal;
    const canvas = this.renderer!.domElement;

    canvas.addEventListener(
      'pointerdown',
      (e) => {
        synthSfx.unlock();
        canvas.setPointerCapture(e.pointerId);
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.activePointers.size === 1) {
          this.dragStart = { x: e.clientX, y: e.clientY, moved: false };
        } else if (this.activePointers.size === 2) {
          const pts = [...this.activePointers.values()];
          this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          this.dragStart = null;
        }
      },
      { signal },
    );

    canvas.addEventListener(
      'pointermove',
      (e) => {
        const prev = this.activePointers.get(e.pointerId);
        if (!prev || !this.view) return;
        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (this.activePointers.size === 2) {
          const pts = [...this.activePointers.values()];
          const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          if (this.lastPinchDist > 0) {
            this.view.zoomBy((this.lastPinchDist - dist) * 0.06);
          }
          this.lastPinchDist = dist;
          return;
        }

        if (this.dragStart && Math.hypot(e.clientX - this.dragStart.x, e.clientY - this.dragStart.y) > 7) {
          this.dragStart.moved = true;
        }
        this.view.orbitBy(dx, dy);
        this.syncTourButton();
      },
      { signal },
    );

    const onPointerEnd = (e: PointerEvent) => {
      const wasTap = this.dragStart && !this.dragStart.moved && this.activePointers.size === 1;
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) this.lastPinchDist = 0;

      if (wasTap && this.view && e.type === 'pointerup') {
        const rect = canvas.getBoundingClientRect();
        const picked = this.view.pickEstate(e.clientX, e.clientY, rect);
        if (picked !== null) {
          const estate = currentRun.estateLedger[picked];
          if (estate) {
            synthSfx.play('ui_click', 1.12);
            this.selectedEstateIdx = picked;
            this.view.setSelectedEstate(picked);
            this.openEstateDossier(estate);
          }
        }
      }
      if (this.activePointers.size === 0) this.dragStart = null;
    };

    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      canvas.addEventListener(ev, onPointerEnd as EventListener, { signal });
    }

    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.view?.zoomBy(e.deltaY * 0.02);
      },
      { passive: false, signal },
    );

    // Camera buttons
    this.root.querySelector('[data-cam="tour"]')!.addEventListener(
      'click',
      () => {
        if (!this.view) return;
        this.view.autoTour = !this.view.autoTour;
        synthSfx.play('ui_click');
        this.syncTourButton();
      },
      { signal },
    );
    this.root.querySelector('[data-cam="zoom-in"]')!.addEventListener(
      'click',
      () => {
        this.view?.zoomBy(-4.5);
        synthSfx.play('ui_click', 1.1);
      },
      { signal },
    );
    this.root.querySelector('[data-cam="zoom-out"]')!.addEventListener(
      'click',
      () => {
        this.view?.zoomBy(4.5);
        synthSfx.play('ui_click', 0.9);
      },
      { signal },
    );
    this.root.querySelector('[data-cam="overview"]')!.addEventListener(
      'click',
      () => {
        this.selectedEstateIdx = null;
        this.view?.resetOverview(currentRun.mansionsBuilt);
        this.closeSheet();
        synthSfx.play('ui_click');
      },
      { signal },
    );

    // Bottom action dock
    this.root.querySelector('[data-action="pr"]')!.addEventListener(
      'click',
      () => {
        synthSfx.play('ui_click');
        this.openPRModal();
      },
      { signal },
    );
    this.root.querySelector('[data-action="inspect"]')!.addEventListener(
      'click',
      () => {
        const latest =
          this.selectedEstateIdx !== null
            ? currentRun.estateLedger[this.selectedEstateIdx]
            : mansionSystem.latestBuild();
        if (!latest) {
          synthSfx.play('out_of_ammo');
          this.showToast('BUILD YOUR FIRST MANSION ($2.0B PROFIT) TO BOLT ON LUXURY AMENITIES');
          return;
        }
        synthSfx.play('ui_click', 1.1);
        this.selectedEstateIdx = latest.index;
        this.view?.setSelectedEstate(latest.index);
        this.openEstateDossier(latest);
      },
      { signal },
    );
    this.root.querySelector('[data-action="next"]')!.addEventListener(
      'click',
      () => {
        synthSfx.play('ui_click', 1.15);
        this.options.onNextYear();
      },
      { signal },
    );

    this.el('sheet-backdrop').addEventListener('click', () => this.closeSheet(), { signal });
  }

  private syncTourButton() {
    const btn = this.root.querySelector<HTMLButtonElement>('[data-cam="tour"]');
    if (!btn || !this.view) return;
    btn.setAttribute('aria-pressed', String(this.view.autoTour));
  }

  private openSheet(html: string) {
    this.el('sheet-backdrop').hidden = false;
    this.sheet.hidden = false;
    this.sheet.innerHTML = html;
  }

  private closeSheet() {
    this.el('sheet-backdrop').hidden = true;
    this.sheet.hidden = true;
    this.sheet.replaceChildren();
  }

  private openEstateDossier(estate: EstateRecord) {
    const variant = mansionSystem.variantById(estate.variantId);
    const district = DISTRICTS.find((d) => d.id === estate.districtId);
    const installed = estate.amenities ?? [];
    const totalEstates = currentRun.estateLedger.length;

    const rows = ESTATE_AMENITIES.map((amenity) => {
      const hasIt = installed.includes(amenity.id);
      const canAfford = currentRun.executiveWealth >= amenity.cost;
      return `
        <div class="dossier-row ${hasIt ? 'is-owned' : ''}">
          <div class="dossier-row-info">
            <strong>${amenity.name}</strong>
            <div class="dossier-tags">${amenity.tag} • +${amenity.heat} HEAT</div>
            <p>${amenity.blurb}</p>
          </div>
          <button type="button" class="dossier-buy" data-install="${amenity.id}" ${hasIt || !canAfford ? 'disabled' : ''}>
            ${hasIt ? 'INSTALLED ✓' : `INSTALL<br>${formatMoney(amenity.cost)}`}
          </button>
        </div>
      `;
    }).join('');

    this.openSheet(`
      <div class="sheet-header">
        <div>
          <span class="sheet-kicker">ESTATE #${estate.index + 1} OF ${totalEstates} • ${district?.name ?? 'MCLEAN'}</span>
          <h2>${variant.name}</h2>
          <p class="sheet-sub">${variant.subtitle} • FY ${estate.fiscalYear} • Funded by ${estate.program}</p>
        </div>
        <button type="button" class="sheet-close" data-sheet-close aria-label="Close">✕</button>
      </div>
      <div class="sheet-toolbar">
        ${totalEstates > 1 ? '<button type="button" data-cycle-estate="-1">◀ PREV</button><button type="button" data-cycle-estate="1">NEXT ▶</button>' : ''}
        <button type="button" class="sheet-remodel" data-remodel>REMODEL 3D STYLE ↻</button>
      </div>
      <div class="sheet-slush">SLUSH FUND AVAILABLE: <strong>${formatMoney(currentRun.executiveWealth)}</strong></div>
      <div class="dossier-list">${rows}</div>
    `);

    this.sheet.querySelector('[data-sheet-close]')!.addEventListener('click', () => this.closeSheet());
    this.sheet.querySelector('[data-remodel]')!.addEventListener('click', () => {
      const idx = MANSION_VARIANTS.findIndex((v) => v.id === estate.variantId);
      const next = MANSION_VARIANTS[(idx + 1) % MANSION_VARIANTS.length];
      mansionSystem.setEstateVariant(estate.index, next.id);
      synthSfx.play('ui_click', 1.25);
      this.syncWorld();
      this.view?.setSelectedEstate(estate.index);
      this.view?.celebrate(estate.index);
      this.openEstateDossier(currentRun.estateLedger[estate.index]);
    });

    this.sheet.querySelectorAll<HTMLButtonElement>('[data-cycle-estate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = Number(btn.dataset.cycleEstate);
        const nextIdx = (estate.index + dir + totalEstates) % totalEstates;
        this.selectedEstateIdx = nextIdx;
        this.view?.setSelectedEstate(nextIdx);
        synthSfx.play('ui_click');
        this.openEstateDossier(currentRun.estateLedger[nextIdx]);
      });
    });

    this.sheet.querySelectorAll<HTMLButtonElement>('[data-install]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const amenityId = btn.dataset.install!;
        const res = mansionSystem.installAmenity(estate.index, amenityId);
        if (!res.ok) {
          synthSfx.play('out_of_ammo');
          this.showToast(res.message);
          return;
        }
        synthSfx.play(res.scandal ? 'friendly_fire' : 'mansion_fanfare');
        this.syncWorld();
        this.view?.setSelectedEstate(estate.index);
        this.view?.celebrate(estate.index);
        this.showToast(res.message);
        this.openEstateDossier(currentRun.estateLedger[estate.index]);
      });
    });
  }

  private openPRModal() {
    const bonuses = mansionSystem.getBonuses();
    const rows = PR_STUNTS.map((stunt) => {
      const canAfford = currentRun.executiveWealth >= stunt.cost;
      const tags = [
        `-${stunt.heatReduction} OPTICS HEAT`,
        stunt.readinessGain > 0 ? `+${stunt.readinessGain}% READINESS` : '',
        stunt.nextFyPinballBonus > 0 ? `+${Math.round(stunt.nextFyPinballBonus * 100)}% NEXT FY PINBALL` : '',
      ]
        .filter(Boolean)
        .join(' • ');
      return `
        <div class="dossier-row">
          <div class="dossier-row-info">
            <strong>${stunt.name}</strong>
            <div class="dossier-tags">${tags}</div>
            <p>${stunt.blurb}</p>
          </div>
          <button type="button" class="dossier-buy dossier-buy--pr" data-stunt="${stunt.id}" ${!canAfford ? 'disabled' : ''}>
            EXECUTE<br>${formatMoney(stunt.cost)}
          </button>
        </div>
      `;
    }).join('');

    this.openSheet(`
      <div class="sheet-header">
        <div>
          <span class="sheet-kicker">OPTICS CONTROL • HEAT ${bonuses.opticsHeat}/100 (${bonuses.opticsStatus})</span>
          <h2>PR LAUNDERING OPERATIONS</h2>
          <p class="sheet-sub">Clear press vans and IG Audit blimps straight off your 3D skyline.</p>
        </div>
        <button type="button" class="sheet-close" data-sheet-close aria-label="Close">✕</button>
      </div>
      <div class="sheet-slush">SLUSH FUND AVAILABLE: <strong>${formatMoney(currentRun.executiveWealth)}</strong></div>
      <div class="dossier-list">${rows}</div>
    `);

    this.sheet.querySelector('[data-sheet-close]')!.addEventListener('click', () => this.closeSheet());
    this.sheet.querySelectorAll<HTMLButtonElement>('[data-stunt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = mansionSystem.runPRStunt(btn.dataset.stunt!);
        if (!res.ok) {
          synthSfx.play('out_of_ammo');
          this.showToast(res.message);
          return;
        }
        synthSfx.play('hearing_gavel');
        this.syncWorld();
        this.view?.triggerPRGala();
        this.showToast(res.message);
        this.openPRModal();
      });
    });
  }

  private openRibbonCuttingSheet(estate: EstateRecord, countBuilt: number) {
    const variant = mansionSystem.variantById(estate.variantId);
    const district = DISTRICTS.find((d) => d.id === estate.districtId);
    const quote = ZONING_QUOTES[estate.index % ZONING_QUOTES.length];

    this.openSheet(`
      <div class="sheet-header ribbon-card">
        <div>
          <span class="sheet-kicker">${countBuilt > 1 ? `${countBuilt} NEW ESTATES AUTHORIZED` : 'RIBBON-CUTTING CEREMONY'}</span>
          <h2>${variant.name}</h2>
          <p class="sheet-sub">${district?.name ?? 'MCLEAN'} • FY ${estate.fiscalYear} • ${variant.perkSummary}</p>
        </div>
      </div>
      <p class="ribbon-quote">${quote}</p>
      <div class="ribbon-actions">
        <button type="button" class="mclean-btn mclean-btn--inspect" data-ribbon-inspect>INSPECT &amp; UPGRADE</button>
        <button type="button" class="mclean-btn mclean-btn--next" data-ribbon-close>POP CHAMPAGNE 🥂</button>
      </div>
    `);

    this.sheet.querySelector('[data-ribbon-close]')!.addEventListener('click', () => {
      synthSfx.play('ui_click');
      this.closeSheet();
    });
    this.sheet.querySelector('[data-ribbon-inspect]')!.addEventListener('click', () => {
      synthSfx.play('ui_click', 1.1);
      this.openEstateDossier(estate);
    });
  }

  private showToast(message: string) {
    window.clearTimeout(this.toastTimer);
    this.toastEl.textContent = message;
    this.toastEl.hidden = false;
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.hidden = true;
    }, 3200);
  }

  private handleResize = () => {
    if (!this.renderer || !this.view) return;
    const { width, height } = this.viewport.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    this.renderer.setSize(width, height, false);
    this.view.resize(width, height);
  };

  private frame = (now: number) => {
    if (this.disposed || !this.renderer || !this.view) return;
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    this.view.update(dt);
    this.renderer.render(this.view.scene, this.view.camera);
    this.raf = requestAnimationFrame(this.frame);
  };

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    window.clearTimeout(this.toastTimer);
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.resizeObserver?.disconnect();
    this.view?.dispose();
    this.renderer?.dispose();
    this.root.remove();
    currentRun.save();
  }
}
