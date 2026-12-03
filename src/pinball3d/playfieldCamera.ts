import * as THREE from "three";
import { TABLE } from "./table";

/** Bounds of the tilted playable table, including rails and the fully pulled plunger. */
export function playfieldFrameCorners() {
  const corners: THREE.Vector3[] = [];
  for (const x of [-TABLE.width / 2 - 0.018, TABLE.width / 2 + 0.018]) {
    for (const y of [-0.07, 0.12]) {
      for (const z of [-TABLE.length / 2 - 0.035, TABLE.length / 2 + 0.035]) {
        corners.push(new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(1, 0, 0), TABLE.tilt));
      }
    }
  }
  return corners;
}

/** Fit the projected table, not a symmetric box around the camera's aim point.
 * This keeps the complete playing surface visible while minimizing dead space. */
export function fitPlayfieldCamera(camera: THREE.PerspectiveCamera, width: number, height: number) {
  if (width <= 0 || height <= 0) return;
  const aspect = width / height;
  camera.clearViewOffset();
  camera.aspect = aspect;
  camera.updateMatrixWorld(true);
  const projected = playfieldFrameCorners().map(point => {
    point.applyMatrix4(camera.matrixWorldInverse);
    return { x: point.x / -point.z, y: point.y / -point.z };
  });
  const minX = Math.min(...projected.map(p => p.x));
  const maxX = Math.max(...projected.map(p => p.x));
  const minY = Math.min(...projected.map(p => p.y));
  const maxY = Math.max(...projected.map(p => p.y));
  // Retain a small margin for nudge/shake and plunger interaction.
  const halfY = Math.max((maxY - minY) / 2, (maxX - minX) / (2 * aspect)) * 1.04;
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfY));
  const halfX = halfY * aspect;
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  camera.setViewOffset(width, height, centerX / (2 * halfX) * width, -centerY / (2 * halfY) * height, width, height);
  camera.updateProjectionMatrix();
}
