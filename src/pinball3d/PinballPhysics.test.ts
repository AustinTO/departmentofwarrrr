// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { PinballPhysics, worldPoint } from "./PinballPhysics";
import { TABLE, resolveBoardLayout } from "./table";
import { PINBALL_BOARD_ORDER } from "../game/PinballBoards";

let physics: PinballPhysics | undefined;
afterEach(() => physics?.dispose());
const idle = { left: false, right: false };
async function create(layout = resolveBoardLayout()) {
  physics = await PinballPhysics.create(layout);
  return physics;
}
describe("real Rapier playability", () => {
  it.each(PINBALL_BOARD_ORDER)("scores only the lit bank target on the first upfield bank shot on %s", async board => {
    const layout = resolveBoardLayout(board);
    const p = await create(layout);
    for (const correct of [true, false]) {
      p.reset();
      p.launch();
      const target = layout.featureTargets.find(f => f.kind === "drop" && (f.id === p.skillTarget) === correct)!;
      const feed = (x: number, z: number, vz: number) => {
        p.ball.setTranslation(worldPoint([x, 0.019, z]), true);
        p.ball.setLinvel(worldPoint([0, 0, vz]), true);
        p.step(1 / 120, idle, false);
      };
      feed(target.x, target.z - 0.01, 0.5);
      expect(p.drainEvents().some(e => e.type === "skill-shot")).toBe(false);
      for (let i = 0; i < 40; i++) feed(target.x, target.z, 0);
      expect(p.drainEvents().filter(e => e.id === target.id)).toHaveLength(0);
      feed(0.08, 0.38, 0.2);
      feed(target.x, target.z + 0.01, -0.5);
      expect(p.drainEvents().filter(e => e.type === "skill-shot")).toHaveLength(correct ? 1 : 0);
      expect(p.skillTarget).toBeUndefined();
    }
    p.reset();
    p.launch(0.7, false);
    expect(p.skillTarget).toBeUndefined();
  });

  it.each(PINBALL_BOARD_ORDER)("kicks a center feed back once per launch on %s", async (board) => {
    const p = await create(resolveBoardLayout(board));
    const feedCenter = () => {
      p.ball.setTranslation(worldPoint([0, 0.018, 0.30]), true);
      p.ball.setLinvel(worldPoint([0, 0, 1]), true);
    };
    for (const direction of [-1, 1]) {
      expect(p.launchPostRaised).toBe(false);
      p.launch();
      expect(p.launchPostRaised).toBe(true);
      feedCenter();
      for (let i = 0; i < 60 && p.launchPostRaised; i++) p.step(1 / 120, idle, false);
      expect(p.drainEvents().filter(e => e.type === "kickback")).toHaveLength(1);
      expect(p.velocity.z).toBeLessThan(-0.4);
      expect(Math.sign(p.velocity.x)).toBe(direction);
      expect(p.launchPostRaised).toBe(false);
      feedCenter();
      for (let i = 0; i < 120 && p.state === "playing"; i++) p.step(1 / 120, idle, false);
      expect(p.state).toBe("drained");
      p.reset();
    }
  });

  it.each(PINBALL_BOARD_ORDER)("gives each %s plunge a playable return or kickback before draining", async (board) => {
    for (const power of [0, 0.2, 0.35, 0.5, 0.7, 0.85, 1]) {
      const p = await create(resolveBoardLayout(board));
      p.launch(power);
      let minZ = 1;
      let playableReturn = false;
      for (let i = 0; i < 2400 && p.state === "playing"; i++) {
        p.step(1 / 120, idle, false);
        const { x, y, z } = p.ballPosition;
        minZ = Math.min(minZ, z);
        const overFlipper = Math.abs(x) >= 0.035 && Math.abs(x) <= 0.14 &&
          z >= 0.36 && z <= 0.43 && y < 0.05;
        playableReturn ||= overFlipper || !p.launchPostRaised;
        if (playableReturn && minZ < -0.42) break;
      }
      expect(playableReturn || p.state === "playing", `${board}, launch power ${power}`).toBe(true);
      expect(minZ, `${board}, launch power ${power}`).toBeLessThan(-0.42);
      p.dispose();
      physics = undefined;
    }
  });

  it.each(PINBALL_BOARD_ORDER)("keeps both flippers and the ramp playable on %s", async (board) => {
    const layout = resolveBoardLayout(board);
    for (const side of ["left", "right"] as const) {
      const p = await create(layout);
      const sign = side === "left" ? 1 : -1;
      p.setBall([-sign * 0.072, 0.018, 0.409], [0, 0, 0.25]);
      let minVz = 0;
      for (let i = 0; i < 24; i++) {
        p.step(1 / 120, { left: side === "left", right: side === "right" }, false);
        minVz = Math.min(minVz, p.velocity.z);
      }
      expect(minVz, `${board} ${side} flipper`).toBeLessThan(-0.8);
      p.dispose();
      physics = undefined;
    }

    const p = await create(layout);
    p.setBall([-0.185, 0.015, 0.135], [-0.12, 0, -2.8]);
    let maxY = 0;
    let rampCompleted = false;
    for (let i = 0; i < 400; i++) {
      p.step(1 / 120, idle, false);
      maxY = Math.max(maxY, p.ballPosition.y);
      rampCompleted ||= p.drainEvents().some((event) => event.type === "ramp");
      if (p.state !== "playing") break;
    }
    expect(maxY, `${board} ramp elevation`).toBeGreaterThan(0.12);
    expect(rampCompleted, `${board} ramp completion`).toBe(true);
  });

  it.each(PINBALL_BOARD_ORDER)("keeps repeated feeds finite and contained on %s", async (board) => {
    const p = await create(resolveBoardLayout(board));
    for (const [position, velocity] of [
      [[-0.18, 0.02, 0.12], [-0.1, 0, -2.4]],
      [[0, 0.04, -0.46], [0.2, 0.1, 0.8]],
      [[0.25, 0.02, 0.35], [-1.2, 0, -1.1]],
      [[-0.27, 0.02, 0], [0, 0, -0.8]],
    ] as const) {
      p.setBall(position, velocity);
      for (let i = 0; i < 60 && p.state === "playing"; i++) {
        p.step(1 / 120, idle, false);
        const { x, y, z } = p.ballPosition;
        expect([x, y, z].every(Number.isFinite), `${board} finite feed state`).toBe(true);
        expect(Math.abs(x), `${board} contained x`).toBeLessThan(0.4);
        // A drained ball can cross the drain plane by a few centimeters on
        // the step that emits the event; it must still remain finite/bounded.
        expect(y, `${board} bounded y`).toBeGreaterThan(-0.2);
        expect(z, `${board} contained z`).toBeLessThan(0.62);
      }
    }
  });

  it("supports a falling ball on the inclined deck instead of draining through it", async () => {
    const p = await create();
    p.setBall([0, 0.08, 0.18]);
    for (let i = 0; i < 40; i++) p.step(1 / 120, idle, false);
    expect(p.ballPosition.y).toBeGreaterThan(0.01);
    expect(p.ballPosition.y).toBeLessThan(0.022);
    expect(p.state).toBe("playing");
  });
  it("holds the ball until launch and rejects a second launch during play", async () => {
    const p = await create();
    for (let i = 0; i < 300; i++) p.step(1 / 120, idle);
    expect(p.ballPosition.z).toBeCloseTo(TABLE.spawn[2], 4);
    expect(p.launch(0.7)).toBe(true);
    expect(p.launch(0.7)).toBe(false);
  });
  it.each([0, 0.2, 0.35, 0.5, 0.7, 0.85, 1])(
    "launch power %s clears the full shooter exit",
    async (power) => {
      const p = await create();
      p.launch(power);
      let minZ = 1,
        minX = 1;
      for (let i = 0; i < 600 && p.state === "playing"; i++) {
        p.step(1 / 120, idle, false);
        minZ = Math.min(minZ, p.ballPosition.z);
        minX = Math.min(minX, p.ballPosition.x);
      }
      expect(minZ).toBeLessThan(-0.42);
      expect(minX).toBeLessThan(0.18);
    },
  );
  it("contains a fast shot at each side wall", async () => {
    const p = await create();
    for (const sign of [-1, 1]) {
      p.setBall([sign * 0.26, 0.018, -0.2], [sign * 6, 0, 0]);
      for (let i = 0; i < 12; i++) p.step(1 / 120, idle, false);
      expect(Math.abs(p.ballPosition.x)).toBeLessThan(0.3);
      expect(p.state).toBe("playing");
    }
  });
  it.each(["left", "right"] as const)(
    "%s flipper sends a fed ball upfield from its outer pivot",
    async (side) => {
      const p = await create();
      const sign = side === "left" ? 1 : -1;
      p.setBall([-sign * 0.072, 0.018, 0.409], [0, 0, 0.25]);
      let minV = 0;
      for (let i = 0; i < 24; i++) {
        p.step(
          1 / 120,
          { left: side === "left", right: side === "right" },
          false,
        );
        minV = Math.min(minV, p.velocity.z);
      }
      expect(minV).toBeLessThan(-0.8);
    },
  );
  it("presses a flipper quickly and returns with a softer spring profile", async () => {
    const p = await create();
    const rest = p.flipperAngles.left;
    for (let i = 0; i < 8; i++) p.step(1 / 120, { left: true, right: false }, false);
    const pressed = p.flipperAngles.left;
    expect(pressed - rest).toBeGreaterThan(0.18);
    for (let i = 0; i < 12; i++) p.step(1 / 120, idle, false);
    expect(p.flipperAngles.left).toBeLessThan(pressed - 0.05);
    expect(p.flipperAngles.left).toBeGreaterThan(rest - 0.02);
  });
  it("rolls up the elevated ramp and reaches the exit without path-following", async () => {
    const p = await create();
    p.setBall([-0.185, 0.015, 0.135], [-0.12, 0, -2.8]);
    let maxY = 0,
      complete = false;
    for (let i = 0; i < 400; i++) {
      p.step(1 / 120, idle, false);
      maxY = Math.max(maxY, p.ballPosition.y);
      complete ||= p.drainEvents().some((e) => e.type === "ramp");
      if (p.state !== "playing") break;
    }
    expect(maxY).toBeGreaterThan(0.12);
    expect(complete).toBe(true);
  });
  it("transfers through classified portals once without an immediate return loop", async () => {
    const p = await create();
    p.setBall([-0.27, 0.020, 0], [0, 0, -0.8]);
    let transfers = 0;
    let exitX = -1;
    for (let i = 0; i < 70; i++) {
      p.step(1 / 120, idle, false);
      const events = p.drainEvents();
      if (events.some((event) => event.type === "teleport")) exitX = p.ballPosition.x;
      transfers += events.filter((event) => event.type === "teleport").length;
    }
    expect(transfers).toBe(1);
    expect(exitX).toBeGreaterThan(0.08);
  });
  it("lets the Bid/Review/Approve sensors pass the ball through without a bounce", async () => {
    const p = await create();
    p.setBall([-0.052, 0.055, 0.165], [0, 0, -0.8]);
    for (let i = 0; i < 12; i++) p.step(1 / 120, idle, false);
    expect(p.velocity.z).toBeLessThan(-0.2);
    expect(p.ballPosition.z).toBeLessThan(0.15);
  });
  it("ejects the Award scoop instead of swallowing the ball", async () => {
    const p = await create();
    p.setBall([0, 0.040, -0.500], [0, 0, -0.4]);
    for (let i = 0; i < 18; i++) p.step(1 / 120, idle, false);
    expect(p.state).toBe("playing");
    expect(p.ballPosition.z).toBeGreaterThan(-0.48);
    expect(p.drainEvents().some((event) => event.id === "contract-award")).toBe(true);
  });
  it.each(PINBALL_BOARD_ORDER)("emits one drain and cannot score while parked on %s", async (board) => {
    const p = await create(resolveBoardLayout(board));
    p.setBall([0, 0.018, 0.59], [0, 0, 1]);
    for (let i = 0; i < 100; i++) p.step(1 / 120, idle, false);
    expect(p.drainEvents().filter((e) => e.type === "drain")).toHaveLength(1);
    p.reset();
    for (let i = 0; i < 100; i++) p.step(1 / 120, idle, false);
    expect(p.drainEvents()).toEqual([]);
  });
});
