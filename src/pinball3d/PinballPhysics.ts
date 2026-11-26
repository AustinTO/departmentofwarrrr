import RAPIER from "@dimforge/rapier3d-compat";
import { Quaternion, Euler, Vector3 } from "three";
import {
  TABLE,
  APPROPRIATIONS_LAYOUT,
  type BoardLayout,
  FLIPPERS,
  flipperVertices,
  type Point,
  type Part,
} from "./table";

export type Side = "left" | "right";
export type PhysicsEvent = {
  type: "hit" | "drain" | "ramp" | "launch" | "save" | "unstuck" | "teleport";
  id: string;
};
const tilt = new Quaternion().setFromEuler(new Euler(TABLE.tilt, 0, 0));
const inverse = tilt.clone().invert();
let initialized: Promise<void> | undefined;
export function worldPoint(p: Point) {
  return new Vector3(...p).applyQuaternion(tilt);
}

type BallTrack = { body: RAPIER.RigidBody; collider: number; cooldown: Map<string, number>; rampArmed: boolean; lastMotionAt: number; teleportLockedUntil: number; launchedAt: number; chestRelease?: { at: number; exit: Point; velocity: Point } };
export class PinballPhysics {
  readonly world: RAPIER.World;
  private tracks: BallTrack[] = [];
  get ball() { return this.tracks[0].body; }
  get activeBallCount() { return this.state === 'playing' ? this.tracks.length : 0; }
  get extraBallPoses() { return this.tracks.slice(1).map(t => ({ position: this.positionOf(t.body), quaternion: this.rotationOf(t.body) })); }
  private readonly queue = new RAPIER.EventQueue(true);
  private readonly colliderIds = new Map<number, Part>();
  private readonly bats = {} as Record<Side, RAPIER.RigidBody>;
  readonly flipperAngles = {
    left: FLIPPERS.left.rest,
    right: FLIPPERS.right.rest,
  };
  private angularSpeed = { left: 0, right: 0 };
  private events: PhysicsEvent[] = [];
  private time = 0;
  private extraSaveUntil = -Infinity;
  private capturedChests = new Set<string>();
  private unstuckSide = -1;
  state: "ready" | "playing" | "drained" = "ready";
  private constructor(readonly layout: BoardLayout = APPROPRIATIONS_LAYOUT) {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.numSolverIterations = 8;
    this.world.integrationParameters.normalizedAllowedLinearError = 0.0001;
    this.world.integrationParameters.normalizedPredictionDistance = 0.0005;
    this.world.maxCcdSubsteps = 4;
    const structure = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setRotation(tilt),
    );
    for (const part of layout.parts) {
      // The lower approval bank is a through-target: it emits from proximity
      // and deliberately has no physics collider to interfere with the shot.
      if (part.id.startsWith("drop-")) continue;
      let desc: RAPIER.ColliderDesc;
      if (part.kind === "box")
        desc = RAPIER.ColliderDesc.cuboid(
          part.size![0] / 2,
          part.size![1] / 2,
          part.size![2] / 2,
        );
      else if (part.kind === "cylinder")
        desc = RAPIER.ColliderDesc.cylinder(part.height! / 2, part.radius!);
      else if (part.kind === "surface")
        desc = RAPIER.ColliderDesc.trimesh(
          new Float32Array(part.vertices!),
          new Uint32Array(part.indices!),
          RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
        );
      else
        desc = RAPIER.ColliderDesc.convexHull(
          new Float32Array(part.vertices!),
        )!;
      if (!desc) throw new Error(`Invalid hull: ${part.id}`);
      desc
        .setTranslation(...part.position)
        .setFriction(part.role === "ramp" ? 0.025 : 0.1)
        .setRestitution(
          part.role === "deck" ||
            part.role === "ramp" ||
            part.id.startsWith("orbit")
            ? 0.1
            : 0.65,
        );
      if (part.rotation)
        desc.setRotation(
          new Quaternion().setFromEuler(new Euler(...part.rotation)),
        );
      if (part.role === "sensor") desc.setSensor(true);
      desc.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
      const col = this.world.createCollider(desc, structure);
      this.colliderIds.set(col.handle, part);
    }
    // Ball height remains free: a physical ceiling prevents unrealistic ejection, like cabinet glass.
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.31, 0.01, 0.61).setTranslation(0, 0.24, 0),
      structure,
    );
    for (const side of ["left", "right"] as Side[]) {
      const f = FLIPPERS[side],
        p = worldPoint(f.pivot);
      const q = tilt
        .clone()
        .multiply(
          new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), f.rest),
        );
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(p.x, p.y, p.z)
          .setRotation(q),
      );
      this.world.createCollider(
        RAPIER.ColliderDesc.convexHull(
          new Float32Array(flipperVertices(f.sign)),
        )!
          .setFriction(0.65)
          .setRestitution(0.45),
        body,
      );
      this.bats[side] = body;
    }
    this.tracks.push(this.createBall(TABLE.spawn));
    this.reset();
  }
  private createBall(position: Point): BallTrack {
    const p = worldPoint(position);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setCcdEnabled(true)
        .setCanSleep(false)
        .setLinearDamping(0.025)
        .setAngularDamping(0.05),
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.ball(TABLE.radius)
        .setMass(TABLE.mass)
        .setFriction(0.12)
        .setRestitution(0.25)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      body,
    );
    return { body, collider: collider.handle, cooldown: new Map(), rampArmed: false, lastMotionAt: this.time, teleportLockedUntil: 0, launchedAt: -Infinity };
  }
  /** Add real dynamic bodies to the same table and flippers. A turn ends only after all drain. */
  extendBallSave(seconds: number) { this.extraSaveUntil = Math.max(this.extraSaveUntil, this.time + seconds); }
  startMultiball(count = 3) {
    if (this.state !== 'playing') return 0;
    while (this.tracks.length < Math.min(3, count)) {
      const side = this.tracks.length === 1 ? -1 : 1;
      const track = this.createBall([side * 0.095, 0.05, 0.30]);
      track.body.setLinvel(worldPoint([side * 0.18, 0.08, -1.6]), true);
      this.tracks.push(track);
    }
    return this.tracks.length;
  }
  static async create(layout: BoardLayout = APPROPRIATIONS_LAYOUT) {
    initialized ??= RAPIER.init();
    await initialized;
    return new PinballPhysics(layout);
  }
  get ballPosition() {
    return this.positionOf(this.ball);
  }
  private positionOf(body: RAPIER.RigidBody) {
    const p = body.translation();
    return new Vector3(p.x, p.y, p.z).applyQuaternion(inverse);
  }
  get ballQuaternion() {
    return this.rotationOf(this.ball);
  }
  private rotationOf(body: RAPIER.RigidBody) {
    const q = body.rotation();
    return inverse.clone().multiply(new Quaternion(q.x, q.y, q.z, q.w));
  }
  get velocity() {
    return this.velocityOf(this.ball);
  }
  private velocityOf(body: RAPIER.RigidBody) {
    const v = body.linvel();
    return new Vector3(v.x, v.y, v.z).applyQuaternion(inverse);
  }
  setBall(position: Point, velocity: Point = [0, 0, 0]) {
    this.ball.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.ball.setTranslation(worldPoint(position), true);
    this.ball.setLinvel(worldPoint(velocity), true);
    this.ball.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.state = "playing";
    this.tracks[0].rampArmed = false;
    this.tracks[0].chestRelease = undefined;
    this.tracks[0].lastMotionAt = this.time;
  }
  reset() {
    for (const track of this.tracks.splice(1)) this.world.removeRigidBody(track.body);
    this.setBall(TABLE.spawn);
    this.ball.setBodyType(RAPIER.RigidBodyType.Fixed, true);
    this.state = "ready";
    this.tracks[0].rampArmed = false;
  }
  launch(power = 0.7) {
    if (this.state !== "ready") return false;
    this.setBall(TABLE.spawn, [
      0,
      0,
      -(2.6 + Math.max(0, Math.min(1, power)) * 1.1),
    ]);
    this.tracks[0].launchedAt = this.time;
    this.events.push({ type: "launch", id: "plunger" });
    return true;
  }
  step(dt: number, input: { left: boolean; right: boolean }, ballSave = true) {
    this.time += dt;
    this.world.timestep = dt;
    for (const side of ["left", "right"] as Side[]) {
      const f = FLIPPERS[side],
        target = input[side] ? f.active : f.rest,
        diff = target - this.flipperAngles[side];
      const desiredSpeed = Math.sign(diff) * (input[side] ? f.pressSpeed : f.returnSpeed);
      const acceleration = input[side] ? f.pressAcceleration : f.returnAcceleration;
      const speedDelta = Math.max(-acceleration * dt, Math.min(acceleration * dt, desiredSpeed - this.angularSpeed[side]));
      this.angularSpeed[side] += speedDelta;
      const delta = this.angularSpeed[side] * dt;
      if (
        Math.abs(delta) >= Math.abs(diff) &&
        Math.sign(delta) === Math.sign(diff)
      ) {
        this.flipperAngles[side] = target;
        this.angularSpeed[side] = 0;
      } else this.flipperAngles[side] += delta;
      this.bats[side].setNextKinematicRotation(
        tilt
          .clone()
          .multiply(
            new Quaternion().setFromAxisAngle(
              new Vector3(0, 1, 0),
              this.flipperAngles[side],
            ),
          ),
      );
    }
    this.world.step(this.queue);
    this.queue.drainCollisionEvents((a, b, started) => {
      if (!started || this.state !== "playing") return;
      const track = this.tracks.find(t => t.collider === a || t.collider === b);
      if (!track || track.chestRelease) return;
      const body = track.body;
      const part = this.colliderIds.get(a) ?? this.colliderIds.get(b);
      if (!part || !["bumper", "target", "sensor", "sling"].includes(part.role)) return;
      const portal = this.layout.teleporters.find((entry) => entry.id === part.id);
      if (portal) {
        if (this.time < track.teleportLockedUntil) return;
        const exit = this.layout.teleporters.find((entry) => entry.id === portal.exitId)!;
        const velocity = this.velocityOf(body);
        body.setTranslation(worldPoint([exit.x, 0.048, exit.z]), true);
        body.setLinvel(
          worldPoint([
            velocity.x * 0.84 + (exit.x > 0 ? -0.16 : 0.16),
            Math.max(velocity.y * 0.35, 0.10),
            Math.min(velocity.z * 0.84, -0.75),
          ]),
          true,
        );
        track.teleportLockedUntil = this.time + 0.45;
        track.lastMotionAt = this.time;
        this.events.push({ type: "teleport", id: portal.id });
        return;
      }
      if (part.id === "contract-award") {
        // The Award scoop is a sensor plus kicker: never leave the ball inside
        // a visual hole without an explicit, playable eject trajectory.
        const award = this.layout.featureTargets.find((feature) => feature.id === "contract-award")!;
        body.setTranslation(worldPoint([award.x + 0.02, 0.075, award.z + 0.10]), true);
        body.setLinvel(worldPoint([0.28, 0.12, 0.95]), true);
        track.lastMotionAt = this.time;
        this.events.push({ type: "hit", id: "contract-award" });
        return;
      }
      if ((track.cooldown.get(part.id) ?? -1) > this.time) return;
      if (part.id.startsWith('war-chest-') && !this.capturedChests.has(part.id)) {
        const chest = this.layout.featureTargets.find(feature => feature.id === part.id)!;
        this.capturedChests.add(part.id);
        track.cooldown.set(part.id, this.time + 1.25);
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        body.setTranslation(worldPoint([chest.x, 0.078, chest.z]), true);
        body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
        track.chestRelease = { at: this.time + .55, exit: [chest.x + (chest.x < 0 ? .065 : -.065), .055, chest.z - .065], velocity: [chest.x < 0 ? .32 : -.32, .08, -1.5] };
        this.events.push({ type: 'hit', id: part.id });
        return;
      }
      track.cooldown.set(part.id, this.time + 0.16);
      this.events.push({ type: "hit", id: part.id });
      if (part.role === "bumper" || part.role === "sling") {
        const p = this.positionOf(body);
        const origin =
          part.role === "bumper"
            ? new Vector3(...part.position)
            : new Vector3(part.id.endsWith("-1") ? -0.2 : 0.2, 0, 0.2);
        const d = p.sub(origin);
        d.y = 0;
        if (part.role === "sling") {
          d.set(part.id.includes("--1") ? 0.22 : -0.22, 0, -0.52)
            .normalize()
            .multiplyScalar(0.13);
        } else d.normalize().multiplyScalar(0.1);
        body.applyImpulse(d.applyQuaternion(tilt), true);
      }
    });
    if (this.state !== "playing") return;
    for (const track of [...this.tracks]) {
      const body = track.body;
      if (track.chestRelease) {
        if (this.time < track.chestRelease.at) continue;
        const release = track.chestRelease;
        track.chestRelease = undefined;
        body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
        body.setTranslation(worldPoint(release.exit), true);
        body.setLinvel(worldPoint(release.velocity), true);
        track.lastMotionAt = this.time;
      }
      const p = this.positionOf(body);
      for (const feature of this.layout.featureTargets) {
        if (feature.kind !== "drop") continue;
        if (p.distanceTo(new Vector3(feature.x, 0.02, feature.z)) < 0.032 && (track.cooldown.get(feature.id) ?? -1) <= this.time) {
          track.cooldown.set(feature.id, this.time + 0.28);
          this.events.push({ type: "hit", id: feature.id });
        }
      }
      if (p.x < -0.15 && p.z < -0.02 && p.z > -0.18 && p.y > 0.026)
        track.rampArmed = true;
      if (track.rampArmed && p.x > 0.1 && p.z > -0.16 && p.y > 0.075) {
        this.events.push({ type: "ramp", id: "supplemental" });
        track.rampArmed = false;
      }
      const v = body.linvel(),
        speed = Math.hypot(v.x, v.y, v.z);
      if (speed > 0.085) track.lastMotionAt = this.time;
      if (speed > 8)
        body.setLinvel(
          { x: (v.x * 8) / speed, y: (v.y * 8) / speed, z: (v.z * 8) / speed },
          true,
        );
      if (p.x > 0.232 && p.z < 0.27 && p.z > -0.38 && v.z > 0) {
        body.setTranslation({ x: 0.205, y: p.y, z: p.z }, true);
        body.setLinvel({ x: -0.35, y: Math.max(v.y, 0.02), z: -0.65 }, true);
        track.lastMotionAt = this.time;
      }
      if (this.time - track.lastMotionAt > 2.4 && p.z < 0.58) {
        this.unstuckSide *= -1;
        body.applyImpulse(
          new Vector3(this.unstuckSide * 0.025, 0.008, -0.16).applyQuaternion(tilt),
          true,
        );
        track.lastMotionAt = this.time;
        this.events.push({ type: "unstuck", id: "marshal-nudge" });
      }
      if (p.z > 0.61 || p.y < -0.1 || Math.abs(p.x) > 0.4) {
        if (this.tracks.length > 1) {
          this.tracks.splice(this.tracks.indexOf(track), 1);
          this.world.removeRigidBody(body);
          continue;
        }
        if (ballSave && (this.time - track.launchedAt < 8 || this.time < this.extraSaveUntil)) {
          this.reset();
          this.events.push({ type: "save", id: "ball-save" });
        } else {
          this.state = "drained";
          body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
          this.events.push({ type: "drain", id: "drain" });
        }
      }

    }
  }
  drainEvents() {
    const result = this.events;
    this.events = [];
    return result;
  }
  dispose() {
    this.queue.free();
    this.world.free();
  }
}
