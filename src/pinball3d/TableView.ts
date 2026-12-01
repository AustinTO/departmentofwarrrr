import * as THREE from "three";
import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  TABLE,
  LAUNCH_POST,
  APPROPRIATIONS_LAYOUT,
  type BoardLayout,
  RAMP_SAMPLES,
  FLIPPERS,
  flipperVertices,
  type Part,
} from "./table";
import type { PinballPhysics, Side } from "./PinballPhysics";

function hull(vertices: number[]) {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i < vertices.length; i += 3)
    points.push(
      new THREE.Vector3(vertices[i], vertices[i + 1], vertices[i + 2]),
    );
  return new ConvexGeometry(points);
}
function geometry(p: Part) {
  if (p.kind === "surface") {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(p.vertices!, 3),
    );
    g.setIndex(p.indices!);
    g.computeVertexNormals();
    return g;
  }
  return p.kind === "box"
    ? new THREE.BoxGeometry(...p.size!)
    : p.kind === "cylinder"
      ? new THREE.CylinderGeometry(p.radius!, p.radius!, p.height!, 24)
      : hull(p.vertices!);
}
function paintTexture(
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  paint(ctx);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** All colliding shapes are rendered from table.ts. The remaining meshes are decoration. */
export class TableView {
  readonly scene = new THREE.Scene();
  readonly table = new THREE.Group();
  readonly camera = new THREE.PerspectiveCamera(28, 9 / 16, 0.01, 10);
  readonly ball: THREE.Mesh;
  readonly flippers = {} as Record<Side, THREE.Group>;
  private readonly launchPost: THREE.Mesh;
  private shadow: THREE.Mesh;
  private flashes = new Map<string, number>();
  private lamps = new Map<string, THREE.MeshStandardMaterial>();
  private bumperAssemblies = new Map<string, THREE.Group>();
  private slingBands = new Map<string, THREE.Group>();
  private debugLines?: THREE.LineSegments;
  private materials = new Map<string, THREE.MeshStandardMaterial>();
  private plunger = new THREE.Group();
  private bumperLights = new Map<string, THREE.PointLight>();
  private readonly playCameraPosition = new THREE.Vector3(0, 2.15, 1.06);
  private readonly playCameraTarget = new THREE.Vector3(0, 0.025, 0.015);
  private cameraActionRemaining = 0;
  private teleporters = new Map<string, THREE.Group>();
  private featureAssemblies = new Map<string, THREE.Group>();
  private featureLights = new Map<string, THREE.PointLight>();
  private featureKinds = new Map<string, string>();
  private runwayLamps: THREE.MeshStandardMaterial[] = [];
  private trailMeshes: THREE.Mesh[] = [];
  private trailPositions: THREE.Vector3[] = [];
  private sparks: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number; maxLife: number }> = [];
  private cameraShake = 0;
  private nudgeOffset = new THREE.Vector3();
  private chasePhase = 0;
  private comboLevel = 1;
  constructor(readonly layout: BoardLayout = APPROPRIATIONS_LAYOUT) {
    this.scene.background = new THREE.Color("#08251d");
    this.table.rotation.x = TABLE.tilt;
    this.scene.add(this.table);
    this.camera.position.copy(this.playCameraPosition);
    this.camera.lookAt(this.playCameraTarget);
    this.scene.add(new THREE.HemisphereLight("#d0eeef", "#283547", 2.0));
    const light = new THREE.DirectionalLight("#ffdfa0", 3.4);
    light.position.set(-1, 2, 1);
    light.castShadow = true;
    light.shadow.mapSize.set(512, 512);
    light.shadow.bias = -0.0005;
    this.scene.add(light);
    // Group static geometry by material: a curved ramp has many simple physical
    // segments but only a few GPU draw calls.
    const batches = new Map<string, THREE.BufferGeometry[]>();
    for (const part of layout.parts) {
      // Sensors are drawn by their dedicated inserts below. Their collider
      // geometry is a trigger only and should not look like a raised button.
      if (part.role === "sensor") continue;
      const source = geometry(part);
      const g = source.index ? source.toNonIndexed() : source;
      if (g !== source) source.dispose();
      if (part.rotation)
        g.applyMatrix4(
          new THREE.Matrix4().makeRotationFromEuler(
            new THREE.Euler(...part.rotation),
          ),
        );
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
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.004, 0.09, 12),
      this.material("#b9cbd4"),
    );
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = -0.042;
    this.plunger.add(shaft);
    const knob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.016, 24),
      this.material("#d3423a"),
    );
    knob.rotation.x = Math.PI / 2;
    this.plunger.add(knob);
    const crown = new THREE.Mesh(
      new THREE.SphereGeometry(0.012, 16, 10),
      this.material("#edb75d"),
    );
    crown.scale.z = 0.35;
    crown.position.z = 0.01;
    this.plunger.add(crown);
    this.plunger.position.set(0.273, 0.024, 0.565);
    this.table.add(this.plunger);
    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(TABLE.radius, 24, 16),
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        metalness: 0.48,
        roughness: 0.16,
        emissive: "#b9e7ea",
        emissiveIntensity: 0.22,
      }),
    );
    this.ball.name = "Procurement ball";
    this.table.add(this.ball);
    this.launchPost = new THREE.Mesh(
      new THREE.CylinderGeometry(LAUNCH_POST.radius, LAUNCH_POST.radius, LAUNCH_POST.height, 24),
      this.material("#ffbd42"),
    );
    this.launchPost.position.set(...LAUNCH_POST.position);
    this.launchPost.visible = false;
    this.table.add(this.launchPost);
    // Ball comet trail
    const trailGeo = new THREE.SphereGeometry(TABLE.radius * 0.72, 10, 8);
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(
        trailGeo,
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? "#8cf6ff" : "#f6d569",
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
    // Pooled 3D impact sparks
    const sparkGeo = new THREE.OctahedronGeometry(0.0055, 0);
    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(
        sparkGeo,
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? "#ffe58a" : "#78f5e8",
          transparent: true,
          opacity: 0,
        }),
      );
      mesh.visible = false;
      this.table.add(mesh);
      this.sparks.push({ mesh, vel: new THREE.Vector3(), life: 0, maxLife: 0.35 });
    }
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.019, 24),
      new THREE.MeshBasicMaterial({
        color: "#000000",
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.table.add(this.shadow);
    for (const side of ["left", "right"] as Side[]) {
      const f = FLIPPERS[side],
        group = new THREE.Group();
      group.position.set(...f.pivot);
      const bat = new THREE.Mesh(
        hull(flipperVertices(f.sign)),
        this.material("#f4e5c7"),
      );
      group.add(bat);
      const top = new THREE.Mesh(
        hull(flipperVertices(f.sign)),
        this.material(side === "left" ? "#38bfae" : "#ed775e"),
      );
      top.scale.set(0.91, 0.15, 0.75);
      top.position.y = 0.017;
      group.add(top);
      const pivot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.009, 0.009, 0.006, 20),
        this.material("#dab77c"),
      );
      pivot.position.y = 0.022;
      group.add(pivot);
      this.flippers[side] = group;
      this.table.add(group);
    }
  }
  private material(color: string) {
    if (!this.materials.has(color))
      this.materials.set(
        color,
        new THREE.MeshStandardMaterial({
          color,
          metalness: color === "#d1ab61" || color === "#b9904c" ? 0.65 : 0.22,
          roughness: 0.38,
        }),
      );
    return this.materials.get(color)!;
  }
  private skinRamp() {
    const rampGroup = new THREE.Group();
    rampGroup.name = "Supplemental funding ramp skin";
    for (let i = 4; i < RAMP_SAMPLES.length - 2; i += 8) {
      const point = RAMP_SAMPLES[i];
      const next = RAMP_SAMPLES[i + 1];
      const tangent = next.clone().sub(point);
      const length = tangent.length();
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(length * 0.72, 0.004, 0.052),
        this.material(i % 16 === 4 ? "#d8b85e" : "#246b72"),
      );
      panel.position.copy(point);
      panel.position.y += 0.006;
      panel.rotation.y = -Math.atan2(tangent.z, tangent.x);
      rampGroup.add(panel);
      if (i % 16 === 4) {
        const arrow = new THREE.Mesh(
          new THREE.ConeGeometry(0.011, 0.025, 3),
          this.material("#f5e6a8"),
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
    color = "#e9d5a4",
    height = 0.026,
  ) {
    const texture = paintTexture(512, 96, (c) => {
      c.clearRect(0, 0, 512, 96);
      c.fillStyle = color;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.font = "bold 44px Georgia";
      c.fillText(text, 256, 48, 500);
    });
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    this.table.add(mesh);
    return mesh;
  }
  private decorate() {
    const texture = paintTexture(1024, 2048, (c) => {
      const palette = {
        appropriations: ["#063727", "#0b543b", "#063527"],
        audit_chamber: ["#15182f", "#35285a", "#12152b"],
        supplemental_stadium: ["#4a1837", "#204968", "#291a45"],
      }[this.layout.id];
      const gradient = c.createLinearGradient(0, 0, 1024, 2048);
      gradient.addColorStop(0, palette[0]);
      gradient.addColorStop(0.55, palette[1]);
      gradient.addColorStop(1, palette[2]);
      c.fillStyle = gradient;
      c.fillRect(0, 0, 1024, 2048);
      // Deterministic fine enamel grain recalls the painted green original.
      let seed = 741;
      for (let i = 0; i < 85000; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const x = seed % 1024;
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const y = seed % 2048;
        c.fillStyle = i % 2 ? "#8eb48214" : "#00271928";
        c.fillRect(x, y, 1, 1);
      }
      c.strokeStyle = "#ad9651";
      c.lineWidth = 4;
      c.strokeRect(35, 38, 954, 1972);
      c.lineWidth = 1;
      c.strokeRect(45, 48, 934, 1952);
      // Original military-star motif painted ON the actual playfield.
      c.save();
      c.translate(512, 930);
      c.strokeStyle = "#bcab4d44";
      c.lineWidth = 7;
      for (const r of [265, 294]) {
        c.beginPath();
        c.arc(0, 0, r, 0, Math.PI * 2);
        c.stroke();
      }
      c.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5,
          r = i % 2 ? 108 : 237;
        const x = Math.cos(a) * r,
          y = Math.sin(a) * r;
        i ? c.lineTo(x, y) : c.moveTo(x, y);
      }
      c.closePath();
      c.fillStyle = "#acac4d35";
      c.fill();
      c.restore();
      // Cartoon corruption collage: money rain, a contractor mansion, and a
      // tiny missile parade stay low-contrast so the physical shot paths win.
      c.save();
      c.globalAlpha = 0.92;
      for (const [x, y, angle] of [[150, 470, -0.18], [858, 620, 0.22], [180, 1240, 0.1], [840, 1410, -0.2]]) {
        c.save(); c.translate(x, y); c.rotate(angle);
        c.fillStyle = "#79a85d"; c.fillRect(-34, -12, 68, 24);
        c.strokeStyle = "#d6d783"; c.strokeRect(-30, -9, 60, 18);
        c.fillStyle = "#315f42"; c.font = "bold 28px Georgia"; c.textAlign = "center"; c.fillText("$", 0, 10); c.restore();
      }
      c.fillStyle = "#bd9258a8"; c.beginPath(); c.moveTo(710, 420); c.lineTo(840, 420); c.lineTo(840, 480); c.lineTo(710, 480); c.closePath(); c.fill();
      c.fillStyle = "#c9ae68a8"; c.fillRect(742, 374, 74, 48); c.fillRect(728, 389, 102, 33);
      c.fillStyle = "#f3d879cc"; c.beginPath(); c.arc(778, 388, 11, 0, Math.PI * 2); c.fill();
      c.strokeStyle = "#d9644fcc"; c.lineWidth = 12;
      for (const x of [205, 820]) { c.beginPath(); c.moveTo(x, 820); c.lineTo(x + 40, 930); c.stroke(); c.beginPath(); c.moveTo(x + 40, 930); c.lineTo(x + 18, 908); c.moveTo(x + 40, 930); c.lineTo(x + 32, 900); c.stroke(); }
      c.restore();
      c.textAlign = "center";
      c.fillStyle = "#e5cb65";
      c.font = "bold 27px sans-serif";
      c.fillText("DEPARTMENT OF WARRR", 512, 1510);
      c.font = "bold 24px sans-serif";
      c.fillStyle = "#81d9ca";
      c.fillText("FOLLOW THE MONEY", 512, 1325);
      c.strokeStyle = "#52cdb184";
      c.lineWidth = 5;
      for (const x of [290, 734]) {
        c.beginPath();
        c.moveTo(x, 1470);
        c.lineTo(x, 1270);
        c.stroke();
        c.beginPath();
        c.moveTo(x - 12, 1290);
        c.lineTo(x, 1270);
        c.lineTo(x + 12, 1290);
        c.stroke();
      }
      c.fillStyle = "#beaa7b";
      c.font = "20px sans-serif";
      c.fillText("MONEY NOW. CAPABILITY LATER.", 512, 1910);
    });
    const fieldMaterial = new THREE.MeshStandardMaterial({
      map: texture,
      color: "#687a69",
      roughness: 0.68,
      metalness: 0.08,
    });
    if (this.layout.id === "appropriations") {
      new THREE.TextureLoader().load(
        `${import.meta.env.BASE_URL}assets/pinball/procurement-corruption-playfield.png`,
        (paintedSkin) => {
          paintedSkin.colorSpace = THREE.SRGBColorSpace;
          paintedSkin.anisotropy = 4;
          fieldMaterial.map = paintedSkin;
          fieldMaterial.needsUpdate = true;
        },
      );
    }
    const field = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.2), fieldMaterial);
    field.rotation.x = -Math.PI / 2;
    field.position.y = 0.0007;
    this.table.add(field);
    // Cabinet trim and apron frame the physical playfield.
    for (const x of [-0.328, 0.328]) {
      const g = new THREE.Mesh(
        new THREE.BoxGeometry(0.027, 0.09, 1.27),
        this.material("#352315"),
      );
      g.position.set(x, -0.02, 0);
      this.table.add(g);
    }
    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, 0.023, 0.105),
      this.material("#172b36"),
    );
    apron.position.set(0, 0.009, 0.555);
    this.table.add(apron);
    const detailBox = (
      size: [number, number, number],
      position: [number, number, number],
      color: string,
    ) => {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(...size),
        this.material(color),
      );
      m.position.set(...position);
      this.table.add(m);
      return m;
    };
    const addCashStack = (x: number, z: number, rotation: number) => {
      const stack = new THREE.Group();
      stack.position.set(x, 0.006, z);
      stack.rotation.y = rotation;
      const cashTexture = paintTexture(256, 128, (ctx) => {
        ctx.fillStyle = "#8fb878";
        ctx.fillRect(0, 0, 256, 128);
        ctx.strokeStyle = "#dce59b";
        ctx.lineWidth = 5;
        ctx.strokeRect(8, 8, 240, 112);
        ctx.fillStyle = "#44724f";
        ctx.font = "bold 74px Georgia";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("$", 128, 65);
      });
      const paper = new THREE.MeshStandardMaterial({
        map: cashTexture,
        color: "#ffffff",
        roughness: 0.82,
        metalness: 0.02,
      });
      const edge = new THREE.MeshStandardMaterial({
        color: "#d3b45c",
        roughness: 0.35,
        metalness: 0.65,
      });
      for (let layer = 0; layer < 4; layer++) {
        const bill = new THREE.Mesh(
          new THREE.BoxGeometry(0.072, 0.012, 0.043),
          paper,
        );
        bill.position.y = layer * 0.012;
        stack.add(bill);
        const band = new THREE.Mesh(
          new THREE.BoxGeometry(0.010, 0.014, 0.046),
          edge,
        );
        band.position.set(0.012, layer * 0.012, 0);
        stack.add(band);
      }
      const seal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.009, 0.009, 0.002, 16),
        this.material("#e8c75e"),
      );
      seal.position.set(-0.017, 0.052, 0);
      stack.add(seal);
      const folder = new THREE.Mesh(
        new THREE.BoxGeometry(0.082, 0.004, 0.052),
        this.material("#d8b868"),
      );
      folder.position.y = 0.056;
      stack.add(folder);
      this.table.add(stack);
    };
    for (const sign of [-1, 1]) {
      const sling = new THREE.Group();
      const points = [
        new THREE.Vector3(sign * 0.205, 0.047, 0.188),
        new THREE.Vector3(sign * 0.211, 0.047, 0.246),
        new THREE.Vector3(sign * 0.142, 0.047, 0.274),
      ];
      for (let edge = 0; edge < points.length; edge++) {
        const curve = new THREE.LineCurve3(points[edge], points[(edge + 1) % points.length]);
        sling.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.008, 8, false), this.material("#e84232")));
        const highlight = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.0035, 8, false), this.material("#ff9b80"));
        highlight.position.y = 0.002;
        sling.add(highlight);
      }
      for (const point of points.slice(0, 3)) {
        const peg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.007, 0.009, 0.032, 12),
          this.material("#d7d4c5"),
        );
        peg.position.copy(point);
        peg.position.y = 0.020;
        sling.add(peg);
      }
      this.table.add(sling);
      this.slingBands.set(`sling-${sign}`, sling);
    }
    const seal = new THREE.Mesh(new THREE.TorusGeometry(0.070, 0.006, 8, 32), this.material("#d9be5f"));
    seal.rotation.x = Math.PI / 2; seal.position.set(0, 0.026, -0.535); this.table.add(seal);
    this.text("★ WARRR ★", 0, 0.033, -0.535, 0.095, "#f0d26a", 0.018);
    for (const b of this.layout.bumpers) {
      const assembly = new THREE.Group();
      assembly.position.set(b.x, 0, b.z);
      this.table.add(assembly);
      this.bumperAssemblies.set(b.id, assembly);
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.046, 0.041, 0.010, 32),
        this.material("#1c2a32"),
      );
      base.position.y = 0.006;
      assembly.add(base);
      const chromeRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.040, 0.003, 8, 32),
        this.material("#d8e0d3"),
      );
      chromeRing.rotation.x = Math.PI / 2;
      chromeRing.position.y = 0.014;
      assembly.add(chromeRing);
      const rubber = new THREE.Mesh(
        new THREE.TorusGeometry(0.035, 0.006, 10, 32),
        this.material("#182127"),
      );
      rubber.rotation.x = Math.PI / 2;
      rubber.position.y = 0.021;
      assembly.add(rubber);
      const lamp = new THREE.MeshStandardMaterial({
        color: b.color,
        emissive: b.color,
        emissiveIntensity: 0.72,
        roughness: 0.22,
        metalness: 0.12,
      });
      this.lamps.set(b.id, lamp);
      const pointLight = new THREE.PointLight(b.color, 0.32, 0.22, 2);
      pointLight.position.set(b.x, 0.10, b.z);
      this.table.add(pointLight);
      this.bumperLights.set(b.id, pointLight);
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.031, 0.013, 32),
        lamp,
      );
      cap.position.y = 0.032;
      assembly.add(cap);
      const labelTexture = paintTexture(256, 150, (c) => {
        c.fillStyle = b.color;
        c.fillRect(0, 0, 256, 150);
        c.strokeStyle = "#f8efcb";
        c.lineWidth = 7;
        c.strokeRect(9, 9, 238, 132);
        c.fillStyle = "#142b30";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.font = "bold 35px Arial";
        c.fillText(b.label, 128, 57, 215);
        c.font = "bold 23px Arial";
        c.fillText(b.sub, 128, 93, 215);
        c.font = "17px Arial";
        c.fillText("APPROVED", 128, 121, 215);
      });
      const label = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: labelTexture, depthTest: false }),
      );
      label.scale.set(0.060, 0.035, 1);
      label.position.y = 0.053;
      label.renderOrder = 3;
      assembly.add(label);
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(0.034, 0.040, 32),
        new THREE.MeshBasicMaterial({
          color: b.color,
          transparent: true,
          opacity: 0.48,
          depthWrite: false,
        }),
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.043;
      assembly.add(halo);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const bolt = new THREE.Mesh(
          new THREE.SphereGeometry(0.003, 6, 4),
          this.material("#fff1ce"),
        );
        bolt.position.set(Math.cos(a) * 0.045, 0.021, Math.sin(a) * 0.045);
        assembly.add(bolt);
      }
    }
    for (const feature of this.layout.featureTargets) {
      const group = new THREE.Group();
      group.position.set(feature.x, 0, feature.z);
      const light = new THREE.PointLight(feature.color, 0.25, 0.18, 2);
      light.position.y = 0.08;
      group.add(light);
      if (feature.kind === "scoop") {
        const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.040, 0.006, 8, 32), this.material("#e5d8a4"));
        bezel.rotation.x = Math.PI / 2; bezel.position.y = 0.024; group.add(bezel);
        const well = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.034, 0.018, 32), this.material("#0b1519"));
        well.position.y = 0.018; group.add(well);
      } else if (feature.kind === "printer") {
        const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.040, 0.050, 24), this.material("#303d43"));
        housing.position.y = 0.028; group.add(housing);
        const paper = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.003, 0.026), this.material("#e6dfbe"));
        paper.position.set(0, 0.058, -0.008); group.add(paper);
      } else if (feature.kind === "chest") {
        const chest = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.044, 0.040), this.material("#5d421f"));
        chest.position.y = 0.026; group.add(chest);
        const lid = new THREE.Mesh(new THREE.BoxGeometry(0.070, 0.010, 0.042), this.material("#d4ae50"));
        lid.position.y = 0.050; group.add(lid);
        const lock = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.015, 0.004), this.material("#f4d979"));
        lock.position.set(0, 0.030, 0.022); group.add(lock);
      } else {
        const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.006, 24), this.material(feature.color));
        drop.position.y = 0.018; group.add(drop);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.002, 6, 20), this.material("#e8e1ba"));
        ring.rotation.x = Math.PI / 2; ring.position.y = 0.022; group.add(ring);
      }
      const insertTexture = paintTexture(160, 160, (ctx) => {
        ctx.clearRect(0, 0, 160, 160); ctx.fillStyle = feature.color;
        ctx.beginPath(); ctx.arc(80, 80, 70, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#f3e5b0"; ctx.lineWidth = 7; ctx.stroke();
        ctx.fillStyle = "#1d3030"; ctx.font = feature.kind === "drop" ? "bold 27px Arial" : "bold 31px Arial";
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(feature.label, 80, 80, 130);
      });
      const insert = new THREE.Sprite(new THREE.SpriteMaterial({ map: insertTexture, depthTest: false }));
      insert.scale.set(feature.kind === "drop" ? 0.026 : 0.055, feature.kind === "drop" ? 0.026 : 0.055, 1);
      insert.position.y = feature.kind === "scoop" ? 0.040 : feature.kind === "printer" ? 0.070 : 0.064;
      insert.renderOrder = 3; group.add(insert);
      this.table.add(group);
      this.featureAssemblies.set(feature.id, group);
      this.featureLights.set(feature.id, light);
      this.featureKinds.set(feature.id, feature.kind);
      if (feature.kind === "spinner") {
        const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.06, 12), this.material("#d8d3b5"));
        axle.rotation.z = Math.PI / 2;
        axle.position.y = 0.045;
        group.add(axle);
        for (const side of [-1, 1]) {
          const blade = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.008, 0.014), this.material(side < 0 ? "#64d8ca" : "#e6c55d"));
          blade.position.set(side * 0.025, 0.045, 0);
          group.add(blade);
        }
      }
    }
    for (const portal of this.layout.teleporters) {
      const group = new THREE.Group();
      group.position.set(portal.x, 0.008, portal.z);
      const outer = new THREE.Mesh(
        new THREE.TorusGeometry(0.034, 0.005, 10, 32),
        this.material(portal.color),
      );
      outer.rotation.x = Math.PI / 2;
      group.add(outer);
      const inner = new THREE.Mesh(
        new THREE.CircleGeometry(0.027, 32),
        new THREE.MeshBasicMaterial({ color: "#101833", transparent: true, opacity: 0.9 }),
      );
      inner.rotation.x = -Math.PI / 2;
      inner.position.y = 0.003;
      group.add(inner);
      for (let i = 0; i < 6; i++) {
        const arc = new THREE.Mesh(
          new THREE.TorusGeometry(0.017 + i * 0.002, 0.0015, 6, 16, Math.PI * 0.72),
          this.material(i % 2 ? "#e4d56e" : portal.color),
        );
        arc.rotation.set(-Math.PI / 2, 0, i * 0.92);
        arc.position.y = 0.006 + i * 0.0005;
        group.add(arc);
      }
      const glow = new THREE.PointLight(portal.color, 0.55, 0.17, 2);
      glow.position.y = 0.07;
      group.add(glow);
      this.table.add(group);
      this.teleporters.set(portal.id, group);
    }
    this.text("SUPPLEMENTAL", -0.18, 0.012, 0.115, 0.12, "#65ead2", 0.018);
    this.text("FUNDING RAMP", -0.18, 0.012, 0.14, 0.11, "#a0cbc3", 0.014);
    this.text(
      "RUBBER-STAMP COMMITTEE",
      -0.03,
      0.003,
      0.135,
      0.21,
      "#ffe5a0",
      0.014,
    );
    this.text(
      "3 VOTES = $25B RAMP JACKPOT",
      -0.03,
      0.003,
      0.157,
      0.2,
      "#89b7b6",
      0.012,
    );
    this.text("LAUNCH", 0.273, 0.015, 0.35, 0.043, "#e4c47c", 0.011);
    for (const target of this.layout.bonusTargets) {
      const lamp = new THREE.MeshStandardMaterial({
        color: target.color,
        emissive: target.color,
        emissiveIntensity: 0.35,
      });
      this.lamps.set(target.id, lamp);
      if (target.id === "black-budget") {
        const rim = new THREE.Mesh(
          new THREE.TorusGeometry(0.024, 0.004, 8, 32),
          lamp,
        );
        rim.rotation.x = Math.PI / 2;
        rim.position.set(target.x, 0.035, target.z);
        this.table.add(rim);
        const lid = new THREE.Mesh(
          new THREE.CylinderGeometry(0.016, 0.016, 0.004, 24),
          this.material("#111822"),
        );
        lid.position.set(target.x, 0.04, target.z);
        this.table.add(lid);
        // Vault wheel and handles make this a toy mechanism, not a painted hole.
        for (let i = 0; i < 3; i++) {
          const handle = detailBox(
            [0.028, 0.003, 0.003],
            [target.x, 0.044, target.z],
            "#b5b5d9",
          );
          handle.rotation.y = (i * Math.PI) / 3;
        }
        const vaultTexture = paintTexture(160, 160, (ctx) => {
          ctx.clearRect(0, 0, 160, 160); ctx.fillStyle = target.color;
          ctx.beginPath(); ctx.arc(80, 80, 70, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "#f2e3ad"; ctx.lineWidth = 8; ctx.stroke();
          ctx.fillStyle = "#18252d"; ctx.font = "bold 42px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("$", 80, 80);
        });
        const vaultBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: vaultTexture, depthTest: false }));
        vaultBadge.scale.set(0.045, 0.045, 1); vaultBadge.position.set(target.x, 0.052, target.z); vaultBadge.renderOrder = 3; this.table.add(vaultBadge);
      } else {
        const targetY = target.id === "ramp-review" ? 0.155 : 0.056;
        const face = detailBox(
          [0.049, 0.006, 0.028],
          [target.x, targetY, target.z],
          "#18372f",
        );
        face.material = lamp;
        const targetTexture = paintTexture(160, 160, (ctx) => {
          ctx.clearRect(0, 0, 160, 160);
          ctx.fillStyle = target.color;
          ctx.beginPath(); ctx.arc(80, 80, 70, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "#f6e7b2"; ctx.lineWidth = 8; ctx.stroke();
          ctx.fillStyle = "#19342f"; ctx.font = "bold 48px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(target.id === "audit" ? "!" : target.id === "ramp-review" ? "R" : "TOP", 80, 80);
        });
        const targetBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: targetTexture, depthTest: false }));
        targetBadge.scale.set(0.050, 0.050, 1); targetBadge.position.set(target.x, targetY + 0.012, target.z); targetBadge.renderOrder = 3;
        this.table.add(targetBadge);
      }
    }
    // Redacted contract sheets and dotted routes extend the original illustrated
    // playfield vocabulary onto the physical deck.
    const paperwork = paintTexture(256, 320, (c) => {
      c.fillStyle = "#dfd2a8";
      c.fillRect(0, 0, 256, 320);
      c.strokeStyle = "#a39368";
      c.lineWidth = 5;
      c.strokeRect(9, 9, 238, 302);
      c.fillStyle = "#2c4535";
      c.font = "bold 26px Arial";
      c.fillText("REQUISITION", 18, 47);
      c.font = "18px Arial";
      c.fillText("FORM 105-B", 18, 76);
      for (let i = 0; i < 5; i++)
        c.fillRect(20, 108 + i * 26, 190 - (i % 2) * 65, 13);
      c.save();
      c.translate(127, 272);
      c.rotate(-0.12);
      c.strokeStyle = "#a34337";
      c.strokeRect(-90, -22, 180, 42);
      c.fillStyle = "#a34337";
      c.font = "bold 24px Arial";
      c.textAlign = "center";
      c.fillText("CLASSIFIED", 0, 7);
      c.restore();
    });
    const documentMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.07, 0.087),
      new THREE.MeshStandardMaterial({ map: paperwork, roughness: 0.9 }),
    );
    documentMesh.rotation.set(-Math.PI / 2, 0, 0.16);
    documentMesh.position.set(0.062, 0.002, 0.29);
    this.table.add(documentMesh);
    // Bolts, return-lane lettering and flipper halos make the machine legible at phone size.
    for (const sign of [-1, 1]) {
      this.text("LOBBY", sign * 0.25, 0.006, 0.31, 0.052, "#b5d3ca", 0.012);
      for (const z of [-0.52, -0.1, 0.32, 0.53]) {
        const bolt = new THREE.Mesh(
          new THREE.CylinderGeometry(0.005, 0.005, 0.003, 8),
          this.material("#ebce87"),
        );
        bolt.position.set(sign * 0.326, 0.027, z);
        this.table.add(bolt);
      }
      const seal = new THREE.Mesh(
        new THREE.TorusGeometry(0.031, 0.0015, 4, 32),
        this.material("#c8aa68"),
      );
      seal.rotation.x = Math.PI / 2;
      seal.position.set(sign * 0.13, 0.001, 0.405);
      this.table.add(seal);
      detailBox([0.052, 0.002, 0.034], [sign * 0.19, 0.037, 0.239], "#f0d8a2");
      this.text(
        sign < 0 ? "LOBBYIST" : "CONSULTANT",
        sign * 0.183,
        0.04,
        0.246,
        0.07,
        "#6c392e",
        0.012,
      );
      this.text(
        "RETAINER +15%",
        sign * 0.176,
        0.04,
        0.263,
        0.068,
        "#813e30",
        0.009,
      );
    }
    addCashStack(-0.235, 0.335, -0.22);
    addCashStack(0.225, 0.315, 0.28);
    this.text("WAR CHEST", -0.235, 0.064, 0.335, 0.065, "#244a37", 0.018);
    this.text("WAR CHEST", 0.225, 0.064, 0.315, 0.065, "#244a37", 0.018);
    // Small runway-style lamps make the rails and the elevated route legible.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const lampMaterial = new THREE.MeshStandardMaterial({
          color: i % 2 ? "#55d9d4" : "#e6c85d",
          emissive: i % 2 ? "#55d9d4" : "#e6c85d",
          emissiveIntensity: 0.65,
        });
        const lamp = new THREE.Mesh(
          new THREE.SphereGeometry(0.0045, 8, 6),
          lampMaterial,
        );
        lamp.position.set(side * (0.292 - i * 0.012), 0.048, -0.40 + i * 0.105);
        this.table.add(lamp);
        this.runwayLamps.push(lampMaterial);
      }
    }
  }
  setComboLevel(multiplier: number) {
    this.comboLevel = Math.max(1, multiplier);
  }
  shake(amount: number) {
    this.cameraShake = Math.min(0.028, Math.max(this.cameraShake, amount));
  }
  nudgeVisual(direction: "left" | "right" | "up") {
    this.nudgeOffset.set(
      direction === "left" ? -0.018 : direction === "right" ? 0.018 : 0,
      0,
      direction === "up" ? -0.016 : -0.008,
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
  hit(id: string) {
    this.flashes.set(id, 1);
    const assembly = this.bumperAssemblies.get(id);
    if (assembly) {
      assembly.scale.setScalar(1.18);
      this.spawnSparks(assembly.position, 9);
      this.shake(0.011);
    }
    const light = this.bumperLights.get(id);
    if (light) light.intensity = 2.8;
    const sling = id.startsWith("sling-")
      ? this.slingBands.get(id.includes("--1") ? "sling--1" : "sling-1")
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
      if (id === "drop-bid" || id === "drop-review" || id === "drop-approve") {
        feature.rotation.x = -0.95;
      }
      if (this.featureKinds.get(id) === "spinner") feature.rotation.y += 1.5;
    }
    const featureLight = this.featureLights.get(id);
    if (featureLight) featureLight.intensity = 2.4;
  }
  teleport(id: string) {
    const entry = this.teleporters.get(id);
    const exitId = this.layout.teleporters.find((portal) => portal.id === id)?.exitId;
    const exit = exitId ? this.teleporters.get(exitId) : undefined;
    if (entry) {
      entry.scale.setScalar(1.65);
      this.spawnSparks(entry.position, 10);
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
      const hero = new THREE.Vector3(-0.55, 1.20, 1.08);
      this.camera.position.lerpVectors(this.playCameraPosition, hero, ease);
      this.camera.lookAt(this.playCameraTarget.clone().lerp(new THREE.Vector3(0, 0.12, -0.20), ease));
    } else {
      this.camera.position.lerp(this.playCameraPosition, Math.min(1, dt * 5));
      if (this.cameraShake > 0.0005) {
        this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
        this.camera.position.y += (Math.random() - 0.5) * this.cameraShake * 0.6;
        this.cameraShake = Math.max(0, this.cameraShake - dt * 0.085);
      }
      this.camera.lookAt(this.playCameraTarget);
    }
    this.nudgeOffset.lerp(new THREE.Vector3(0, 0, 0), Math.min(1, dt * 16));
    this.table.position.copy(this.nudgeOffset);
  }
  plungerScreen(width: number, height: number) {
    this.table.updateMatrixWorld(true);
    const p = this.plunger
      .getWorldPosition(new THREE.Vector3())
      .project(this.camera);
    return { x: ((p.x + 1) * width) / 2, y: ((1 - p.y) * height) / 2 };
  }
  private litTargets: ReadonlySet<string> = new Set();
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
    this.ball.visible = physics.state !== "drained";
    this.shadow.visible = this.ball.visible;
    this.shadow.position.set(this.ball.position.x, 0.002, this.ball.position.z);
    this.shadow.scale.setScalar(1 + this.ball.position.y * 3);
    // Update ball comet trail
    const speed = physics.velocity.length();
    const showTrail = this.ball.visible && physics.state === "playing" && speed > 0.45;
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
    // Update 3D spark bursts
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
    // Animate runway chase lights proportional to combo multiplier
    this.chasePhase += dt * (2.6 + this.comboLevel * 1.4);
    for (let i = 0; i < this.runwayLamps.length; i++) {
      const wave = 0.5 + 0.5 * Math.sin(this.chasePhase - (i % 5) * 0.85);
      this.runwayLamps[i].emissiveIntensity = 0.35 + wave * (0.95 + this.comboLevel * 0.28);
    }
    for (const side of ["left", "right"] as Side[])
      this.flippers[side].rotation.y = physics.flipperAngles[side];
    for (const [id, intensity] of this.flashes) {
      const n = Math.max(0, intensity - dt * 3);
      this.flashes.set(id, n);
      const m = this.lamps.get(id);
      if (m) m.emissiveIntensity = (this.litTargets.has(id) ? 2 : 0.4) + n * 2;
      const light = this.bumperLights.get(id);
      if (light) light.intensity = THREE.MathUtils.lerp(light.intensity, 0.32, Math.min(1, dt * 8));
      const assembly = this.bumperAssemblies.get(id);
      if (assembly) assembly.scale.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, dt * 12));
      const sling = id.startsWith("sling-")
        ? this.slingBands.get(id.includes("--1") ? "sling--1" : "sling-1")
        : undefined;
      if (sling) sling.scale.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, dt * 18));
    }
    for (const group of this.teleporters.values()) {
      group.rotation.y += dt * 2.4;
      group.scale.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, dt * 5));
    }
    for (const [id, group] of this.featureAssemblies) {
      group.scale.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, dt * 10));
      if (id === "drop-bid" || id === "drop-review" || id === "drop-approve") {
        group.rotation.x = THREE.MathUtils.lerp(group.rotation.x, 0, Math.min(1, dt * 8));
      }
      if (this.featureKinds.get(id) === "spinner") group.rotation.y += dt * 1.4;
      if (id === "budget-printer") group.rotation.y += dt * 0.25;
      const light = this.featureLights.get(id);
      if (light) {
        const glow = id === physics.skillTarget ? 1.4 + Math.sin(this.chasePhase) * 0.6 : 0.25;
        light.intensity = THREE.MathUtils.lerp(light.intensity, glow, Math.min(1, dt * 7));
      }
    }
  }
  resize(width: number, height: number) {
    // Frame the playing surface and plunger. Cabinet decoration can extend past the view.
    const aspect = width / height;
    this.camera.aspect = aspect;
    this.camera.position.copy(this.playCameraPosition);
    this.camera.lookAt(this.playCameraTarget);
    this.camera.updateMatrixWorld(true);
    let halfFovTangent = 0;
    for (const x of [-TABLE.width / 2 - 0.018, TABLE.width / 2 + 0.018]) {
      for (const y of [-0.07, 0.12]) {
        for (const z of [-TABLE.length / 2 - 0.035, TABLE.length / 2 + 0.035]) {
          const corner = new THREE.Vector3(x, y, z).applyMatrix4(this.camera.matrixWorldInverse);
          halfFovTangent = Math.max(halfFovTangent, Math.abs(corner.x) / (-corner.z * aspect), Math.abs(corner.y) / -corner.z);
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
    g.setAttribute("position", new THREE.BufferAttribute(data.vertices, 3));
    this.debugLines = new THREE.LineSegments(
      g,
      new THREE.LineBasicMaterial({ color: "#ff32ea", depthTest: false }),
    );
    this.debugLines.renderOrder = 100;
    this.scene.add(this.debugLines);
  }
  dispose() {
    const materials = new Set<THREE.Material>(),
      textures = new Set<THREE.Texture>();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        o.geometry.dispose();
        for (const m of Array.isArray(o.material) ? o.material : [o.material])
          materials.add(m);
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
