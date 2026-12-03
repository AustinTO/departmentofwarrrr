import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { fitPlayfieldCamera, playfieldFrameCorners } from "./playfieldCamera";

describe("responsive pinball framing", () => {
  it.each([[320, 480], [375, 600], [390, 700], [430, 760], [640, 800], [640, 400]])(
    "fits and centers the entire playfield at %i × %i",
    (width, height) => {
      const camera = new THREE.PerspectiveCamera(28, 9 / 16, 0.01, 10);
      const portrait = width <= 640 && height > width;
      camera.position.set(0, portrait ? 2.36 : 2.15, portrait ? 0.40 : 1.06);
      camera.lookAt(0, 0.025, 0.015);
      fitPlayfieldCamera(camera, width, height);
      const points = playfieldFrameCorners().map(p => p.project(camera));
      const xs = points.map(p => p.x), ys = points.map(p => p.y);
      for (const p of points) {
        expect(Math.abs(p.x)).toBeLessThan(1);
        expect(Math.abs(p.y)).toBeLessThan(1);
      }
      expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(0, 5);
      expect(Math.min(...ys) + Math.max(...ys)).toBeCloseTo(0, 5);
      expect(Math.max(Math.max(...xs), Math.max(...ys))).toBeGreaterThan(0.95);
    },
  );
});
