import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const source = (path) => import(pathToFileURL(join(root, path)));
const [
  { BufferGeometry },
  { Float32BufferAttribute },
  { LineBasicMaterial },
  { LineSegments },
  { Raycaster },
  { Vector3 },
] = await Promise.all([
  source("src/core/BufferGeometry.js"),
  source("src/core/BufferAttribute.js"),
  source("src/materials/LineBasicMaterial.js"),
  source("src/objects/LineSegments.js"),
  source("src/core/Raycaster.js"),
  source("src/math/Vector3.js"),
]);

const geometry = new BufferGeometry();
geometry.setAttribute("position", new Float32BufferAttribute([
  -3, 0, 0,
  -2, 0, 0,
   2, 0, 0,
   3, 0, 0,
], 3));
geometry.setIndex([0, 1, 3, 2]);
const segments = new LineSegments(geometry, new LineBasicMaterial());
const raycaster = new Raycaster(new Vector3(2.5, 1, 0), new Vector3(0, -1, 0));
raycaster.params.Line.threshold = 0.01;

const hits = raycaster.intersectObject(segments);
if (hits.length !== 1) throw new Error(`Expected one segment hit; got ${hits.length}`);
if (hits[0].index === 3) {
  console.error("REPRO_LINESEGMENT_RAYCAST_INDEX");
  process.exit(1);
}
if (hits[0].index !== 2) throw new Error(`Unexpected hit index: ${hits[0].index}`);
console.log("ok");
