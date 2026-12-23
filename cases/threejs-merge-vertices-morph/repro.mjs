import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Add-ons import the built library. Point them at this commit's sources instead.
const source = (path) => pathToFileURL(join(process.cwd(), path)).href;
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "three" || specifier.endsWith("/build/three.module.js")
      ? { url: source("src/Three.js"), shortCircuit: true }
      : next(specifier, context),
});
const { BufferAttribute, BufferGeometry } = await import(source("src/Three.js"));
const utils = await import(source("examples/jsm/utils/BufferGeometryUtils.js"));
const { mergeVertices } = utils.BufferGeometryUtils ?? utils;

// Two triangles of a square, with a morph target that turns it into a diamond.
const attribute = (values) => new BufferAttribute(new Float32Array(values), 3);
const geometry = new BufferGeometry();
geometry.setAttribute(
  "position",
  attribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]),
);
geometry.morphAttributes.position = [
  attribute([0, -1, 0, 1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 1, 0, -1, 0, 0]),
];
let merged;
try {
  merged = mergeVertices(geometry);
} catch (error) {
  if (!(error instanceof TypeError)) throw error;
  console.error("REPRO_MERGE_VERTICES_MORPH");
  process.exit(1);
}
const morph = merged.morphAttributes.position[0];
if (merged.getAttribute("position").count !== 4 || morph.count !== 4) {
  throw new Error(`Unexpected vertex counts: ${merged.getAttribute("position").count}, ${morph.count}`);
}
console.log("ok");
