import { join } from "node:path";
import { pathToFileURL } from "node:url";

const source = (path) => import(pathToFileURL(join(process.cwd(), path)));
const circles = await source("src/geometries/CircleGeometry.js");
const { EdgesGeometry } = await source("src/geometries/EdgesGeometry.js");
const Circle = circles.CircleBufferGeometry ?? circles.CircleGeometry;

// The outline of a flat 16-sided disc is its 16 outer edges and nothing else.
const position = new EdgesGeometry(new Circle(0.4, 16)).getAttribute("position");
const lines = position.count / 2;
if (lines === 17 || lines === 18) {
  console.error("REPRO_EDGES_EXTRA_LINE");
  process.exit(1);
}
if (lines !== 16) throw new Error(`Unexpected number of edges: ${lines}`);
console.log("ok");
