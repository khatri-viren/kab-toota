import { join } from "node:path";
import { pathToFileURL } from "node:url";

const source = (path) => import(pathToFileURL(join(process.cwd(), path)));
const cones = await source("src/geometries/ConeGeometry.js");
const { Vector3 } = await source("src/math/Vector3.js");
const Cone = cones.ConeBufferGeometry ?? cones.ConeGeometry;

// 32 segments around, 3 rows high, no base: 32 triangles at the tip and 64 in each other row.
const geometry = new Cone(1, 1, 32, 3, true);
const position = geometry.getAttribute("position");
const index = geometry.getIndex();
let visible = 0;
for (let i = 0; i < index.count; i += 3) {
  const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(position, index.getX(i + k)));
  if (b.sub(a).cross(c.sub(a)).length() > 1e-9) visible++;
}
if (visible < 160 && visible > 0 && visible % 32 === 0) {
  console.error("REPRO_CONE_SIDES_MISSING");
  process.exit(1);
}
if (visible !== 160) throw new Error(`Unexpected number of side triangles: ${visible}`);
console.log("ok");
