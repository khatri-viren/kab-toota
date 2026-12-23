import { join } from "node:path";
import { pathToFileURL } from "node:url";

const source = (path) => import(pathToFileURL(join(process.cwd(), path)));
const { BufferGeometry } = await source("src/core/BufferGeometry.js");
const { Vector3 } = await source("src/math/Vector3.js");

const geometry = new BufferGeometry();
geometry.setFromPoints([new Vector3(1, 0, 0), new Vector3(2, 0, 0), new Vector3(3, 0, 0)]);
try {
  geometry.setFromPoints([new Vector3(7, 0, 0), new Vector3(8, 0, 0)]);
} catch (error) {
  if (!(error instanceof TypeError)) throw error;
  console.error("REPRO_SET_FROM_POINTS_SHRINK");
  process.exit(1);
}
const position = geometry.getAttribute("position");
if (position.getX(0) !== 7 || position.getX(1) !== 8) throw new Error("Points were not stored");
console.log("ok");
