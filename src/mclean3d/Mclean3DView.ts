import * as THREE from 'three';
import type { EstateRecord } from '../data/mansions';
import type { MansionBonuses } from '../game/MansionSystem';
import {
  parcelTransform,
  resolveGrowthStage,
  resolveOpticsAtmosphere,
  riverCenterX,
  terrainHeight,
} from './McleanProgression';

interface ConfettiPiece {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rot: THREE.Vector3;
  life: number;
}

interface SteamPuff {
  mesh: THREE.Mesh;
  baseY: number;
  phase: number;
}

function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Interactive Three.js 3D McLean Estate Empire diorama.
 * Renders real macro landscape growth (0 -> 20+ estates), 8 distinct 3D mansion architectures,
 * 6 physical bolt-on vanity amenities, animated vehicles/aircraft, and Optics Heat atmosphere.
 */
export class Mclean3DView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 9 / 16, 0.2, 160);

  private readonly worldGroup = new THREE.Group();
  private readonly dynamicGroup = new THREE.Group();
  private readonly estateGroup = new THREE.Group();
  private readonly fxGroup = new THREE.Group();

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly fog: THREE.FogExp2;
  private riverMesh!: THREE.Mesh;
  private riverUniformPhase = 0;

  private readonly pickTargets: THREE.Object3D[] = [];
  private readonly selectionRings = new Map<number, THREE.Mesh>();
  private readonly estateCenters = new Map<number, THREE.Vector3>();
  private selectedEstateIndex: number | null = null;

  // Animated actors refreshed on rebuild
  private excavatorBoom?: THREE.Group;
  private gateBoomArm?: THREE.Mesh;
  private motorcadeCars: Array<{ group: THREE.Group; offset: number; strobeL: THREE.Mesh; strobeR: THREE.Mesh }> = [];
  private motorcadePath?: THREE.CatmullRomCurve3;
  private yachtGroup?: THREE.Group;
  private execHeli?: { group: THREE.Group; mainRotor: THREE.Group; tailRotor: THREE.Mesh };
  private pressChopper?: { group: THREE.Group; mainRotor: THREE.Group };
  private igBlimp?: { group: THREE.Group; beam: THREE.Mesh };
  private execJet?: THREE.Group;
  private spinningParts: Array<{ obj: THREE.Object3D; speed: number }> = [];
  private blinkingBeacons: Array<{ mat: THREE.MeshBasicMaterial; phase: number; speed: number }> = [];
  private steamPuffs: SteamPuff[] = [];
  private confetti: ConfettiPiece[] = [];
  private monumentOrb?: THREE.Mesh;
  private prGalaTent?: THREE.Group;
  private prGalaTimer = 0;

  // Orbit / Pan / Zoom camera rig
  private orbitYaw = 0.62;
  private orbitPitch = 0.56;
  private orbitDistance = 26;
  private readonly target = new THREE.Vector3(0, 0.4, 0.5);
  private readonly desiredTarget = new THREE.Vector3(0, 0.4, 0.5);
  private desiredDistance = 26;
  private desiredYaw = 0.62;
  private desiredPitch = 0.56;
  autoTour = false;
  private elapsed = 0;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpLook = new THREE.Vector3();

  private readonly sharedMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly disposableTextures: THREE.Texture[] = [];

  constructor() {
    this.fog = new THREE.FogExp2('#8eb2be', 0.0085);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color('#4a7fa8');

    this.hemiLight = new THREE.HemisphereLight('#cde8f5', '#2a4a34', 1.3);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#ffe6b5', 3.0);
    this.sunLight.position.set(18, 28, 16);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 75;
    const d = 24;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0007;
    this.scene.add(this.sunLight);

    this.scene.add(this.worldGroup, this.dynamicGroup, this.estateGroup, this.fxGroup);
    this.buildBaseTerrainAndRiver();
    this.updateCameraTransform(1);
  }

  private mat(color: string, roughness = 0.65, metalness = 0.12, emissive?: string): THREE.MeshStandardMaterial {
    const key = `${color}|${roughness}|${metalness}|${emissive ?? ''}`;
    let m = this.sharedMaterials.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color,
        roughness,
        metalness,
        emissive: emissive ? new THREE.Color(emissive) : undefined,
        emissiveIntensity: emissive ? 0.85 : 0,
      });
      this.sharedMaterials.set(key, m);
    }
    return m;
  }

  private buildBaseTerrainAndRiver() {
    // Sculpted Virginia rolling hills
    const size = 76;
    const segs = 72;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = terrainHeight(x, z);
      pos.setY(i, y);

      const riverDist = Math.abs(x - riverCenterX(z));
      const distCenter = Math.hypot(x, z);
      if (riverDist < 4.8) {
        col.set('#5a6b52').lerp(new THREE.Color('#2c5247'), 1 - riverDist / 4.8);
      } else if (distCenter < 13.5) {
        // Manicured Virginia golf-course emerald
        col.set('#336e42').lerp(new THREE.Color('#285a35'), distCenter / 13.5);
      } else {
        // Deeper woodland green on outer hills
        col.set('#224b2e').lerp(new THREE.Color('#193823'), Math.min(1, (distCenter - 13.5) / 22));
      }
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrain = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.02,
      }),
    );
    terrain.receiveShadow = true;
    this.worldGroup.add(terrain);

    // Potomac River water ribbon
    const riverPoints: THREE.Vector3[] = [];
    for (let z = -38; z <= 38; z += 4) {
      riverPoints.push(new THREE.Vector3(riverCenterX(z), -0.68, z));
    }
    const riverCurve = new THREE.CatmullRomCurve3(riverPoints);
    const riverSamples = riverCurve.getPoints(48);
    const riverVerts: number[] = [];
    const riverIdx: number[] = [];
    const halfWidth = 4.6;
    for (let i = 0; i < riverSamples.length; i++) {
      const p = riverSamples[i];
      riverVerts.push(p.x - halfWidth, p.y, p.z, p.x + halfWidth, p.y, p.z);
      if (i < riverSamples.length - 1) {
        const b = i * 2;
        riverIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
    const riverGeo = new THREE.BufferGeometry();
    riverGeo.setAttribute('position', new THREE.Float32BufferAttribute(riverVerts, 3));
    riverGeo.setIndex(riverIdx);
    riverGeo.computeVertexNormals();

    this.riverMesh = new THREE.Mesh(
      riverGeo,
      new THREE.MeshStandardMaterial({
        color: '#1b6d8a',
        roughness: 0.18,
        metalness: 0.35,
        emissive: '#0c394d',
        emissiveIntensity: 0.35,
      }),
    );
    this.riverMesh.receiveShadow = true;
    this.worldGroup.add(this.riverMesh);
  }

  /** Rebuild the living county in-place whenever mansions, styles, amenities, or optics change. */
  rebuild(estates: readonly EstateRecord[], bonuses: MansionBonuses) {
    this.clearGroup(this.dynamicGroup);
    this.clearGroup(this.estateGroup);
    this.pickTargets.length = 0;
    this.selectionRings.clear();
    this.estateCenters.clear();
    this.motorcadeCars = [];
    this.spinningParts = [];
    this.blinkingBeacons = [];
    this.steamPuffs = [];
    this.excavatorBoom = undefined;
    this.gateBoomArm = undefined;
    this.yachtGroup = undefined;
    this.execHeli = undefined;
    this.pressChopper = undefined;
    this.igBlimp = undefined;
    this.execJet = undefined;
    this.monumentOrb = undefined;

    const stage = resolveGrowthStage(estates.length);
    const atmosphere = resolveOpticsAtmosphere(bonuses.opticsHeat);

    // Apply Optics Heat sky & lighting
    this.scene.background = new THREE.Color(atmosphere.skyTop);
    this.fog.color.set(atmosphere.fogColor);
    this.fog.density = atmosphere.fogDensity;
    this.sunLight.color.set(atmosphere.sunColor);
    this.sunLight.intensity = atmosphere.sunIntensity;
    this.hemiLight.color.set(atmosphere.ambientColor);
    this.hemiLight.intensity = atmosphere.ambientIntensity;

    // 1. Virginia woodland (instanced trees dynamically cleared around built parcels & macro zones)
    this.buildDynamicForest(estates, stage.clearedRadius);

    // 2. Macro world landmarks by progression tier
    if (stage.landmarks.surveySite) this.buildSurveySite();
    if (stage.landmarks.gatehouse) this.buildGatehouseAndEntry();
    if (stage.landmarks.culDeSac) this.buildCulDeSacAndMotorcade();
    if (stage.landmarks.yachtDock) this.buildPotomacYachtDock();
    if (stage.landmarks.countryClub) this.buildCountryClub();
    if (stage.landmarks.helipad || bonuses.hasHelipad) this.buildExecutiveHelipadAndChopper();
    if (stage.landmarks.runway) this.buildPrivateRunwayAndJet();
    if (stage.landmarks.goldenMonument) this.buildGoldenMonument();

    // 3. Optics Heat actors (press vans, IG Audit blimp, press chopper)
    if (atmosphere.pressVans > 0) this.buildPressVans(atmosphere.pressVans);
    if (atmosphere.igBlimp) this.buildIGAuditBlimp();
    if (atmosphere.pressChoppers > 0) this.buildPressChopper();

    // 4. Built 3D Mansions + physical bolt-on amenities
    estates.forEach((estate) => {
      this.buildEstateMesh(estate);
    });

    // Restore highlight ring if an estate was selected
    if (this.selectedEstateIndex !== null) {
      this.setSelectedEstate(this.selectedEstateIndex);
    }
  }

  private buildDynamicForest(estates: readonly EstateRecord[], clearedRadius: number) {
    const placements = estates.map((e) => parcelTransform(e.index));
    const treePositions: Array<{ x: number; y: number; z: number; scale: number; pine: boolean }> = [];

    let seed = 42019;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 340; i++) {
      const x = (rand() - 0.5) * 64;
      const z = (rand() - 0.5) * 64;
      const distCenter = Math.hypot(x, z);
      // Skip river channel
      if (Math.abs(x - riverCenterX(z)) < 5.4) continue;
      // Skip cleared core radius
      if (distCenter < clearedRadius * 0.72) continue;
      // Skip entry boulevard corridor
      if (Math.abs(x) < 2.4 && z > 2 && z < 17) continue;
      // Skip private runway strip on the far south-west when cleared
      if (clearedRadius >= 20 && z > 11.5 && z < 18.5 && x > -18 && x < 6) continue;
      // Skip individual estate footprints
      let blocked = false;
      for (const p of placements) {
        if (Math.hypot(x - p.x, z - p.z) < 3.1) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      treePositions.push({
        x,
        y: terrainHeight(x, z),
        z,
        scale: 0.72 + rand() * 0.65,
        pine: rand() > 0.42,
      });
    }

    if (treePositions.length === 0) return;

    const trunkGeo = new THREE.CylinderGeometry(0.09, 0.14, 0.7, 6);
    const trunkMat = this.mat('#593e29', 0.9, 0.05);
    const pineGeo = new THREE.ConeGeometry(0.68, 1.75, 7);
    const pineMat = this.mat('#1f5734', 0.85, 0.05);
    const oakGeo = new THREE.DodecahedronGeometry(0.62, 0);
    const oakMat = this.mat('#2e6c38', 0.85, 0.05);

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    const pines = treePositions.filter((t) => t.pine);
    const oaks = treePositions.filter((t) => !t.pine);
    const pineMesh = pines.length > 0 ? new THREE.InstancedMesh(pineGeo, pineMat, pines.length) : null;
    const oakMesh = oaks.length > 0 ? new THREE.InstancedMesh(oakGeo, oakMat, oaks.length) : null;

    const dummy = new THREE.Object3D();
    treePositions.forEach((t, idx) => {
      dummy.position.set(t.x, t.y + 0.32 * t.scale, t.z);
      dummy.scale.setScalar(t.scale);
      dummy.rotation.set(0, idx * 1.1, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);
    });
    trunks.instanceMatrix.needsUpdate = true;
    this.dynamicGroup.add(trunks);

    if (pineMesh) {
      pines.forEach((t, idx) => {
        dummy.position.set(t.x, t.y + 1.32 * t.scale, t.z);
        dummy.scale.setScalar(t.scale);
        dummy.rotation.set(0, idx * 0.7, 0);
        dummy.updateMatrix();
        pineMesh.setMatrixAt(idx, dummy.matrix);
      });
      pineMesh.instanceMatrix.needsUpdate = true;
      pineMesh.castShadow = true;
      this.dynamicGroup.add(pineMesh);
    }

    if (oakMesh) {
      oaks.forEach((t, idx) => {
        dummy.position.set(t.x, t.y + 1.05 * t.scale, t.z);
        dummy.scale.set(t.scale * 1.05, t.scale * 0.86, t.scale * 1.05);
        dummy.rotation.set(0, idx * 0.9, 0);
        dummy.updateMatrix();
        oakMesh.setMatrixAt(idx, dummy.matrix);
      });
      oakMesh.instanceMatrix.needsUpdate = true;
      oakMesh.castShadow = true;
      this.dynamicGroup.add(oakMesh);
    }
  }

  private buildSurveySite() {
    const group = new THREE.Group();
    const y0 = terrainHeight(0, 1.5);

    // Cleared red-clay construction pad
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.9, 0.14, 24), this.mat('#8a684a', 0.95, 0.02));
    pad.position.set(0, y0 + 0.06, 1.5);
    pad.receiveShadow = true;
    group.add(pad);

    // 6 yellow survey stakes with neon ribbon flags
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const sx = Math.cos(a) * 3.2;
      const sz = 1.5 + Math.sin(a) * 3.2;
      const stake = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.08), this.mat('#e5c35b', 0.7));
      stake.position.set(sx, terrainHeight(sx, sz) + 0.35, sz);
      group.add(stake);
      const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.04), this.mat('#ff6b35', 0.5, 0, '#ff6b35'));
      ribbon.position.set(sx + 0.16, terrainHeight(sx, sz) + 0.62, sz);
      group.add(ribbon);
    }

    // Miniature idling yellow excavator
    const exc = new THREE.Group();
    exc.position.set(-1.2, y0 + 0.18, 2.0);
    exc.rotation.y = 0.6;
    const tracks = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.24, 0.8), this.mat('#24292e', 0.8));
    tracks.position.y = 0.12;
    exc.add(tracks);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.62, 0.66), this.mat('#f2b935', 0.45, 0.25));
    cab.position.set(-0.08, 0.54, 0);
    cab.castShadow = true;
    exc.add(cab);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.68), this.mat('#79c5db', 0.2, 0.5));
    glass.position.set(0.14, 0.58, 0);
    exc.add(glass);

    const boom = new THREE.Group();
    boom.position.set(0.35, 0.55, 0);
    const arm1 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 0.14), this.mat('#f2b935', 0.45, 0.2));
    arm1.position.set(0.4, 0.32, 0);
    arm1.rotation.z = 0.65;
    boom.add(arm1);
    const bucket = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.34), this.mat('#3d4852', 0.5, 0.6));
    bucket.position.set(0.96, 0.2, 0);
    boom.add(bucket);
    exc.add(boom);
    this.excavatorBoom = boom;
    group.add(exc);

    // Golden satirical zoning billboard
    const boardTex = makeCanvasTexture(512, 220, (c) => {
      c.fillStyle = '#0d261c';
      c.fillRect(0, 0, 512, 220);
      c.strokeStyle = '#ebc862';
      c.lineWidth = 10;
      c.strokeRect(8, 8, 496, 204);
      c.textAlign = 'center';
      c.fillStyle = '#ffd666';
      c.font = 'bold 28px system-ui, sans-serif';
      c.fillText('COMING SOON TO MCLEAN', 256, 56);
      c.fillStyle = '#ffffff';
      c.font = 'bold 34px system-ui, sans-serif';
      c.fillText('STRATEGIC DETERRENCE', 256, 108);
      c.fillText('COMPOUND #1', 256, 148);
      c.fillStyle = '#9effb3';
      c.font = 'bold 21px system-ui, sans-serif';
      c.fillText('ZONING PRE-APPROVED • REACH $2.0B PROFIT', 256, 190);
    });
    this.disposableTextures.push(boardTex);

    const boardGroup = new THREE.Group();
    boardGroup.position.set(1.8, y0 + 0.1, 4.3);
    boardGroup.rotation.y = -0.35;
    for (const px of [-1.4, 1.4]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.2, 8), this.mat('#b9974c', 0.4, 0.6));
      post.position.set(px, 1.1, 0);
      boardGroup.add(post);
    }
    const frame = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.5, 0.14), this.mat('#d6b45a', 0.35, 0.65));
    frame.position.set(0, 1.65, 0);
    frame.castShadow = true;
    boardGroup.add(frame);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(3.26, 1.38),
      new THREE.MeshBasicMaterial({ map: boardTex }),
    );
    face.position.set(0, 1.65, 0.08);
    boardGroup.add(face);
    group.add(boardGroup);

    this.dynamicGroup.add(group);
  }

  private buildGatehouseAndEntry() {
    const group = new THREE.Group();

    // Entry asphalt boulevard running north-south from z = 14 to z = 2.5
    const road = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.08, 12.2), this.mat('#2a3136', 0.88, 0.05));
    road.position.set(0, 0.06, 8.6);
    road.receiveShadow = true;
    group.add(road);

    // Gold dashed centerline
    for (let z = 3.5; z <= 13.5; z += 1.6) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.72), this.mat('#ebc862', 0.6));
      stripe.position.set(0, 0.07, z);
      group.add(stripe);
    }

    // Security Gatehouse at z = 9.5
    const gateZ = 9.5;
    const gy = terrainHeight(0, gateZ);
    for (const sx of [-1.85, 1.85]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.8, 0.65), this.mat('#c9bca0', 0.75));
      pillar.position.set(sx, gy + 0.9, gateZ);
      pillar.castShadow = true;
      group.add(pillar);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), this.mat('#f0cf6b', 0.25, 0.75));
      cap.position.set(sx, gy + 1.95, gateZ);
      group.add(cap);
    }
    // Wrought-iron arch sign
    const arch = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.34, 0.24), this.mat('#192420', 0.4, 0.7));
    arch.position.set(0, gy + 2.3, gateZ);
    group.add(arch);

    // Guard booth on left
    const booth = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.35, 1.1), this.mat('#dcd6c4', 0.65));
    booth.position.set(-2.65, gy + 0.68, gateZ + 0.2);
    booth.castShadow = true;
    group.add(booth);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.5, 4), this.mat('#1f382e', 0.55));
    roof.rotation.y = Math.PI / 4;
    roof.position.set(-2.65, gy + 1.58, gateZ + 0.2);
    group.add(roof);

    // Animated red/white striped barrier arm
    const boomPivot = new THREE.Group();
    boomPivot.position.set(-1.4, gy + 0.68, gateZ);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.08), this.mat('#e84a3c', 0.4, 0.1));
    arm.position.set(1.25, 0, 0);
    boomPivot.add(arm);
    this.gateBoomArm = arm;
    group.add(boomPivot);

    // Gatehouse security strobe
    const beaconMat = new THREE.MeshBasicMaterial({ color: '#63f5d0' });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), beaconMat);
    beacon.position.set(-2.65, gy + 1.88, gateZ + 0.2);
    group.add(beacon);
    this.blinkingBeacons.push({ mat: beaconMat, phase: 0, speed: 3.4 });

    this.dynamicGroup.add(group);
  }

  private buildCulDeSacAndMotorcade() {
    const group = new THREE.Group();

    // Central paved cul-de-sac ring (radius 4.8)
    const ringGeo = new THREE.RingGeometry(3.85, 5.45, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, this.mat('#2a3136', 0.88, 0.05));
    ring.position.set(0, 0.11, -0.5);
    ring.receiveShadow = true;
    group.add(ring);

    // Inner manicured roundabout island
    const island = new THREE.Mesh(new THREE.CylinderGeometry(3.75, 3.85, 0.22, 36), this.mat('#2e6f3d', 0.9));
    island.position.set(0, 0.09, -0.5);
    island.receiveShadow = true;
    group.add(island);

    // 8 warm golden streetlamps ringing the cul-de-sac
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const lx = Math.cos(a) * 5.75;
      const lz = -0.5 + Math.sin(a) * 5.75;
      const ly = terrainHeight(lx, lz);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 1.45, 6), this.mat('#202b28', 0.5, 0.6));
      pole.position.set(lx, ly + 0.72, lz);
      group.add(pole);
      const globe = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 10, 8),
        this.mat('#fff2c2', 0.2, 0, '#ffdc80'),
      );
      globe.position.set(lx, ly + 1.48, lz);
      group.add(globe);
    }

    // Closed spline path for the 3-SUV VIP black motorcade
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * 4.65, 0.22, -0.5 + Math.sin(a) * 4.65));
    }
    this.motorcadePath = new THREE.CatmullRomCurve3(pts, true);

    for (let i = 0; i < 3; i++) {
      const suv = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.22, 0.92), this.mat('#10151c', 0.25, 0.65));
      body.position.y = 0.14;
      body.castShadow = true;
      suv.add(body);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.54), this.mat('#1b2530', 0.2, 0.7));
      cabin.position.set(0, 0.31, -0.04);
      suv.add(cabin);
      const strobeL = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.05, 0.04),
        new THREE.MeshBasicMaterial({ color: '#ff3b3b' }),
      );
      strobeL.position.set(-0.12, 0.16, 0.47);
      const strobeR = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.05, 0.04),
        new THREE.MeshBasicMaterial({ color: '#3bb4ff' }),
      );
      strobeR.position.set(0.12, 0.16, 0.47);
      suv.add(strobeL, strobeR);
      group.add(suv);
      this.motorcadeCars.push({ group: suv, offset: i * 0.055, strobeL, strobeR });
    }

    this.dynamicGroup.add(group);
  }

  private buildPotomacYachtDock() {
    const group = new THREE.Group();
    const dockZ = -2.0;
    const riverX = riverCenterX(dockZ);

    // Timber pier jutting out into the Potomac
    const pier = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.18, 1.3), this.mat('#8a6642', 0.85));
    pier.position.set(riverX - 3.0, -0.35, dockZ);
    pier.castShadow = true;
    group.add(pier);

    // Bobbing white-and-gold "R&D" Executive Yacht
    const yacht = new THREE.Group();
    yacht.position.set(riverX - 0.5, -0.45, dockZ + 1.5);
    yacht.rotation.y = 0.28;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.42, 3.2), this.mat('#f4f6f8', 0.25, 0.18));
    hull.castShadow = true;
    yacht.add(hull);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.0, 4), this.mat('#f4f6f8', 0.25, 0.18));
    bow.rotation.x = Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.position.set(0, 0, 2.05);
    yacht.add(bow);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 3.1), this.mat('#e5bd55', 0.3, 0.75));
    stripe.position.y = 0.1;
    yacht.add(stripe);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.38, 1.7), this.mat('#e8eef2', 0.25, 0.15));
    deck.position.set(0, 0.38, -0.2);
    yacht.add(deck);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.18, 0.65), this.mat('#193342', 0.15, 0.6));
    bridge.position.set(0, 0.46, 0.35);
    yacht.add(bridge);
    const radar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.06, 0.08), this.mat('#f2d06b', 0.3, 0.7));
    radar.position.set(0, 0.74, 0.1);
    yacht.add(radar);
    this.spinningParts.push({ obj: radar, speed: 3.2 });
    this.yachtGroup = yacht;
    group.add(yacht);

    this.dynamicGroup.add(group);
  }

  private buildCountryClub() {
    const group = new THREE.Group();
    const cx = 10.2;
    const cz = -9.6;
    const cy = terrainHeight(cx, cz);

    // Concrete retaining terrace
    const terrace = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.45, 4.4), this.mat('#cfc6b0', 0.8));
    terrace.position.set(cx, cy + 0.12, cz);
    terrace.receiveShadow = true;
    group.add(terrace);

    // Championship blue/green tennis court
    const court = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.06, 2.0), this.mat('#1b6d96', 0.75));
    court.position.set(cx - 1.0, cy + 0.37, cz - 0.5);
    group.add(court);
    const net = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.26, 2.05), this.mat('#ffffff', 0.5));
    net.position.set(cx - 1.0, cy + 0.52, cz - 0.5);
    group.add(net);

    // Putting green + red flagstick
    const green = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.2, 0.08, 20), this.mat('#39a85b', 0.85));
    green.position.set(cx + 1.65, cy + 0.38, cz + 0.45);
    group.add(green);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.95, 6), this.mat('#f0f0f0', 0.4));
    pole.position.set(cx + 1.65, cy + 0.88, cz + 0.45);
    group.add(pole);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.03), this.mat('#ff4e42', 0.5));
    flag.position.set(cx + 1.84, cy + 1.24, cz + 0.45);
    group.add(flag);

    this.dynamicGroup.add(group);
  }

  private buildExecutiveHelipadAndChopper() {
    const group = new THREE.Group();
    const hx = -13.5;
    const hz = 7.5;
    const hy = terrainHeight(hx, hz);

    // Elevated illuminated H-pad
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.55, 0.32, 24), this.mat('#323b42', 0.75, 0.2));
    pad.position.set(hx, hy + 0.16, hz);
    pad.receiveShadow = true;
    group.add(pad);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.65, 1.95, 32),
      this.mat('#ffd166', 0.35, 0.2, '#ffd166'),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(hx, hy + 0.34, hz);
    group.add(ring);

    // Crisp "H" bars
    for (const ox of [-0.45, 0.45]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 1.25), this.mat('#fff4cf', 0.4, 0, '#ffe299'));
      bar.position.set(hx + ox, hy + 0.34, hz);
      group.add(bar);
    }
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.04, 0.22), this.mat('#fff4cf', 0.4, 0, '#ffe299'));
    cross.position.set(hx, hy + 0.34, hz);
    group.add(cross);

    // Perimeter amber strobes
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bMat = new THREE.MeshBasicMaterial({ color: '#ffae3b' });
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), bMat);
      b.position.set(hx + Math.cos(a) * 2.2, hy + 0.38, hz + Math.sin(a) * 2.2);
      group.add(b);
      this.blinkingBeacons.push({ mat: bMat, phase: i * 0.9, speed: 4.5 });
    }

    // Animated 3D Executive Helicopter patrolling in figure-8
    const heli = new THREE.Group();
    const fuselage = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.52, 1.55), this.mat('#15202b', 0.28, 0.65));
    fuselage.castShadow = true;
    heli.add(fuselage);
    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.3, 0.6), this.mat('#6fdaf2', 0.15, 0.65));
    cockpit.position.set(0, 0.05, 0.58);
    heli.add(cockpit);
    const goldStripe = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.09, 1.5), this.mat('#f0c85e', 0.25, 0.8));
    goldStripe.position.y = -0.05;
    heli.add(goldStripe);
    const tailBoom = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 1.45), this.mat('#15202b', 0.35, 0.6));
    tailBoom.position.set(0, 0.06, -1.3);
    heli.add(tailBoom);
    const tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.55, 0.08), this.mat('#e6f4ff', 0.4));
    tailRotor.position.set(0.12, 0.14, -1.95);
    heli.add(tailRotor);

    const mainRotor = new THREE.Group();
    mainRotor.position.set(0, 0.36, 0);
    mainRotor.add(new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.03, 0.12), this.mat('#d7e6f0', 0.4)));
    mainRotor.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 2.5), this.mat('#d7e6f0', 0.4)));
    heli.add(mainRotor);

    heli.position.set(hx, hy + 6.5, hz);
    group.add(heli);
    this.execHeli = { group: heli, mainRotor, tailRotor };

    this.dynamicGroup.add(group);
  }

  private buildPrivateRunwayAndJet() {
    const group = new THREE.Group();
    const rz = 15.2;
    const rx = -5.5;
    const ry = terrainHeight(rx, rz);

    // Asphalt private airstrip
    const strip = new THREE.Mesh(new THREE.BoxGeometry(21.5, 0.14, 3.6), this.mat('#232a30', 0.9, 0.05));
    strip.position.set(rx, ry + 0.12, rz);
    strip.receiveShadow = true;
    group.add(strip);

    for (let x = -14.5; x <= 3.5; x += 2.2) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.15, 0.14), this.mat('#f2f4f7', 0.6));
      dash.position.set(x, ry + 0.13, rz);
      group.add(dash);
    }

    // Sequenced blue/cyan taxiway edge lights
    for (let i = 0; i < 10; i++) {
      const lx = -15.2 + i * 2.15;
      for (const lz of [rz - 1.9, rz + 1.9]) {
        const lMat = new THREE.MeshBasicMaterial({ color: '#63e8ff' });
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), lMat);
        bulb.position.set(lx, ry + 0.24, lz);
        group.add(bulb);
        this.blinkingBeacons.push({ mat: lMat, phase: i * 0.45, speed: 5.0 });
      }
    }

    // Matte-black untraceable executive jet
    const jet = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 3.3, 12), this.mat('#11161d', 0.24, 0.72));
    body.rotation.z = Math.PI / 2;
    body.castShadow = true;
    jet.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.85, 12), this.mat('#11161d', 0.24, 0.72));
    nose.rotation.z = -Math.PI / 2;
    nose.position.set(2.05, 0, 0);
    jet.add(nose);
    const wings = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 3.6), this.mat('#1a222c', 0.3, 0.7));
    wings.position.set(0.15, -0.05, 0);
    wings.castShadow = true;
    jet.add(wings);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.82, 0.08), this.mat('#d9b44a', 0.25, 0.8));
    tail.position.set(-1.38, 0.44, 0);
    jet.add(tail);
    jet.position.set(rx - 4, ry + 0.56, rz);
    group.add(jet);
    this.execJet = jet;

    this.dynamicGroup.add(group);
  }

  private buildGoldenMonument() {
    const group = new THREE.Group();
    const my = 0.22;

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.45, 0.55, 16), this.mat('#e3dcc8', 0.65));
    plinth.position.set(0, my + 0.25, -0.5);
    plinth.castShadow = true;
    group.add(plinth);

    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(1.05, 1.05, 0.08, 16),
      this.mat('#44d9f2', 0.15, 0.3, '#1e8da3'),
    );
    water.position.set(0, my + 0.54, -0.5);
    group.add(water);

    // Golden stylized SM-6 deterrence obelisk at the center of the roundabout
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 2.2, 12), this.mat('#f2cb57', 0.22, 0.88));
    shaft.position.set(0, my + 1.65, -0.5);
    shaft.castShadow = true;
    group.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.62, 12), this.mat('#ffe385', 0.18, 0.92));
    tip.position.set(0, my + 3.05, -0.5);
    group.add(tip);

    const orb = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.05, 10, 28),
      this.mat('#ffd666', 0.2, 0.85, '#c48f22'),
    );
    orb.position.set(0, my + 2.2, -0.5);
    group.add(orb);
    this.monumentOrb = orb;

    this.dynamicGroup.add(group);
  }

  private buildPressVans(count: number) {
    const group = new THREE.Group();
    for (let i = 0; i < count; i++) {
      const vx = -3.4 + i * 2.1;
      const vz = 12.6 + (i % 2) * 0.6;
      const vy = terrainHeight(vx, vz);
      const van = new THREE.Group();
      van.position.set(vx, vy + 0.1, vz);
      van.rotation.y = i % 2 === 0 ? 0.35 : -0.35;
      const hull = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.48, 1.32), this.mat('#eef3f7', 0.45));
      hull.position.y = 0.26;
      hull.castShadow = true;
      van.add(hull);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 1.34), this.mat('#d9382e', 0.45));
      stripe.position.y = 0.24;
      van.add(stripe);
      // Spinning satellite dish on roof
      const mast = new THREE.Group();
      mast.position.set(0, 0.64, -0.1);
      const dish = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.16, 12), this.mat('#d9e3eb', 0.35, 0.5));
      dish.rotation.x = Math.PI * 0.65;
      mast.add(dish);
      van.add(mast);
      this.spinningParts.push({ obj: mast, speed: 1.9 + i * 0.5 });

      // Occasional camera flash bulb
      const flashMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
      const flash = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), flashMat);
      flash.position.set(0.45, 0.35, 0.65);
      van.add(flash);
      this.blinkingBeacons.push({ mat: flashMat, phase: i * 1.7, speed: 7.5 });

      group.add(van);
    }
    this.dynamicGroup.add(group);
  }

  private buildIGAuditBlimp() {
    const group = new THREE.Group();
    const blimp = new THREE.Group();

    const hull = new THREE.Mesh(new THREE.SphereGeometry(1.15, 20, 14), this.mat('#611418', 0.42, 0.25));
    hull.scale.set(1.0, 0.85, 2.35);
    hull.castShadow = true;
    blimp.add(hull);

    const band = new THREE.Mesh(new THREE.TorusGeometry(1.14, 0.12, 10, 24), this.mat('#f0c858', 0.3, 0.7));
    band.scale.set(1.0, 0.86, 1.0);
    blimp.add(band);

    const gondola = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.38, 1.15), this.mat('#242c33', 0.5));
    gondola.position.set(0, -1.05, 0);
    blimp.add(gondola);

    // Translucent sweeping red IG searchlight cone
    const beam = new THREE.Mesh(
      new THREE.ConeGeometry(3.2, 11.5, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#ff473b',
        transparent: true,
        opacity: 0.15,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beam.position.set(0, -6.7, 0);
    blimp.add(beam);

    // Side "IG AUDIT" sign texture
    const signTex = makeCanvasTexture(256, 84, (c) => {
      c.fillStyle = '#36090b';
      c.fillRect(0, 0, 256, 84);
      c.strokeStyle = '#ffd166';
      c.lineWidth = 6;
      c.strokeRect(4, 4, 248, 76);
      c.fillStyle = '#ffd166';
      c.font = 'bold 42px system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('IG AUDIT', 128, 44);
    });
    this.disposableTextures.push(signTex);
    for (const sx of [-1.18, 1.18]) {
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(1.9, 0.62),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      sign.position.set(sx, 0, 0);
      sign.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      blimp.add(sign);
    }

    blimp.position.set(0, 10.2, -3.5);
    group.add(blimp);
    this.igBlimp = { group: blimp, beam };
    this.dynamicGroup.add(group);
  }

  private buildPressChopper() {
    const group = new THREE.Group();
    const chopper = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.45, 1.35), this.mat('#d9382e', 0.38));
    chopper.add(body);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1.2), this.mat('#ffffff', 0.45));
    tail.position.set(0, 0.05, -1.15);
    chopper.add(tail);
    const mainRotor = new THREE.Group();
    mainRotor.position.set(0, 0.32, 0);
    mainRotor.add(new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.03, 0.1), this.mat('#f4f4f4', 0.4)));
    mainRotor.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 2.1), this.mat('#f4f4f4', 0.4)));
    chopper.add(mainRotor);
    chopper.position.set(6, 7.6, 5);
    group.add(chopper);
    this.pressChopper = { group: chopper, mainRotor };
    this.dynamicGroup.add(group);
  }

  private buildEstateMesh(estate: EstateRecord) {
    const placement = parcelTransform(estate.index);
    const root = new THREE.Group();
    root.position.set(placement.x, placement.y, placement.z);
    root.rotation.y = placement.yaw;
    root.userData.estateIndex = estate.index;

    const amenities = estate.amenities ?? [];

    // Manicured emerald estate lawn pad & stone curbing
    const lawn = new THREE.Mesh(
      new THREE.CylinderGeometry(2.15, 2.28, 0.16, 20),
      this.mat(amenities.length > 0 ? '#2f8248' : '#2a723f', 0.88),
    );
    lawn.position.y = 0.08;
    lawn.receiveShadow = true;
    root.add(lawn);

    // Subtle paved driveway apron
    const drive = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.04, 1.45), this.mat('#6e7573', 0.85));
    drive.position.set(0, 0.17, 1.35);
    root.add(drive);

    // Selection / highlight halo ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffd666',
      transparent: true,
      opacity: amenities.length > 0 ? 0.48 : 0.16,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.22, 2.42, 32), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.14;
    root.add(ring);
    this.selectionRings.set(estate.index, ring);

    // Architectural 3D mansion geometry based on variantId (8 distinct silhouettes!)
    const building = this.createArchitectureMesh(estate.variantId);
    building.position.y = 0.16;
    root.add(building);

    // Bolt-on physical 3D vanity amenities
    for (const amenityId of amenities) {
      this.attachAmenityProp(root, amenityId);
    }

    // Crisp floating estate tag sprite (#1, ★ pips)
    const badgeTex = makeCanvasTexture(256, 76, (c) => {
      c.fillStyle = 'rgba(7, 25, 18, 0.88)';
      c.fillRect(4, 4, 248, 68);
      c.strokeStyle = amenities.length > 0 ? '#ffd166' : '#85c99a';
      c.lineWidth = 4;
      c.strokeRect(4, 4, 248, 68);
      c.textAlign = 'center';
      c.fillStyle = '#fff5d4';
      c.font = 'bold 26px system-ui, sans-serif';
      c.fillText(`ESTATE #${estate.index + 1}`, 128, 34);
      c.fillStyle = amenities.length > 0 ? '#ffd166' : '#9ee6b8';
      c.font = 'bold 20px system-ui, sans-serif';
      c.fillText(
        amenities.length > 0 ? '★'.repeat(Math.min(6, amenities.length)) : estate.variantId.toUpperCase(),
        128,
        60,
      );
    });
    this.disposableTextures.push(badgeTex);
    const badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: badgeTex, depthTest: false }));
    badge.scale.set(1.7, 0.5, 1);
    badge.position.set(0, 2.35, 0);
    badge.renderOrder = 10;
    root.add(badge);

    // Invisible generous hit cylinder for reliable touch raycasting
    const hitProxy = new THREE.Mesh(
      new THREE.CylinderGeometry(2.1, 2.1, 2.2, 12),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitProxy.position.y = 1.1;
    hitProxy.userData.estateIndex = estate.index;
    root.add(hitProxy);
    this.pickTargets.push(hitProxy);

    this.estateCenters.set(estate.index, new THREE.Vector3(placement.x, placement.y + 0.8, placement.z));
    this.estateGroup.add(root);
  }

  private createArchitectureMesh(variantId: string): THREE.Group {
    const g = new THREE.Group();
    const warmWindow = this.mat('#ffe394', 0.2, 0.1, '#f7c152');

    switch (variantId) {
      case 'brutalist': {
        // Cantilevered concrete slabs + dark tinted glass + glowing wine cellar skylight
        const base = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.72, 1.5), this.mat('#9ca5ab', 0.85, 0.08));
        base.position.y = 0.36;
        base.castShadow = true;
        g.add(base);
        const upper = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.62, 1.25), this.mat('#b6bfc4', 0.8, 0.08));
        upper.position.set(0.18, 1.0, -0.12);
        upper.castShadow = true;
        g.add(upper);
        const glass = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.35, 1.28), warmWindow);
        glass.position.set(0.18, 0.98, -0.12);
        g.add(glass);
        const skylight = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 0.65), this.mat('#72e8ff', 0.15, 0.4, '#36b5d6'));
        skylight.position.set(-0.2, 1.35, -0.1);
        g.add(skylight);
        break;
      }
      case 'missile_pool': {
        // Sleek glass pavilion + glowing missile-shaped infinity pool in front
        const house = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.88, 1.15), this.mat('#ebe7dc', 0.55));
        house.position.set(0, 0.44, -0.35);
        house.castShadow = true;
        g.add(house);
        const roof = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.12, 1.4), this.mat('#2a3b44', 0.4, 0.4));
        roof.position.set(0, 0.94, -0.35);
        g.add(roof);
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.52, 0.08), warmWindow);
        win.position.set(0, 0.44, 0.23);
        g.add(win);
        // Missile-shaped turquoise infinity pool
        const poolBody = new THREE.Mesh(
          new THREE.BoxGeometry(1.45, 0.08, 0.56),
          this.mat('#3fd9f5', 0.12, 0.3, '#179bb8'),
        );
        poolBody.position.set(-0.1, 0.05, 0.85);
        g.add(poolBody);
        const poolTip = new THREE.Mesh(
          new THREE.ConeGeometry(0.32, 0.52, 3),
          this.mat('#3fd9f5', 0.12, 0.3, '#179bb8'),
        );
        poolTip.rotation.z = -Math.PI / 2;
        poolTip.position.set(0.82, 0.05, 0.85);
        g.add(poolTip);
        break;
      }
      case 'gazebo': {
        // Marble octo-rotunda + main cottage + glowing SCIF grill
        const villa = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.85, 1.25), this.mat('#f2e8d2', 0.65));
        villa.position.set(-0.22, 0.42, -0.2);
        villa.castShadow = true;
        g.add(villa);
        const pitched = new THREE.Mesh(new THREE.ConeGeometry(1.42, 0.65, 4), this.mat('#2e5c45', 0.6));
        pitched.rotation.y = Math.PI / 4;
        pitched.position.set(-0.22, 1.15, -0.2);
        g.add(pitched);
        // Octagonal marble gazebo on right
        const gazFloor = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, 0.14, 8), this.mat('#e5dec9', 0.6));
        gazFloor.position.set(1.05, 0.08, 0.55);
        g.add(gazFloor);
        const gazRoof = new THREE.Mesh(new THREE.ConeGeometry(0.72, 0.48, 8), this.mat('#d9b65c', 0.35, 0.65));
        gazRoof.position.set(1.05, 0.96, 0.55);
        g.add(gazRoof);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2;
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.64, 6), this.mat('#ffffff', 0.5));
          col.position.set(1.05 + Math.cos(a) * 0.46, 0.44, 0.55 + Math.sin(a) * 0.46);
          g.add(col);
        }
        break;
      }
      case 'hearing_cellar': {
        // Mini Capitol dome manor with gold finial
        const wing = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.85, 1.35), this.mat('#f0eadb', 0.62));
        wing.position.y = 0.42;
        wing.castShadow = true;
        g.add(wing);
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.7, 0.48, 16), this.mat('#f7f2e6', 0.55));
        drum.position.y = 1.05;
        g.add(drum);
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(0.66, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2),
          this.mat('#f5edd8', 0.45, 0.18),
        );
        dome.position.y = 1.28;
        dome.castShadow = true;
        g.add(dome);
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.08, 0.34, 8), this.mat('#f2ca52', 0.25, 0.85));
        spire.position.y = 2.02;
        g.add(spire);
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.28, 1.38), warmWindow);
        win.position.y = 0.44;
        g.add(win);
        break;
      }
      case 'helipad': {
        // Fortified modern compound with rooftop illuminated H-pad
        const body = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.05, 1.55), this.mat('#d9d4c7', 0.68));
        body.position.y = 0.52;
        body.castShadow = true;
        g.add(body);
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.34, 1.58), warmWindow);
        win.position.y = 0.52;
        g.add(win);
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.8, 0.09, 20), this.mat('#2a3238', 0.7));
        pad.position.y = 1.09;
        g.add(pad);
        const hRing = new THREE.Mesh(
          new THREE.RingGeometry(0.55, 0.66, 24),
          this.mat('#ff9b42', 0.3, 0.2, '#ff8829'),
        );
        hRing.rotation.x = -Math.PI / 2;
        hRing.position.y = 1.15;
        g.add(hRing);
        break;
      }
      case 'terminal': {
        // Arched private jet hangar + control glass tower
        const archGeo = new THREE.CylinderGeometry(0.95, 0.95, 2.05, 16, 1, false, 0, Math.PI);
        archGeo.rotateZ(Math.PI / 2);
        archGeo.rotateY(Math.PI / 2);
        const hangar = new THREE.Mesh(archGeo, this.mat('#d0d9e0', 0.4, 0.55));
        hangar.position.set(-0.15, 0.1, -0.1);
        hangar.castShadow = true;
        g.add(hangar);
        const door = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.72, 0.08), this.mat('#1c2a36', 0.4, 0.5));
        door.position.set(-0.15, 0.4, 0.94);
        g.add(door);
        const tower = new THREE.Mesh(new THREE.BoxGeometry(0.52, 1.45, 0.52), this.mat('#e8eef2', 0.5));
        tower.position.set(1.05, 0.72, -0.25);
        g.add(tower);
        const cab = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.32, 0.62), this.mat('#74e8ff', 0.18, 0.5, '#30a4bf'));
        cab.position.set(1.05, 1.45, -0.25);
        g.add(cab);
        break;
      }
      case 'club': {
        // Country club annex with emerald-white striped awning & side court
        const main = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.92, 1.3), this.mat('#f4eedb', 0.6));
        main.position.set(0, 0.46, -0.25);
        main.castShadow = true;
        g.add(main);
        const roof = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.25, 1.45), this.mat('#1d5e3b', 0.65));
        roof.position.set(0, 1.04, -0.25);
        g.add(roof);
        const awning = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.58), this.mat('#27a85c', 0.55));
        awning.rotation.x = 0.26;
        awning.position.set(0, 0.68, 0.64);
        g.add(awning);
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.34, 0.08), warmWindow);
        win.position.set(0, 0.44, 0.41);
        g.add(win);
        break;
      }
      case 'colonial':
      default: {
        // Classic Virginia brick/ivory colonial mansion with 4 white portico columns & pitched roof
        const main = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1.05, 1.35), this.mat('#f4ebd6', 0.68));
        main.position.y = 0.52;
        main.castShadow = true;
        g.add(main);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(1.72, 0.72, 4), this.mat('#303b45', 0.72));
        roof.rotation.y = Math.PI / 4;
        roof.scale.set(1.05, 1, 0.72);
        roof.position.y = 1.4;
        roof.castShadow = true;
        g.add(roof);
        // Pillared portico
        for (const cx of [-0.48, -0.16, 0.16, 0.48]) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.92, 8), this.mat('#ffffff', 0.5));
          col.position.set(cx, 0.46, 0.85);
          g.add(col);
        }
        const pediment = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.16, 0.48), this.mat('#fff9eb', 0.55));
        pediment.position.set(0, 0.98, 0.78);
        g.add(pediment);
        // Warm glowing estate windows
        for (const wx of [-0.75, 0.75]) {
          for (const wy of [0.35, 0.74]) {
            const w = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.06), warmWindow);
            w.position.set(wx, wy, 0.69);
            g.add(w);
          }
        }
        break;
      }
    }

    return g;
  }

  private attachAmenityProp(root: THREE.Group, amenityId: string) {
    switch (amenityId) {
      case 'scif_cellar': {
        // Reinforced steel vault hatch + blinking red SCIF warning beacon
        const hatch = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.18, 0.58), this.mat('#4a555e', 0.4, 0.75));
        hatch.position.set(-1.35, 0.24, 0.72);
        root.add(hatch);
        const bMat = new THREE.MeshBasicMaterial({ color: '#ff3b3b' });
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), bMat);
        beacon.position.set(-1.35, 0.42, 0.72);
        root.add(beacon);
        this.blinkingBeacons.push({ mat: bMat, phase: 0.4, speed: 5.5 });
        break;
      }
      case 'radar_pool': {
        // Miniature spinning Aegis radar dish next to a glowing steaming pool
        const pool = new THREE.Mesh(
          new THREE.BoxGeometry(0.85, 0.1, 0.55),
          this.mat('#49e3ff', 0.15, 0.3, '#179ab8'),
        );
        pool.position.set(1.32, 0.21, 0.68);
        root.add(pool);
        const mast = new THREE.Group();
        mast.position.set(1.62, 0.54, 0.32);
        const dish = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.22, 0.08), this.mat('#e5eef5', 0.3, 0.6));
        mast.add(dish);
        root.add(mast);
        this.spinningParts.push({ obj: mast, speed: 2.8 });
        break;
      }
      case 'nobid_helipad': {
        // Lawn H-pad + stacked olive-drab SM-6 canisters
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.58, 0.08, 16), this.mat('#2c353d', 0.7));
        pad.position.set(-1.42, 0.21, -0.68);
        root.add(pad);
        for (let i = 0; i < 2; i++) {
          const can = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.48, 8), this.mat('#5d6e4a', 0.6));
          can.rotation.z = Math.PI / 2;
          can.position.set(-1.38, 0.3 + i * 0.13, -1.25);
          root.add(can);
        }
        break;
      }
      case 'revolving_guesthouse': {
        // Glass guest annex with continuously spinning brass revolving door
        const annex = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.58, 0.68), this.mat('#a8e6f0', 0.2, 0.45));
        annex.position.set(1.36, 0.45, -0.58);
        root.add(annex);
        const door = new THREE.Group();
        door.position.set(1.36, 0.38, -0.2);
        door.add(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.4, 0.04), this.mat('#f0c85e', 0.25, 0.85)));
        door.add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.4, 0.32), this.mat('#f0c85e', 0.25, 0.85)));
        root.add(door);
        this.spinningParts.push({ obj: door, speed: 2.4 });
        break;
      }
      case 'hoa_annex': {
        // Miniature marble zoning temple with gold dome
        const temple = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.52, 8), this.mat('#f4efe0', 0.55));
        temple.position.set(0, 0.42, -1.32);
        root.add(temple);
        const crown = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), this.mat('#f2cc5c', 0.22, 0.85));
        crown.position.set(0, 0.72, -1.32);
        root.add(crown);
        break;
      }
      case 'bunker_spa': {
        // Gold-plated blast door + rising animated steam puffs
        const vault = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.48, 0.48), this.mat('#e5b94c', 0.24, 0.85));
        vault.position.set(-0.78, 0.38, 1.32);
        root.add(vault);
        for (let i = 0; i < 3; i++) {
          const puff = new THREE.Mesh(
            new THREE.SphereGeometry(0.11, 8, 6),
            new THREE.MeshBasicMaterial({ color: '#eefcff', transparent: true, opacity: 0.48 }),
          );
          puff.position.set(-0.78 + (i - 1) * 0.14, 0.72 + i * 0.25, 1.32);
          root.add(puff);
          this.steamPuffs.push({ mesh: puff, baseY: 0.7, phase: i * 2.1 });
        }
        break;
      }
    }
  }

  /** Burst 3D gold/emerald confetti over a specific estate (or county center). */
  celebrate(estateIndex?: number) {
    const origin =
      estateIndex !== undefined && this.estateCenters.has(estateIndex)
        ? this.estateCenters.get(estateIndex)!.clone()
        : new THREE.Vector3(0, 2.2, 0);
    origin.y += 1.2;

    const palette = ['#ffd666', '#9effb3', '#7df4ff', '#ff927c'];
    const geo = new THREE.BoxGeometry(0.14, 0.2, 0.03);
    for (let i = 0; i < 36; i++) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: palette[i % palette.length] }));
      mesh.position.copy(origin);
      const a = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 3.2;
      this.fxGroup.add(mesh);
      this.confetti.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(a) * spd, 2.6 + Math.random() * 3.0, Math.sin(a) * spd),
        rot: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
        life: 1.8 + Math.random() * 0.9,
      });
    }
  }

  /** Spawn a temporary white-and-gold charity gala tent after executing a PR Stunt. */
  triggerPRGala() {
    if (this.prGalaTent) {
      this.fxGroup.remove(this.prGalaTent);
      this.prGalaTent = undefined;
    }
    const tent = new THREE.Group();
    const gy = terrainHeight(0, 5.2);
    tent.position.set(0, gy + 0.1, 5.2);
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.5, 0.95, 6), this.mat('#fffdf5', 0.45));
    canopy.position.y = 1.05;
    tent.add(canopy);
    const trim = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.06, 8, 18), this.mat('#f2ca52', 0.3, 0.8));
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.62;
    tent.add(trim);
    this.fxGroup.add(tent);
    this.prGalaTent = tent;
    this.prGalaTimer = 9;
    this.celebrate();
  }

  setSelectedEstate(index: number | null) {
    this.selectedEstateIndex = index;
    for (const [id, ring] of this.selectionRings) {
      const mat = ring.material as THREE.MeshBasicMaterial;
      const active = id === index;
      mat.color.set(active ? '#7df4ff' : '#ffd666');
      mat.opacity = active ? 0.95 : 0.28;
      ring.scale.setScalar(active ? 1.08 : 1.0);
    }
    if (index !== null) {
      const center = this.estateCenters.get(index);
      if (center) {
        this.autoTour = false;
        this.desiredTarget.copy(center);
        this.desiredDistance = Math.min(this.desiredDistance, 11.5);
      }
    }
  }

  resetOverview(estatesCount: number) {
    this.selectedEstateIndex = null;
    this.setSelectedEstate(null);
    this.desiredTarget.set(0, 0.4, estatesCount === 0 ? 1.5 : 0);
    this.desiredDistance = estatesCount === 0 ? 17.5 : estatesCount < 6 ? 24 : 31;
    this.desiredPitch = 0.56;
  }

  orbitBy(dx: number, dy: number) {
    this.autoTour = false;
    this.desiredYaw -= dx * 0.0075;
    this.desiredPitch = THREE.MathUtils.clamp(this.desiredPitch + dy * 0.006, 0.24, 1.25);
  }

  zoomBy(delta: number) {
    this.desiredDistance = THREE.MathUtils.clamp(this.desiredDistance + delta, 8.5, 48);
  }

  pickEstate(clientX: number, clientY: number, rect: DOMRect): number | null {
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickTargets, false);
    if (hits.length === 0) return null;
    const idx = hits[0].object.userData.estateIndex;
    return typeof idx === 'number' ? idx : null;
  }

  update(dt: number) {
    const safeDt = Math.min(dt, 0.05);
    this.elapsed += safeDt;

    if (this.autoTour) {
      this.desiredYaw += safeDt * 0.24;
    }
    this.updateCameraTransform(Math.min(1, safeDt * 6.5));

    // Shimmer Potomac River subtly
    this.riverUniformPhase += safeDt;
    const riverMat = this.riverMesh.material as THREE.MeshStandardMaterial;
    riverMat.emissiveIntensity = 0.28 + Math.sin(this.riverUniformPhase * 1.8) * 0.1;

    // Excavator idle boom swing (0 estates)
    if (this.excavatorBoom) {
      this.excavatorBoom.rotation.y = Math.sin(this.elapsed * 0.9) * 0.42;
      this.excavatorBoom.rotation.z = Math.sin(this.elapsed * 1.4) * 0.14;
    }

    // Security gatehouse boom lifts periodically for VIPs
    if (this.gateBoomArm) {
      const cycle = Math.sin(this.elapsed * 0.55);
      this.gateBoomArm.parent!.rotation.z = cycle > 0.35 ? THREE.MathUtils.lerp(this.gateBoomArm.parent!.rotation.z, 1.15, safeDt * 4) : THREE.MathUtils.lerp(this.gateBoomArm.parent!.rotation.z, 0, safeDt * 4);
    }

    // VIP black-SUV motorcade driving the cul-de-sac
    if (this.motorcadePath && this.motorcadeCars.length > 0) {
      const baseT = (this.elapsed * 0.065) % 1;
      const strobeFlash = Math.floor(this.elapsed * 9) % 2 === 0;
      for (const car of this.motorcadeCars) {
        const u = (baseT - car.offset + 1) % 1;
        this.motorcadePath.getPointAt(u, this.tmpVec);
        this.motorcadePath.getPointAt((u + 0.01) % 1, this.tmpLook);
        car.group.position.copy(this.tmpVec);
        car.group.lookAt(this.tmpLook);
        car.strobeL.visible = strobeFlash;
        car.strobeR.visible = !strobeFlash;
      }
    }

    // Bobbing Potomac yacht
    if (this.yachtGroup) {
      this.yachtGroup.position.y = -0.45 + Math.sin(this.elapsed * 1.6) * 0.07;
      this.yachtGroup.rotation.z = Math.sin(this.elapsed * 1.2) * 0.045;
    }

    // Executive helicopter banked figure-8 flight
    if (this.execHeli) {
      const t = this.elapsed * 0.35;
      const x = Math.sin(t) * 14.5;
      const z = Math.sin(t * 2) * 7.5 - 1.5;
      const nx = Math.sin(t + 0.05) * 14.5;
      const nz = Math.sin((t + 0.05) * 2) * 7.5 - 1.5;
      this.execHeli.group.position.set(x, 6.8 + Math.sin(t * 3) * 0.45, z);
      this.execHeli.group.lookAt(nx, 6.8, nz);
      this.execHeli.mainRotor.rotation.y += safeDt * 26;
      this.execHeli.tailRotor.rotation.x += safeDt * 30;
    }

    // Private jet rolling gently along runway
    if (this.execJet) {
      this.execJet.position.x = -5.5 + Math.sin(this.elapsed * 0.25) * 6.5;
      this.execJet.rotation.y = Math.cos(this.elapsed * 0.25) >= 0 ? 0 : Math.PI;
    }

    // Golden monument orbital halo
    if (this.monumentOrb) {
      this.monumentOrb.rotation.y += safeDt * 1.1;
      this.monumentOrb.rotation.x = Math.sin(this.elapsed * 0.8) * 0.45;
    }

    // IG Audit Blimp patrol + sweeping searchlight
    if (this.igBlimp) {
      const bt = this.elapsed * 0.22;
      this.igBlimp.group.position.x = Math.sin(bt) * 11.5;
      this.igBlimp.group.position.z = -3.5 + Math.cos(bt) * 5.2;
      this.igBlimp.group.rotation.y = Math.atan2(Math.cos(bt) * 11.5, -Math.sin(bt) * 5.2);
      this.igBlimp.beam.rotation.z = Math.sin(this.elapsed * 1.4) * 0.22;
    }

    // Press chopper circling on Scandal (100 heat)
    if (this.pressChopper) {
      const pt = this.elapsed * 0.6;
      const px = Math.cos(pt) * 10.5;
      const pz = Math.sin(pt) * 10.5;
      this.pressChopper.group.position.set(px, 7.8, pz);
      this.pressChopper.group.lookAt(-Math.sin(pt) * 10.5 + px, 7.8, Math.cos(pt) * 10.5 + pz);
      this.pressChopper.mainRotor.rotation.y += safeDt * 24;
    }

    // Spinning amenities (radar dishes, revolving doors)
    for (const s of this.spinningParts) {
      s.obj.rotation.y += safeDt * s.speed;
    }

    // Blinking beacons & camera flashes
    for (const b of this.blinkingBeacons) {
      const pulse = Math.sin(this.elapsed * b.speed + b.phase);
      b.mat.opacity = pulse > 0 ? 1 : 0.2;
      b.mat.transparent = true;
    }

    // Rising bunker-spa steam puffs
    for (const p of this.steamPuffs) {
      const cycle = (this.elapsed * 0.55 + p.phase) % 1;
      p.mesh.position.y = p.baseY + cycle * 0.95;
      p.mesh.scale.setScalar(0.6 + cycle * 0.9);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - cycle) * 0.52;
    }

    // PR Gala tent lifetime
    if (this.prGalaTent) {
      this.prGalaTimer -= safeDt;
      if (this.prGalaTimer <= 0) {
        this.fxGroup.remove(this.prGalaTent);
        this.prGalaTent = undefined;
      }
    }

    // 3D Confetti physics
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const c = this.confetti[i];
      c.life -= safeDt;
      if (c.life <= 0) {
        this.fxGroup.remove(c.mesh);
        (c.mesh.material as THREE.Material).dispose();
        this.confetti.splice(i, 1);
        continue;
      }
      c.vel.y -= 5.8 * safeDt;
      c.mesh.position.addScaledVector(c.vel, safeDt);
      c.mesh.rotation.x += c.rot.x * safeDt;
      c.mesh.rotation.y += c.rot.y * safeDt;
      c.mesh.rotation.z += c.rot.z * safeDt;
    }
  }

  private updateCameraTransform(alpha: number) {
    this.orbitYaw = THREE.MathUtils.lerp(this.orbitYaw, this.desiredYaw, alpha);
    this.orbitPitch = THREE.MathUtils.lerp(this.orbitPitch, this.desiredPitch, alpha);
    this.orbitDistance = THREE.MathUtils.lerp(this.orbitDistance, this.desiredDistance, alpha);
    this.target.lerp(this.desiredTarget, alpha);

    const horiz = Math.cos(this.orbitPitch) * this.orbitDistance;
    const x = this.target.x + Math.sin(this.orbitYaw) * horiz;
    const y = this.target.y + Math.sin(this.orbitPitch) * this.orbitDistance;
    const z = this.target.z + Math.cos(this.orbitYaw) * horiz;

    this.camera.position.set(x, y, z);
    this.camera.lookAt(this.target);
  }

  resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private clearGroup(group: THREE.Group) {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (Array.isArray(o.material)) {
            o.material.forEach((m) => {
              if (![...this.sharedMaterials.values()].includes(m as THREE.MeshStandardMaterial)) m.dispose();
            });
          } else if (![...this.sharedMaterials.values()].includes(o.material as THREE.MeshStandardMaterial)) {
            o.material.dispose();
          }
        } else if (o instanceof THREE.Sprite) {
          o.material.dispose();
        }
      });
    }
  }

  dispose() {
    this.clearGroup(this.worldGroup);
    this.clearGroup(this.dynamicGroup);
    this.clearGroup(this.estateGroup);
    this.clearGroup(this.fxGroup);
    for (const m of this.sharedMaterials.values()) m.dispose();
    this.sharedMaterials.clear();
    for (const t of this.disposableTextures) t.dispose();
    this.disposableTextures.length = 0;
  }
}
