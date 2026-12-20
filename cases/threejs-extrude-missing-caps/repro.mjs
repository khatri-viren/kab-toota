import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const [{ Shape }, { ExtrudeGeometry }] = await Promise.all([
  import(pathToFileURL(join(root, "src/extras/core/Shape.js"))),
  import(pathToFileURL(join(root, "src/geometries/ExtrudeGeometry.js"))),
]);

const shape = new Shape();
shape.moveTo(0.25, 0);
shape.lineTo(1.75, 0);
shape.quadraticCurveTo(2, 0, 2, 0.25);
shape.lineTo(2, 1.75);
shape.quadraticCurveTo(2, 2, 1.75, 2);
shape.lineTo(0.25, 2);
shape.quadraticCurveTo(0, 2, 0, 1.75);
shape.lineTo(0, 0.25);
shape.quadraticCurveTo(0, 0, 0.25, 0);

const geometry = new ExtrudeGeometry(shape, {
  depth: 3,
  bevelEnabled: false,
  curveSegments: 4,
});
const position = geometry.getAttribute("position");
const index = geometry.getIndex();
const vertexCount = index ? index.count : position.count;
let bottomCaps = 0;
let topCaps = 0;
for (let triangle = 0; triangle < vertexCount; triangle += 3) {
  const ids = index
    ? [index.getX(triangle), index.getX(triangle + 1), index.getX(triangle + 2)]
    : [triangle, triangle + 1, triangle + 2];
  const z = ids.map((id) => position.getZ(id));
  if (z.every((value) => Math.abs(value) < 1e-6)) bottomCaps++;
  if (z.every((value) => Math.abs(value - 3) < 1e-6)) topCaps++;
}
if (bottomCaps === 0 || topCaps === 0) {
  console.error("REPRO_EXTRUDE_CAPS_MISSING");
  process.exit(1);
}
if (!position.count || bottomCaps !== topCaps) {
  throw new Error(`Unexpected cap geometry: bottom=${bottomCaps} top=${topCaps}`);
}
console.log("ok");
