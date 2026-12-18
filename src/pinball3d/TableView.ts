import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  TABLE,
  LAUNCH_POST,
  APPROPRIATIONS_LAYOUT,
  type BoardLayout,
  RAMP_SAMPLES,
  FLIPPERS,
  flipperVertices,
  type Part,
} from './table';
import type { PinballPhysics, Side } from './PinballPhysics';
import { getBoardTheme, type BoardTheme } from './BoardThemes';

function hull(vertices: number[]) {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i < vertices.length; i += 3) {
    points.push(new THREE.Vector3(vertices[i], vertices[i + 1], vertices[i + 2]));
  }
  return new ConvexGeometry(points);
}

function geometry(p: Part) {
  if (p.kind === 'surface') {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p.vertices!, 3));
    g.setIndex(p.indices!);
    g.computeVertexNormals();
    return g;
  }
  return p.kind === 'box'
    ? new THREE.BoxGeometry(...p.size!)
    : p.kind === 'cylinder'
      ? new THREE.CylinderGeometry(p.radius!, p.radius!, p.height!, 24)
      : hull(p.vertices!);
}

function paintTexture(
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  paint(ctx);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

interface GagParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
  maxLife: number;
}

/**
 * All colliding shapes are rendered from table.ts.
 * BoardThemes supplies per-table lighting, painted skins, procedural reflections,
 * funny 3D mechanical gag toys, diegetic arrow inserts, and a live backwall Jumbotron.
 */
export class TableView {
  readonly scene = new THREE.Scene();
  readonly table = new THREE.Group();
  readonly camera = new THREE.PerspectiveCamera(28, 9 / 16, 0.01, 10);
  readonly ball: THREE.Mesh;
  readonly flippers = {} as Record<Side, THREE.Group>;
  private readonly theme: BoardTheme;
  private readonly launchPost: THREE.Mesh;
  private shadow: THREE.Mesh;
  private disposed = false;

  private flashes = new Map<string, number>();
  private lamps = new Map<string, THREE.MeshStandardMaterial>();
  private bumperAssemblies = new Map<string, THREE.Group>();
  private slingBands = new Map<string, THREE.Group>();
  private debugLines?: THREE.LineSegments;
  private materials = new Map<string, THREE.MeshStandardMaterial>();
  private plunger = new THREE.Group();
  private bumperLights = new Map<string, THREE.PointLight>();
  private teleporters = new Map<string, THREE.Group>();
  private featureAssemblies = new Map<string, THREE.Group>();
  private featureLights = new Map<string, THREE.PointLight>();
  private featureKinds = new Map<string, string>();

  // Board-specific funny 3D animated showcase toys
  private heroToyGroup?: THREE.Group;
  private heroToyKick = 0;
  private printerToy?: THREE.Group;
  private printerRattle = 0;

  // Live 3D Jumbotron backwall marquee
  private marqueeCanvas?: HTMLCanvasElement;
  private marqueeTexture?: THREE.CanvasTexture;
  private marqueeFlashUntil = 0;
  private marqueeIdleIdx = 0;
  private marqueeIdleTimer = 0;

  // Diegetic pulsing objective arrow inserts
  private objectiveArrows = new Map<string, THREE.MeshStandardMaterial>();
  private activeObjectiveId?: string;

  // Visual juice & effects
  private runwayLamps: THREE.MeshStandardMaterial[] = [];
  private trailMeshes: THREE.Mesh[] = [];
  private trailPositions: THREE.Vector3[] = [];
  private sparks: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number; maxLife: number }> = [];
  private gagParticles: GagParticle[] = [];
  private envRenderTarget?: THREE.WebGLRenderTarget;

  // Hoisted scratch vectors (zero per-frame allocations)
  private readonly playCameraPosition = new THREE.Vector3(0, 2.15, 1.06);
  private readonly playCameraTarget = new THREE.Vector3(0, 0.025, 0.015);
  private readonly heroCameraPosition = new THREE.Vector3(-0.55, 1.2, 1.08);
  private readonly heroCameraTarget = new THREE.Vector3(0, 0.12, -0.2);
  private readonly unitScale = new THREE.Vector3(1, 1, 1);
  private readonly zeroVec = new THREE.Vector3(0, 0, 0);
  private readonly tmpVec = new THREE.Vector3();

  private cameraActionRemaining = 0;
  private cameraShake = 0;
  private nudgeOffset = new THREE.Vector3();
  private chasePhase = 0;
  private comboLevel = 1;
  private litTargets: ReadonlySet<string> = new Set();

  constructor(readonly layout: BoardLayout = APPROPRIATIONS_LAYOUT) {
    this.theme = getBoardTheme(layout.id);
    this.scene.background = new THREE.Color(this.theme.sceneBg);
    this.table.rotation.x = TABLE.tilt;
    this.scene.add(this.table);

    this.camera.position.copy(this.playCameraPosition);
    this.camera.lookAt(this.playCameraTarget);

    this.scene.add(new THREE.HemisphereLight(this.theme.skyLight, this.theme.groundLight, 2.1));
    const keyLight = new THREE.DirectionalLight(this.theme.keyLight, 3.3);
    keyLight.position.set(-1, 2.1, 1.1);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(512, 512);
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(this.theme.rimLight, 1.35);
    rimLight.position.set(1.2, 1.3, -1.4);
    this.scene.add(rimLight);

    // Batch static physical parts by color to minimize draw calls
    const batches = new Map<string, THREE.BufferGeometry[]>();
    for (const part of layout.parts) {
      if (part.role === 'sensor') continue;
      const source = geometry(part);
      const g = source.index ? source.toNonIndexed() : source;
      if (g !== source) source.dispose();
      if (part.rotation) {
        g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...part.rotation)));
      }
      g.translate(...part.position);
      const key = part.color;
      if (!batches.has(key)) batches.set(key, []);
      batches.get(key)!.push(g);
    }
    for (const [color, shapes] of batches) {
      const combined = mergeGeometries(shapes);
      const mesh = new THREE.Mesh(combined, this.material(color));
      mesh.receiveShadow = true;
      this.table.add(mesh);
      for (const g of shapes) g.dispose();
    }

    this.skinRamp();
    this.decorate();
    this.buildBoardHeroToys();
    this.buildJumbotronMarquee();
    this.buildDiegeticArrows();

    // Plunger assembly
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.004, 0.09, 12),
      this.material('#b9cbd4'),
    );
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = -0.042;
    this.plunger.add(shaft);
    const knob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.016, 24),
      this.material(this.theme.slingColor),
    );
    knob.rotation.x = Math.PI / 2;
    this.plunger.add(knob);
    const crown = new THREE.Mesh(
      new THREE.SphereGeometry(0.012, 16, 10),
      this.material('#edb75d'),
    );
    crown.scale.z = 0.35;
    crown.position.z = 0.01;
    this.plunger.add(crown);
    this.plunger.position.set(0.273, 0.024, 0.565);
    this.table.add(this.plunger);

    // High-polish chrome pinball
    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(TABLE.radius, 24, 16),
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        metalness: 0.82,
        roughness: 0.12,
        emissive: this.theme.rimLight,
        emissiveIntensity: 0.16,
      }),
    );
    this.ball.castShadow = true;
    this.ball.name = 'Procurement ball';
    this.table.add(this.ball);

    // Launch kickback post
    this.launchPost = new THREE.Mesh(
      new THREE.CylinderGeometry(LAUNCH_POST.radius, LAUNCH_POST.radius, LAUNCH_POST.height, 24),
      this.material('#ffbd42'),
    );
    this.launchPost.position.set(...LAUNCH_POST.position);
    this.launchPost.visible = false;
    this.table.add(this.launchPost);

    // Comet trail
    const trailGeo = new THREE.SphereGeometry(TABLE.radius * 0.72, 10, 8);
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(
        trailGeo,
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? this.theme.rimLight : '#f6d569',
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      m.visible = false;
      this.table.add(m);
      this.trailMeshes.push(m);
      this.trailPositions.push(new THREE.Vector3());
    }

    // Impact sparks pool
    const sparkGeo = new THREE.OctahedronGeometry(0.0055, 0);
    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(
        sparkGeo,
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? '#ffe58a' : this.theme.rimLight,
          transparent: true,
          opacity: 0,
        }),
      );
      mesh.visible = false;
      this.table.add(mesh);
      this.sparks.push({ mesh, vel: new THREE.Vector3(), life: 0, maxLife: 0.35 });
    }

    // Funny 3D flying gag particles pool (dollar bills / shredded strips / omnibus pages)
    const gagGeo =
      this.theme.particleStyle === 'bills'
        ? new THREE.BoxGeometry(0.028, 0.0015, 0.013)
        : this.theme.particleStyle === 'shreds'
          ? new THREE.BoxGeometry(0.006, 0.0015, 0.028)
          : new THREE.BoxGeometry(0.022, 0.0015, 0.026);
    for (let i = 0; i < 28; i++) {
      const color = this.theme.particleColors[i % this.theme.particleColors.length];
      const mesh = new THREE.Mesh(
        gagGeo,
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, side: THREE.DoubleSide }),
      );
      mesh.visible = false;
      this.table.add(mesh);
      this.gagParticles.push({
        mesh,
        vel: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        life: 0,
        maxLife: 0.9,
      });
    }

    // Ball shadow
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.019, 24),
      new THREE.MeshBasicMaterial({
        color: '#000000',
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.table.add(this.shadow);

    // Themed flippers
    for (const side of ['left', 'right'] as Side[]) {
      const f = FLIPPERS[side];
      const group = new THREE.Group();
      group.position.set(...f.pivot);
      const bat = new THREE.Mesh(hull(flipperVertices(f.sign)), this.material('#f4e5c7'));
      group.add(bat);
      const top = new THREE.Mesh(
        hull(flipperVertices(f.sign)),
        this.material(side === 'left' ? this.theme.flipperLeft : this.theme.flipperRight),
      );
      top.scale.set(0.91, 0.15, 0.75);
      top.position.y = 0.017;
      group.add(top);
      const pivot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.009, 0.009, 0.006, 20),
        this.material('#dab77c'),
      );
      pivot.position.y = 0.022;
      group.add(pivot);
      this.flippers[side] = group;
      this.table.add(group);
    }
  }

  /** Build a zero-asset procedural studio environment map so chrome & brass gleam. */
  initEnvironment(renderer: THREE.WebGLRenderer) {
    if (this.disposed) return;
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color(this.theme.sceneBg);
      const panels: Array<[number, number, number, string, number, number]> = [
        [0, 5, 0, this.theme.keyLight, 7, 7],
        [-5, 3, 2, this.theme.rimLight, 4, 6],
        [5, 3, -2, '#ffffff', 4, 6],
        [0, 2, 6, '#ffe7ba', 6, 3],
      ];
      for (const [x, y, z, color, w, h] of panels) {
        const panel = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
        );
        panel.position.set(x, y, z);
        panel.lookAt(0, 0, 0);
        envScene.add(panel);
      }
      this.envRenderTarget?.dispose();
      this.envRenderTarget = pmrem.fromScene(envScene, 0.04);
      this.scene.environment = this.envRenderTarget.texture;
      pmrem.dispose();
    } catch {
      // Headless or software contexts may skip PMREM gracefully.
    }
  }

  private material(color: string) {
    if (!this.materials.has(color)) {
      const metallic = ['#d1ab61', '#b9904c', '#b9cbd4', '#d8e0d3', '#e5d8a4', '#d4ae50', '#edb75d', '#f0cf6b'].includes(color);
      this.materials.set(
        color,
        new THREE.MeshStandardMaterial({
          color,
          metalness: metallic ? 0.8 : 0.22,
          roughness: metallic ? 0.22 : 0.42,
        }),
      );
    }
    return this.materials.get(color)!;
  }

  private skinRamp() {
    const rampGroup = new THREE.Group();
    rampGroup.name = 'Supplemental funding ramp skin';
    for (let i = 4; i < RAMP_SAMPLES.length - 2; i += 8) {
      const point = RAMP_SAMPLES[i];
      const next = RAMP_SAMPLES[i + 1];
      const tangent = next.clone().sub(point);
      const length = tangent.length();
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(length * 0.72, 0.004, 0.052),
        this.material(i % 16 === 4 ? this.theme.rampAccent : this.theme.rampPrimary),
      );
      panel.position.copy(point);
      panel.position.y += 0.006;
      panel.rotation.y = -Math.atan2(tangent.z, tangent.x);
      rampGroup.add(panel);
      if (i % 16 === 4) {
        const arrow = new THREE.Mesh(
          new THREE.ConeGeometry(0.011, 0.025, 3),
          this.material('#f5e6a8'),
        );
        arrow.rotation.z = Math.PI / 2;
        arrow.rotation.y = -Math.atan2(tangent.z, tangent.x);
        arrow.position.copy(point);
        arrow.position.y += 0.011;
        rampGroup.add(arrow);
      }
    }
    this.table.add(rampGroup);
  }

  private text(
    text: string,
    x: number,
    y: number,
    z: number,
    width: number,
    color = '#e9d5a4',
    height = 0.026,
  ) {
    const texture = paintTexture(512, 96, (c) => {
      c.clearRect(0, 0, 512, 96);
      c.fillStyle = color;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = 'bold 44px system-ui, Georgia, serif';
      c.fillText(text, 256, 48, 500);
    });
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    this.table.add(mesh);
    return mesh;
  }

  private decorate() {
    const [g0, g1, g2] = this.theme.playfieldGradient;
    const texture = paintTexture(1024, 2048, (c) => {
      const gradient = c.createLinearGradient(0, 0, 1024, 2048);
      gradient.addColorStop(0, g0);
      gradient.addColorStop(0.55, g1);
      gradient.addColorStop(1, g2);
      c.fillStyle = gradient;
      c.fillRect(0, 0, 1024, 2048);

      // Lightweight enamel grain (18k iterations instead of 85k for instant switching)
      let seed = 741;
      for (let i = 0; i < 18000; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const x = seed % 1024;
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const y = seed % 2048;
        c.fillStyle = i % 2 ? '#ffffff14' : '#00000022';
        c.fillRect(x, y, 2, 2);
      }

      // Ornamental cabinet double border
      c.strokeStyle = this.theme.rampAccent;
      c.lineWidth = 5;
      c.strokeRect(35, 38, 954, 1972);
      c.lineWidth = 1.5;
      c.strokeRect(48, 50, 928, 1948);

      // Board-specific painted center artwork
      c.save();
      c.translate(512, 960);
      if (this.layout.id === 'audit_chamber') {
        // Forensics UV grid + [REDACTED] bars + "MISSING $2.3T" stamp
        c.strokeStyle = '#75f0ff35';
        c.lineWidth = 3;
        for (let r = 120; r <= 320; r += 65) {
          c.beginPath();
          c.arc(0, 0, r, 0, Math.PI * 2);
          c.stroke();
        }
        c.fillStyle = '#090717cc';
        c.fillRect(-260, -85, 520, 46);
        c.fillRect(-210, -20, 420, 42);
        c.fillStyle = '#d08cff';
        c.font = 'bold 34px monospace';
        c.textAlign = 'center';
        c.fillText('[REDACTED LEDGER]', 0, -52);
        c.fillStyle = '#ff6b8b';
        c.font = 'bold 30px monospace';
        c.fillText('MISSING: $2.3 TRILLION', 0, 12);
      } else if (this.layout.id === 'supplemental_stadium') {
        // Arena yard lines + "2:14 AM OMNIBUS" midfield crest
        c.strokeStyle = '#ffd66644';
        c.lineWidth = 4;
        for (let y = -300; y <= 300; y += 100) {
          c.beginPath();
          c.moveTo(-360, y);
          c.lineTo(360, y);
          c.stroke();
        }
        c.beginPath();
        c.arc(0, 0, 210, 0, Math.PI * 2);
        c.fillStyle = '#ff529628';
        c.fill();
        c.stroke();
        c.fillStyle = '#ffd666';
        c.font = 'bold 36px system-ui, sans-serif';
        c.textAlign = 'center';
        c.fillText('2:14 AM OMNIBUS', 0, -10);
        c.fillStyle = '#9ef5ff';
        c.font = 'bold 26px system-ui, sans-serif';
        c.fillText('400-PAGE RIDER ARENA', 0, 34);
      } else {
        // Military-industrial procurement star crest
        c.strokeStyle = '#bcab4d48';
        c.lineWidth = 7;
        for (const r of [265, 294]) {
          c.beginPath();
          c.arc(0, 0, r, 0, Math.PI * 2);
          c.stroke();
        }
        c.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const r = i % 2 ? 108 : 237;
          const x = Math.cos(a) * r;
          const y = Math.sin(a) * r;
          if (i) c.lineTo(x, y);
          else c.moveTo(x, y);
        }
        c.closePath();
        c.fillStyle = '#acac4d3a';
        c.fill();
      }
      c.restore();

      c.textAlign = 'center';
      c.fillStyle = '#f2da7d';
      c.font = 'bold 28px system-ui, sans-serif';
      c.fillText('DEPARTMENT OF WARRR', 512, 1510);
      c.font = 'bold 24px system-ui, sans-serif';
      c.fillStyle = this.theme.rimLight;
      c.fillText(this.theme.cabinetTitle, 512, 1345);
      c.fillStyle = '#d9cfb0';
      c.font = '20px system-ui, sans-serif';
      c.fillText(this.theme.apronSlogan, 512, 1910);
    });

    const fieldMaterial = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.56,
      metalness: 0.14,
    });

    // Load board-specific painted playfield skin with disposal guard (no GPU leak)
    const skinUrl = `${import.meta.env.BASE_URL}${this.theme.playfieldAsset}`;
    new THREE.TextureLoader().load(
      skinUrl,
      (paintedSkin) => {
        if (this.disposed) {
          paintedSkin.dispose();
          return;
        }
        paintedSkin.colorSpace = THREE.SRGBColorSpace;
        paintedSkin.anisotropy = 4;
        fieldMaterial.map?.dispose();
        fieldMaterial.map = paintedSkin;
        fieldMaterial.needsUpdate = true;
      },
      undefined,
      () => {
        // Keep the crisp procedural canvas playfield on load failure
      },
    );

    const field = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.2), fieldMaterial);
    field.rotation.x = -Math.PI / 2;
    field.position.y = 0.0007;
    field.receiveShadow = true;
    this.table.add(field);

    // Side cabinet rails & apron
    for (const x of [-0.328, 0.328]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.027, 0.09, 1.27), this.material(this.theme.railWood));
      rail.position.set(x, -0.02, 0);
      this.table.add(rail);
    }
    const apron = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.023, 0.105), this.material(this.theme.apronColor));
    apron.position.set(0, 0.009, 0.555);
    this.table.add(apron);
    this.text(this.theme.apronSlogan, 0, 0.022, 0.558, 0.44, '#e5d49e', 0.017);

    const detailBox = (size: [number, number, number], position: [number, number, number], color: string) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(...size), this.material(color));
      m.position.set(...position);
      this.table.add(m);
      return m;
    };

    // Slingshot rubber assemblies
    for (const sign of [-1, 1]) {
      const sling = new THREE.Group();
      const points = [
        new THREE.Vector3(sign * 0.205, 0.047, 0.188),
        new THREE.Vector3(sign * 0.211, 0.047, 0.246),
        new THREE.Vector3(sign * 0.142, 0.047, 0.274),
      ];
      for (let edge = 0; edge < points.length; edge++) {
        const curve = new THREE.LineCurve3(points[edge], points[(edge + 1) % points.length]);
        sling.add(
          new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.008, 8, false), this.material(this.theme.slingColor)),
        );
        const highlight = new THREE.Mesh(
          new THREE.TubeGeometry(curve, 8, 0.0035, 8, false),
          this.material(this.theme.slingHighlight),
        );
        highlight.position.y = 0.002;
        sling.add(highlight);
      }
      for (const point of points) {
        const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, 0.032, 12), this.material('#d7d4c5'));
        peg.position.copy(point);
        peg.position.y = 0.02;
        sling.add(peg);
      }
      this.table.add(sling);
      this.slingBands.set(`sling-${sign}`, sling);
    }

    // Raised themed bumpers with humorous board-specific titles & taglines
    for (const b of this.layout.bumpers) {
      const gag = this.theme.bumperCopy[b.id] ?? {
        label: b.label,
        sub: b.sub,
        tagline: 'APPROVED',
        color: b.color,
      };
      const assembly = new THREE.Group();
      assembly.position.set(b.x, 0, b.z);
      this.table.add(assembly);
      this.bumperAssemblies.set(b.id, assembly);

      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.053, 0.047, 0.012, 32), this.material('#1c2a32'));
      base.position.y = 0.006;
      assembly.add(base);
      const chromeRing = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.0035, 8, 32), this.material('#d8e0d3'));
      chromeRing.rotation.x = Math.PI / 2;
      chromeRing.position.y = 0.014;
      assembly.add(chromeRing);
      const rubber = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.007, 10, 32), this.material('#182127'));
      rubber.rotation.x = Math.PI / 2;
      rubber.position.y = 0.021;
      assembly.add(rubber);

      const lamp = new THREE.MeshStandardMaterial({
        color: gag.color,
        emissive: gag.color,
        emissiveIntensity: 0.78,
        roughness: 0.2,
        metalness: 0.16,
      });
      this.lamps.set(b.id, lamp);
      const pointLight = new THREE.PointLight(gag.color, 0.35, 0.24, 2);
      pointLight.position.set(b.x, 0.1, b.z);
      this.table.add(pointLight);
      this.bumperLights.set(b.id, pointLight);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.015, 32), lamp);
      cap.position.y = 0.032;
      assembly.add(cap);

      // Special 3D funny bumper topper on the primary bumper per board!
      if (b.id === 'cost-overrun') {
        this.attachFunnyBumperTopper(assembly);
      }

      const labelTexture = paintTexture(256, 150, (c) => {
        c.fillStyle = gag.color;
        c.fillRect(0, 0, 256, 150);
        c.strokeStyle = '#fff5d1';
        c.lineWidth = 7;
        c.strokeRect(9, 9, 238, 132);
        c.fillStyle = '#122229';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = 'bold 36px system-ui, sans-serif';
        c.fillText(gag.label, 128, 52, 215);
        c.font = 'bold 25px system-ui, sans-serif';
        c.fillText(gag.sub, 128, 88, 215);
        c.font = 'bold 16px system-ui, sans-serif';
        c.fillText(gag.tagline, 128, 122, 224);
      });
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture, depthTest: false }));
      label.scale.set(0.072, 0.042, 1);
      label.position.y = 0.056;
      label.renderOrder = 3;
      assembly.add(label);

      const halo = new THREE.Mesh(
        new THREE.RingGeometry(0.034, 0.04, 32),
        new THREE.MeshBasicMaterial({ color: gag.color, transparent: true, opacity: 0.52, depthWrite: false }),
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.043;
      assembly.add(halo);
    }

    // Feature targets (Scoop, Budget Printer / Shredder / Omnibus Stack, War Chests, Drop Bank, Spinner)
    for (const feature of this.layout.featureTargets) {
      const group = new THREE.Group();
      group.position.set(feature.x, 0, feature.z);
      const light = new THREE.PointLight(feature.color, 0.28, 0.2, 2);
      light.position.set(0, 0.07, 0);
      group.add(light);

      if (feature.kind === 'scoop') {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.005, 10, 28), this.material('#f0cf6b'));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.012;
        group.add(ring);
        const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.008, 24), this.material('#0a1114'));
        hole.position.y = 0.005;
        group.add(hole);
      } else if (feature.kind === 'printer') {
        this.buildPrinterFeatureToy(group);
        this.printerToy = group;
      } else if (feature.kind === 'spinner') {
        const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 8), this.material('#d8e0d3'));
        axle.rotation.z = Math.PI / 2;
        axle.position.y = 0.035;
        group.add(axle);
        const stampLabel =
          this.layout.id === 'audit_chamber'
            ? 'REDACTED'
            : this.layout.id === 'supplemental_stadium'
              ? 'PASS!'
              : 'APPROVED';
        const bladeTex = paintTexture(256, 128, (c) => {
          c.fillStyle = '#fff3d6';
          c.fillRect(0, 0, 256, 128);
          c.strokeStyle = '#c4322a';
          c.lineWidth = 10;
          c.strokeRect(10, 10, 236, 108);
          c.fillStyle = '#c4322a';
          c.font = 'bold 40px system-ui, sans-serif';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.fillText(stampLabel, 128, 66, 210);
        });
        const blade = new THREE.Mesh(
          new THREE.BoxGeometry(0.044, 0.026, 0.003),
          new THREE.MeshStandardMaterial({ map: bladeTex, roughness: 0.35 }),
        );
        blade.position.y = 0.035;
        group.add(blade);
      } else if (feature.kind === 'chest') {
        const chest = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.024, 0.028), this.material('#8a5a26'));
        chest.position.y = 0.014;
        group.add(chest);
        const lid = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.008, 0.03), this.material('#f0cf6b'));
        lid.position.y = 0.028;
        group.add(lid);
      } else {
        // Drop-bank badge
        const plate = new THREE.Mesh(
          new THREE.BoxGeometry(0.034, 0.024, 0.009),
          new THREE.MeshStandardMaterial({
            color: feature.color,
            emissive: feature.color,
            emissiveIntensity: 0.4,
            roughness: 0.3,
          }),
        );
        plate.position.y = 0.014;
        group.add(plate);
      }

      const tagTex = paintTexture(256, 72, (c) => {
        c.fillStyle = 'rgba(10, 22, 24, 0.88)';
        c.fillRect(2, 2, 252, 68);
        c.strokeStyle = feature.color;
        c.lineWidth = 4;
        c.strokeRect(2, 2, 252, 68);
        c.fillStyle = '#fff4d4';
        c.font = 'bold 34px system-ui, sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(feature.label, 128, 38, 232);
      });
      const insert = new THREE.Sprite(new THREE.SpriteMaterial({ map: tagTex, depthTest: false }));
      insert.scale.set(0.056, 0.017, 1);
      insert.position.y = feature.kind === 'scoop' ? 0.042 : feature.kind === 'printer' ? 0.088 : 0.054;
      insert.renderOrder = 3;
      group.add(insert);

      this.table.add(group);
      this.featureAssemblies.set(feature.id, group);
      this.featureLights.set(feature.id, light);
      this.featureKinds.set(feature.id, feature.kind);
    }

    // Glowing swirling teleporter vortexes
    for (const portal of this.layout.teleporters) {
      const group = new THREE.Group();
      group.position.set(portal.x, 0.008, portal.z);
      const outer = new THREE.Mesh(
        new THREE.TorusGeometry(0.024, 0.004, 8, 28),
        new THREE.MeshStandardMaterial({
          color: portal.color,
          emissive: portal.color,
          emissiveIntensity: 1.15,
        }),
      );
      outer.rotation.x = Math.PI / 2;
      group.add(outer);
      const inner = new THREE.Mesh(
        new THREE.RingGeometry(0.007, 0.019, 6),
        new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
      );
      inner.rotation.x = -Math.PI / 2;
      inner.position.y = 0.002;
      group.add(inner);
      this.table.add(group);
      this.teleporters.set(portal.id, group);
    }

    // Bonus targets (Audit, Classified, Black Budget vault, Ramp Review)
    for (const target of this.layout.bonusTargets) {
      const lamp = new THREE.MeshStandardMaterial({
        color: target.color,
        emissive: target.color,
        emissiveIntensity: 0.35,
      });
      this.lamps.set(target.id, lamp);
      if (target.id === 'black-budget') {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.004, 8, 32), lamp);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(target.x, 0.035, target.z);
        this.table.add(rim);
        const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.004, 24), this.material('#111822'));
        lid.position.set(target.x, 0.04, target.z);
        this.table.add(lid);
        for (let i = 0; i < 3; i++) {
          const handle = detailBox([0.028, 0.003, 0.003], [target.x, 0.044, target.z], '#d8e0d3');
          handle.rotation.y = (i * Math.PI) / 3;
        }
      } else {
        const targetY = target.id === 'ramp-review' ? 0.155 : 0.056;
        const face = detailBox([0.049, 0.006, 0.028], [target.x, targetY, target.z], '#18372f');
        face.material = lamp;
        this.text(
          target.id === 'audit' ? 'AUDIT!' : 'TOP SECRET',
          target.x,
          targetY + 0.004,
          target.z,
          0.048,
          '#162832',
          0.015,
        );
      }
      this.text(target.label, target.x, target.id === 'ramp-review' ? 0.012 : 0.002, target.z + 0.047, 0.11, target.color, 0.016);
    }

    // Side runway chase lamps (speed scales with combo!)
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const lampMaterial = new THREE.MeshStandardMaterial({
          color: this.theme.rimLight,
          emissive: i % 2 === 0 ? this.theme.rimLight : '#f5d76e',
          emissiveIntensity: 0.55,
          roughness: 0.25,
        });
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.007, 10, 8), lampMaterial);
        lamp.position.set(side * (0.292 - i * 0.012), 0.048, -0.4 + i * 0.105);
        this.table.add(lamp);
        this.runwayLamps.push(lampMaterial);
      }
    }

    // Return-lane funny labels & flipper brass halos
    for (const sign of [-1, 1]) {
      this.text(sign < 0 ? 'LOBBYIST' : 'CONSULTANT', sign * 0.183, 0.04, 0.246, 0.072, '#6c392e', 0.012);
      const seal = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.0018, 4, 32), this.material('#d4ae50'));
      seal.rotation.x = Math.PI / 2;
      seal.position.set(sign * 0.13, 0.001, 0.405);
      this.table.add(seal);
    }
    this.text('LAUNCH', 0.273, 0.015, 0.35, 0.043, '#e4c47c', 0.011);
  }

  /** Funny 3D mechanical topper attached to the primary upper bumper on each board. */
  private attachFunnyBumperTopper(assembly: THREE.Group) {
    if (this.layout.id === 'appropriations') {
      // $10,000 Golden Tactical Hammer on a crimson velvet pillow
      const pillow = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.008, 16), this.material('#8a1c24'));
      pillow.position.y = 0.041;
      assembly.add(pillow);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.0035, 0.042, 8), this.material('#d4ae50'));
      handle.rotation.z = 0.55;
      handle.position.set(-0.004, 0.056, 0);
      assembly.add(handle);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.01, 0.022), this.material('#f2cf57'));
      head.rotation.z = 0.55;
      head.position.set(0.01, 0.072, 0);
      assembly.add(head);
    } else if (this.layout.id === 'audit_chamber') {
      // Plush Congressional Sofa Cushion popping golden coins!
      const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.014, 0.034), this.material('#7a2658'));
      cushion.position.y = 0.046;
      assembly.add(cushion);
      for (let i = -1; i <= 1; i++) {
        const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.003, 12), this.material('#ffd666'));
        coin.rotation.x = Math.PI / 2;
        coin.position.set(i * 0.011, 0.058 + Math.abs(i) * 0.003, 0);
        assembly.add(coin);
      }
    } else {
      // Golden Omnibus gavel topper
      const block = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.021, 0.009, 14), this.material('#ffd666'));
      block.position.y = 0.044;
      assembly.add(block);
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.013, 0), this.material('#ff7ec4'));
      star.position.y = 0.062;
      assembly.add(star);
    }
  }

  /** Center feature assembly: Dot-Matrix Budget Printer / Paper Shredder / 400-Page Omnibus Binder Stack. */
  private buildPrinterFeatureToy(group: THREE.Group) {
    if (this.layout.id === 'audit_chamber') {
      // Industrial Paper Shredder with glowing intake slot + peeking white receipts
      const bin = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.042, 0.038), this.material('#2b2c44'));
      bin.position.y = 0.022;
      group.add(bin);
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.005, 0.008), this.material('#75f0ff'));
      slot.position.y = 0.044;
      group.add(slot);
      const paper = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.024, 0.002), this.material('#f2f5ff'));
      paper.position.set(0, 0.054, 0);
      paper.rotation.x = 0.18;
      group.add(paper);
    } else if (this.layout.id === 'supplemental_stadium') {
      // Towering wobbling 400-Page Omnibus Binder Stack
      const binderColors = ['#f5ebd6', '#ffd666', '#ff8ec7', '#c7f2ff'];
      for (let i = 0; i < 4; i++) {
        const binder = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.011, 0.038), this.material(binderColors[i]));
        binder.position.set((i % 2 ? 1 : -1) * 0.003, 0.008 + i * 0.012, 0);
        binder.rotation.y = (i - 1.5) * 0.14;
        group.add(binder);
      }
    } else {
      // Classic Dot-Matrix Budget Printer spitting a green continuous-feed bill sheet
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.034, 0.04), this.material('#d8cfb5'));
      chassis.position.y = 0.018;
      group.add(chassis);
      const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.048, 12), this.material('#222a2e'));
      roller.rotation.z = Math.PI / 2;
      roller.position.y = 0.036;
      group.add(roller);
      const bill = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.028, 0.002), this.material('#74e38c'));
      bill.position.set(0, 0.052, -0.004);
      bill.rotation.x = -0.25;
      group.add(bill);
    }
  }

  /** Upper-deck decorative 3D showpiece toy (elevated well clear of physics colliders). */
  private buildBoardHeroToys() {
    const toy = new THREE.Group();
    if (this.layout.id === 'supplemental_stadium') {
      // Rocking Chrome-and-Gold "R&D Yacht" Trophy + Overhead Stadium Floodlight Trusses
      toy.position.set(-0.21, 0.135, -0.47);
      const hull = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.032), this.material('#f2f6fa'));
      toy.add(hull);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.005, 0.034), this.material('#f0cf6b'));
      stripe.position.y = 0.005;
      toy.add(stripe);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.018, 0.024), this.material('#78f0ff'));
      cabin.position.set(-0.008, 0.018, 0);
      toy.add(cabin);
      // Stadium floodlight bars across upper sides
      for (const sx of [-0.28, 0.28]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.007, 0.16, 8), this.material('#b9cbd4'));
        pole.position.set(sx, 0.08, -0.49);
        this.table.add(pole);
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(0.055, 0.016, 0.014),
          new THREE.MeshBasicMaterial({ color: sx < 0 ? '#ffd666' : '#ff94ca' }),
        );
        bar.position.set(sx * 0.92, 0.16, -0.49);
        this.table.add(bar);
      }
    } else if (this.layout.id === 'audit_chamber') {
      // Spinning Auditor Magnifying Glass hovering over the upper-right archive
      toy.position.set(0.20, 0.135, -0.47);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 10, 24), this.material('#d4ae50'));
      toy.add(rim);
      const lens = new THREE.Mesh(
        new THREE.CircleGeometry(0.027, 20),
        new THREE.MeshBasicMaterial({ color: '#7df4ff', transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
      );
      toy.add(lens);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.042, 8), this.material('#3a2c4f'));
      handle.position.set(0, -0.048, 0);
      toy.add(handle);
    } else {
      // Spinning Golden Pentagon Star Crest above upper-right war-room cabinet
      toy.position.set(0.20, 0.135, -0.47);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.005, 10, 24), this.material('#f0cf6b'));
      toy.add(ring);
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.019, 0), this.material('#6ddbd0'));
      toy.add(core);
    }
    this.table.add(toy);
    this.heroToyGroup = toy;
  }

  /** Raised 3D Backwall Jumbotron Marquee displaying live funny satirical reactions. */
  private buildJumbotronMarquee() {
    const bezel = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.018, 0.115),
      this.material('#b9cbd4'),
    );
    bezel.position.set(-0.01, 0.102, -0.562);
    this.table.add(bezel);

    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 224;
    this.marqueeCanvas = canvas;
    this.marqueeTexture = new THREE.CanvasTexture(canvas);
    this.marqueeTexture.colorSpace = THREE.SRGBColorSpace;
    this.marqueeTexture.anisotropy = 4;

    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.52, 0.102),
      new THREE.MeshBasicMaterial({ map: this.marqueeTexture }),
    );
    screen.rotation.x = -Math.PI / 2;
    screen.position.set(-0.01, 0.113, -0.562);
    this.table.add(screen);

    this.drawMarquee(this.theme.cabinetTitle, this.theme.idleMarquee[0]);
  }

  private drawMarquee(headline: string, subline: string, highlight = false) {
    if (!this.marqueeCanvas || !this.marqueeTexture) return;
    const c = this.marqueeCanvas.getContext('2d')!;
    c.fillStyle = highlight ? '#2b1218' : this.theme.apronColor;
    c.fillRect(0, 0, 1024, 224);
    c.strokeStyle = highlight ? '#ffe680' : this.theme.rampAccent;
    c.lineWidth = 8;
    c.strokeRect(10, 10, 1004, 204);

    // Subtle LED scanline dots
    c.fillStyle = 'rgba(255,255,255,0.05)';
    for (let y = 20; y < 210; y += 12) c.fillRect(16, y, 992, 2);

    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = highlight ? '#ffe985' : '#f4d454';
    c.font = 'bold 56px system-ui, Georgia, serif';
    c.fillText(headline, 512, 74, 960);

    c.fillStyle = highlight ? '#ffffff' : this.theme.rimLight;
    c.font = 'bold 31px system-ui, sans-serif';
    c.fillText(subline, 512, 156, 950);
    this.marqueeTexture.needsUpdate = true;
  }

  /** Flash a live satirical headline on the 3D backwall Jumbotron. */
  flashMarquee(headline: string, subline: string) {
    this.drawMarquee(headline, subline, true);
    this.marqueeFlashUntil = this.chasePhase + 8.5;
    this.heroToyKick = 1.0;
  }

  /** Diegetic lit chevron inserts on the deck pointing toward key objectives. */
  private buildDiegeticArrows() {
    const arrows: Array<{ id: string; x: number; z: number; rot: number; color: string }> = [
      { id: 'ramp', x: -0.175, z: 0.145, rot: 0.2, color: this.theme.rimLight },
      { id: 'contract-award', x: 0, z: -0.41, rot: 0, color: '#ffd666' },
      { id: 'drop-bid', x: -0.075, z: 0.22, rot: 0.12, color: '#a8ff93' },
      { id: 'drop-review', x: 0, z: 0.22, rot: 0, color: '#a8ff93' },
      { id: 'drop-approve', x: 0.075, z: 0.22, rot: -0.12, color: '#a8ff93' },
    ];
    for (const a of arrows) {
      const mat = new THREE.MeshStandardMaterial({
        color: a.color,
        emissive: a.color,
        emissiveIntensity: 0.3,
        roughness: 0.3,
      });
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.036, 3), mat);
      cone.rotation.x = -Math.PI / 2;
      cone.rotation.z = a.rot;
      cone.scale.y = 0.22;
      cone.position.set(a.x, 0.004, a.z);
      this.table.add(cone);
      this.objectiveArrows.set(a.id, mat);
    }
  }

  setObjectiveCue(targetId?: string) {
    this.activeObjectiveId = targetId;
  }

  setComboLevel(multiplier: number) {
    this.comboLevel = Math.max(1, multiplier);
  }

  shake(amount: number) {
    this.cameraShake = Math.min(0.028, Math.max(this.cameraShake, amount));
  }

  nudgeVisual(direction: 'left' | 'right' | 'up') {
    this.nudgeOffset.set(
      direction === 'left' ? -0.018 : direction === 'right' ? 0.018 : 0,
      0,
      direction === 'up' ? -0.016 : -0.008,
    );
    this.shake(0.016);
  }

  private spawnSparks(origin: THREE.Vector3, count = 8) {
    let spawned = 0;
    for (const s of this.sparks) {
      if (s.life > 0) continue;
      s.mesh.position.copy(origin);
      s.mesh.position.y = Math.max(0.025, origin.y + 0.012);
      const angle = (spawned / count) * Math.PI * 2 + Math.random() * 0.6;
      const speed = 0.28 + Math.random() * 0.36;
      s.vel.set(Math.cos(angle) * speed, 0.24 + Math.random() * 0.28, Math.sin(angle) * speed);
      s.maxLife = 0.28 + Math.random() * 0.16;
      s.life = s.maxLife;
      s.mesh.visible = true;
      s.mesh.scale.setScalar(1);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0.95;
      spawned++;
      if (spawned >= count) break;
    }
  }

  /** Erupt flying 3D dollar bills, shredded paper strips, or omnibus pages from an origin! */
  private spawnGagParticles(origin: THREE.Vector3, count = 10) {
    let spawned = 0;
    for (const p of this.gagParticles) {
      if (p.life > 0) continue;
      p.mesh.position.copy(origin);
      p.mesh.position.y = Math.max(0.045, origin.y + 0.03);
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.18 + Math.random() * 0.32;
      p.vel.set(Math.cos(angle) * speed, 0.38 + Math.random() * 0.32, Math.sin(angle) * speed);
      p.spin.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      p.maxLife = 0.72 + Math.random() * 0.45;
      p.life = p.maxLife;
      p.mesh.visible = true;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 1;
      spawned++;
      if (spawned >= count) break;
    }
  }

  hit(id: string) {
    this.flashes.set(id, 1);
    const assembly = this.bumperAssemblies.get(id);
    if (assembly) {
      assembly.scale.setScalar(1.2);
      this.spawnSparks(assembly.position, 9);
      this.spawnGagParticles(assembly.position, 5);
      this.shake(0.011);
      this.heroToyKick = 0.8;
    }
    const light = this.bumperLights.get(id);
    if (light) light.intensity = 2.9;

    const sling = id.startsWith('sling-')
      ? this.slingBands.get(id.includes('--1') ? 'sling--1' : 'sling-1')
      : undefined;
    if (sling) {
      sling.scale.set(1.08, 0.72, 1.08);
      this.spawnSparks(this.ball.position, 5);
    }

    const feature = this.featureAssemblies.get(id);
    if (feature) {
      feature.scale.setScalar(1.24);
      this.spawnSparks(feature.position, 8);
      this.shake(0.009);
      if (id === 'budget-printer') {
        this.printerRattle = 1.0;
        this.spawnGagParticles(feature.position, 14);
      }
      if (id === 'contract-award') {
        this.spawnGagParticles(feature.position, 12);
      }
      if (id === 'drop-bid' || id === 'drop-review' || id === 'drop-approve') {
        feature.rotation.x = -0.95;
      }
      if (this.featureKinds.get(id) === 'spinner') {
        feature.rotation.y += 1.8;
      }
    }
    const featureLight = this.featureLights.get(id);
    if (featureLight) featureLight.intensity = 2.5;
  }

  teleport(id: string) {
    const entry = this.teleporters.get(id);
    const exitId = this.layout.teleporters.find((portal) => portal.id === id)?.exitId;
    const exit = exitId ? this.teleporters.get(exitId) : undefined;
    if (entry) {
      entry.scale.setScalar(1.65);
      this.spawnSparks(entry.position, 10);
      this.spawnGagParticles(entry.position, 6);
    }
    if (exit) {
      exit.scale.setScalar(1.35);
      this.spawnSparks(exit.position, 10);
    }
    this.shake(0.014);
  }

  setPlunger(charge: number) {
    this.plunger.position.z = 0.565 + charge * 0.045;
  }

  cameraAction() {
    this.cameraActionRemaining = 1.8;
  }

  private updateCamera(dt: number) {
    if (this.cameraActionRemaining > 0) {
      this.cameraActionRemaining = Math.max(0, this.cameraActionRemaining - dt);
      const progress = 1 - this.cameraActionRemaining / 1.8;
      const ease = Math.sin(progress * Math.PI);
      this.camera.position.lerpVectors(this.playCameraPosition, this.heroCameraPosition, ease);
      this.tmpVec.lerpVectors(this.playCameraTarget, this.heroCameraTarget, ease);
      this.camera.lookAt(this.tmpVec);
    } else {
      this.camera.position.lerp(this.playCameraPosition, Math.min(1, dt * 5));
      if (this.cameraShake > 0.0005) {
        this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
        this.camera.position.y += (Math.random() - 0.5) * this.cameraShake * 0.6;
        this.cameraShake = Math.max(0, this.cameraShake - dt * 0.085);
      }
      this.camera.lookAt(this.playCameraTarget);
    }
    this.nudgeOffset.lerp(this.zeroVec, Math.min(1, dt * 16));
    this.table.position.copy(this.nudgeOffset);
  }

  plungerScreen(width: number, height: number) {
    this.table.updateMatrixWorld(true);
    const p = this.plunger.getWorldPosition(this.tmpVec).project(this.camera);
    return { x: ((p.x + 1) * width) / 2, y: ((1 - p.y) * height) / 2 };
  }

  setTargets(ids: Set<string>) {
    this.litTargets = ids;
    for (const id of this.layout.bonusTargets.map((target) => target.id)) {
      const lamp = this.lamps.get(id);
      if (lamp) lamp.emissiveIntensity = ids.has(id) ? 2 : 0.35;
    }
  }

  sync(physics: PinballPhysics, dt: number) {
    this.launchPost.visible = physics.launchPostRaised;
    this.updateCamera(dt);
    this.ball.position.copy(physics.ballPosition);
    this.ball.quaternion.copy(physics.ballQuaternion);
    this.ball.visible = physics.state !== 'drained';
    this.shadow.visible = this.ball.visible;
    this.shadow.position.set(this.ball.position.x, 0.002, this.ball.position.z);
    this.shadow.scale.setScalar(1 + this.ball.position.y * 3);

    // Ball comet trail
    const speed = physics.velocity.length();
    const showTrail = this.ball.visible && physics.state === 'playing' && speed > 0.45;
    for (let i = this.trailPositions.length - 1; i > 0; i--) {
      this.trailPositions[i].copy(this.trailPositions[i - 1]);
    }
    this.trailPositions[0].copy(this.ball.position);
    for (let i = 0; i < this.trailMeshes.length; i++) {
      const m = this.trailMeshes[i];
      m.visible = showTrail;
      if (!showTrail) continue;
      m.position.copy(this.trailPositions[i]);
      const t = 1 - i / this.trailMeshes.length;
      m.scale.setScalar(0.32 + t * 0.58);
      (m.material as THREE.MeshBasicMaterial).opacity = t * Math.min(0.45, speed * 0.18);
    }

    // Impact sparks
    for (const s of this.sparks) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        continue;
      }
      s.vel.y -= 1.8 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += dt * 10;
      s.mesh.rotation.y += dt * 12;
      const ratio = s.life / s.maxLife;
      s.mesh.scale.setScalar(0.35 + ratio * 0.85);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = ratio;
    }

    // Flying 3D gag particles (dollar bills / paper shreds / omnibus pages)
    for (const p of this.gagParticles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.vel.y -= 1.15 * dt;
      p.vel.multiplyScalar(Math.max(0.85, 1 - dt * 1.1));
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, (p.life / p.maxLife) * 1.5);
    }

    // Runway chase lights & diegetic objective arrows
    this.chasePhase += dt * (2.6 + this.comboLevel * 1.4);
    for (let i = 0; i < this.runwayLamps.length; i++) {
      const wave = 0.5 + 0.5 * Math.sin(this.chasePhase - (i % 5) * 0.85);
      this.runwayLamps[i].emissiveIntensity = 0.35 + wave * (0.95 + this.comboLevel * 0.28);
    }

    const activeCue = physics.skillTarget ?? this.activeObjectiveId;
    for (const [id, mat] of this.objectiveArrows) {
      const lit = id === activeCue;
      mat.emissiveIntensity = lit ? 1.2 + Math.sin(this.chasePhase * 2.2) * 0.9 : 0.18;
    }

    // Rotate idle backwall marquee headlines when no hit flash is active
    if (this.chasePhase > this.marqueeFlashUntil) {
      this.marqueeIdleTimer += dt;
      if (this.marqueeIdleTimer >= 4.2) {
        this.marqueeIdleTimer = 0;
        this.marqueeIdleIdx = (this.marqueeIdleIdx + 1) % this.theme.idleMarquee.length;
        this.drawMarquee(this.theme.cabinetTitle, this.theme.idleMarquee[this.marqueeIdleIdx], false);
      }
    }

    // Hero toy animation (Yacht rocking / Magnifying Glass spinning / Pentagon crest)
    if (this.heroToyGroup) {
      this.heroToyKick = Math.max(0, this.heroToyKick - dt * 2.2);
      if (this.layout.id === 'supplemental_stadium') {
        this.heroToyGroup.rotation.z = Math.sin(this.chasePhase * 1.1) * (0.14 + this.heroToyKick * 0.28);
        this.heroToyGroup.rotation.y = Math.sin(this.chasePhase * 0.6) * 0.22;
      } else {
        this.heroToyGroup.rotation.y += dt * (1.2 + this.heroToyKick * 5.0);
      }
    }

    // Printer / Shredder / Omnibus Binder Stack hit rattle
    if (this.printerToy && this.printerRattle > 0) {
      this.printerRattle = Math.max(0, this.printerRattle - dt * 2.8);
      this.printerToy.rotation.z = Math.sin(this.chasePhase * 14) * 0.16 * this.printerRattle;
    } else if (this.printerToy) {
      this.printerToy.rotation.z = 0;
    }

    for (const side of ['left', 'right'] as Side[]) {
      this.flippers[side].rotation.y = physics.flipperAngles[side];
    }

    for (const [id, intensity] of this.flashes) {
      const n = Math.max(0, intensity - dt * 3);
      this.flashes.set(id, n);
      const m = this.lamps.get(id);
      if (m) m.emissiveIntensity = (this.litTargets.has(id) ? 2 : 0.4) + n * 2;
      const light = this.bumperLights.get(id);
      if (light) light.intensity = THREE.MathUtils.lerp(light.intensity, 0.35, Math.min(1, dt * 8));
      const assembly = this.bumperAssemblies.get(id);
      if (assembly) assembly.scale.lerp(this.unitScale, Math.min(1, dt * 12));
      const sling = id.startsWith('sling-')
        ? this.slingBands.get(id.includes('--1') ? 'sling--1' : 'sling-1')
        : undefined;
      if (sling) sling.scale.lerp(this.unitScale, Math.min(1, dt * 18));
    }

    for (const group of this.teleporters.values()) {
      group.rotation.y += dt * 2.8;
      group.scale.lerp(this.unitScale, Math.min(1, dt * 5));
    }

    for (const [id, group] of this.featureAssemblies) {
      group.scale.lerp(this.unitScale, Math.min(1, dt * 10));
      group.rotation.x = THREE.MathUtils.lerp(group.rotation.x, 0, Math.min(1, dt * 6));
      if (this.featureKinds.get(id) === 'spinner') group.rotation.y += dt * 1.4;
      if (id === 'budget-printer') group.rotation.y += dt * 0.25;
      const light = this.featureLights.get(id);
      if (light) {
        const glow = id === physics.skillTarget ? 1.45 + Math.sin(this.chasePhase) * 0.65 : 0.28;
        light.intensity = THREE.MathUtils.lerp(light.intensity, glow, Math.min(1, dt * 7));
      }
    }
  }

  resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    const aspect = width / height;
    this.camera.aspect = aspect;
    this.camera.position.copy(this.playCameraPosition);
    this.camera.lookAt(this.playCameraTarget);
    this.camera.updateMatrixWorld(true);
    let halfFovTangent = 0;
    for (const x of [-TABLE.width / 2 - 0.018, TABLE.width / 2 + 0.018]) {
      for (const y of [-0.07, 0.12]) {
        for (const z of [-TABLE.length / 2 - 0.035, TABLE.length / 2 + 0.035]) {
          this.tmpVec.set(x, y, z).applyMatrix4(this.camera.matrixWorldInverse);
          halfFovTangent = Math.max(
            halfFovTangent,
            Math.abs(this.tmpVec.x) / (-this.tmpVec.z * aspect),
            Math.abs(this.tmpVec.y) / -this.tmpVec.z,
          );
        }
      }
    }
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfFovTangent * 1.025));
    this.camera.updateProjectionMatrix();
  }

  debug(physics: PinballPhysics, show: boolean) {
    if (this.debugLines) {
      this.scene.remove(this.debugLines);
      this.debugLines.geometry.dispose();
      (this.debugLines.material as THREE.Material).dispose();
      this.debugLines = undefined;
    }
    if (!show) return;
    const data = physics.world.debugRender();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(data.vertices, 3));
    this.debugLines = new THREE.LineSegments(
      g,
      new THREE.LineBasicMaterial({ color: '#ff32ea', depthTest: false }),
    );
    this.debugLines.renderOrder = 100;
    this.scene.add(this.debugLines);
  }

  dispose() {
    this.disposed = true;
    this.envRenderTarget?.dispose();
    this.envRenderTarget = undefined;
    this.marqueeTexture?.dispose();
    this.marqueeTexture = undefined;
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        o.geometry.dispose();
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          materials.add(m);
        }
      } else if (o instanceof THREE.Sprite) {
        materials.add(o.material);
      }
    });
    for (const m of materials) {
      const map = (m as THREE.MeshStandardMaterial).map;
      if (map) textures.add(map);
      m.dispose();
    }
    for (const t of textures) t.dispose();
  }
}
