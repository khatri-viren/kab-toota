import { join } from "node:path";
import { pathToFileURL } from "node:url";

const { ShapePath } = await import(
  pathToFileURL(join(process.cwd(), "src/extras/core/ShapePath.js"))
);

// A letter T drawn as two overlapping bars. Neither bar is a hole in the other.
const path = new ShapePath();
for (const [first, ...rest] of [
  [[39.4, 0], [23.2, 0], [23.2, -67.3], [39.4, -67.3], [39.4, 0]],
  [[62, -59.4], [1, -59.4], [1, -74.9], [62, -74.9], [62, -59.4]],
]) {
  path.moveTo(...first);
  for (const point of rest) path.lineTo(...point);
}
const shapes = path.toShapes(true);
if (shapes.length === 1) {
  console.error("REPRO_SHAPE_PATH_OVERLAP_LOST");
  process.exit(1);
}
if (shapes.length !== 2) throw new Error(`Unexpected number of shapes: ${shapes.length}`);
console.log("ok");
