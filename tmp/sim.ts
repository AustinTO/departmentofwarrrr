/**
 * Pinball physics simulation harness — run with: npx tsx tmp/sim.ts
 * Exercises plunge powers, ramp shots, tunnel warps, and random drops.
 */
import { resetAppropriationsKitCache, kitTableObjects } from '../src/game/pinballKit/index.ts';
import { ProcurementPlanckPhysics } from '../src/game/ProcurementPlanckPhysics.ts';
import { PLAYFIELD_LAYOUT, SHOOTER_LANE } from '../src/game/PinballBoards.ts';

const OY = PLAYFIELD_LAYOUT.originY;

function freshPhysics() {
    resetAppropriationsKitCache();
    return new ProcurementPlanckPhysics(1080, 1920, 'appropriations', kitTableObjects());
}

interface RunResult {
    label: string;
    state: string;
    frames: number;
    events: string[];
    end: { x: number; y: number };
    maxSpeed: number;
    stuck: boolean;
}

function run(label: string, setup: (p: ProcurementPlanckPhysics) => void, maxFrames = 1800): RunResult {
    const p = freshPhysics();
    setup(p);
    const events: string[] = [];
    let frames = 0;
    let maxSpeed = 0;
    let lastX = -1;
    let lastY = -1;
    let stillFrames = 0;
    let stuck = false;
    for (let i = 0; i < maxFrames; i++) {
        p.step(1000 / 60);
        frames = i;
        for (const e of p.consumeEvents()) events.push(`${e.type}${e.id !== undefined ? ':' + e.id : ''}`);
        const v = p.getBallVelocity();
        maxSpeed = Math.max(maxSpeed, Math.hypot(v.x, v.y));
        const b = p.getBall();
        if (Math.hypot(b.x - lastX, b.y - lastY) < 1.5) stillFrames++;
        else stillFrames = 0;
        lastX = b.x;
        lastY = b.y;
        if (stillFrames > 600) {
            stuck = true;
            break;
        }
        if (p.getBallState() === 'drained') break;
    }
    const b = p.getBall();
    return {
        label,
        state: p.getBallState(),
        frames,
        events: [...new Set(events)],
        end: { x: Math.round(b.x), y: Math.round(b.y) },
        maxSpeed: Math.round(maxSpeed),
        stuck
    };
}

function report(r: RunResult) {
    const flag = r.stuck ? ' *** STUCK ***' : '';
    console.log(
        `${r.label.padEnd(28)} ${r.state.padEnd(8)} f=${String(r.frames).padStart(4)} end=(${r.end.x},${r.end.y}) vmax=${r.maxSpeed}${flag}`
    );
    console.log(`    ${r.events.join(' ')}`);
}

console.log('=== PLUNGE SWEEP (full table life, 30s cap) ===');
for (const power of [14, 20, 26, 32, 38, 44, 50, 56, 62, 70]) {
    report(run(`plunge power=${power}`, (p) => p.relaunch(SHOOTER_LANE.launchX, SHOOTER_LANE.launchY, power, 0)));
}

console.log('\n=== PLUNGE WITH AIM ===');
for (const aim of [0.04, 0.08, 0.12]) {
    report(run(`plunge power=46 aim=${aim}`, (p) => p.relaunch(SHOOTER_LANE.launchX, SHOOTER_LANE.launchY, 46, aim)));
}

console.log('\n=== RAMP SHOTS (flipper-tip shot through the mouth sensor) ===');
// Place just below the mouth sensor and fire up-channel.
report(run('left-ramp climb', (p) => {
    p.relaunch(280, OY + 1180, 0, 0);
    p.step(10);
    const b = (p as any).balls[0];
    b.setLinearVelocity({ x: -2, y: -22 });
}));
report(run('right-ramp climb', (p) => {
    p.relaunch(800, OY + 1180, 0, 0);
    p.step(10);
    const b = (p as any).balls[0];
    b.setLinearVelocity({ x: 2, y: -22 });
}));

console.log('\n=== TUNNEL (roll into mid scoop at game 620,1280) ===');
report(run('loop scoop enter', (p) => {
    p.relaunch(540, OY + 700, 0, 0);
    p.step(20);
    const b = (p as any).balls[0];
    b.setTransform({ x: 620 / 48, y: (OY + 900) / 48 }, 0);
    b.setLinearVelocity({ x: 0, y: 6 });
}));

console.log('\n=== RANDOM DROPS (grid over playfield) ===');
let drains = 0;
let playing = 0;
let stuckCount = 0;
for (let gx = 0; gx < 6; gx++) {
    for (let gy = 0; gy < 5; gy++) {
        const x = 140 + gx * 160;
        const y = OY + 200 + gy * 240;
        const r = run(`drop (${x},${y - OY})`, (p) => p.relaunch(x, y, 0, 0), 2400);
        if (r.stuck) {
            stuckCount++;
            report(r);
        } else if (r.state === 'drained') drains++;
        else playing++;
    }
}
console.log(`drops: drained=${drains} still-playing=${playing} stuck=${stuckCount}`);
