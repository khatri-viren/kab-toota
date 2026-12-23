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

// Byte colours marked as normalized must keep their stored bytes when vertices are merged.
const bytes = [255, 128, 64, 10, 20, 30, 200, 100, 50];
const geometry = new BufferGeometry();
geometry.setAttribute(
  "position",
  new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
);
geometry.setAttribute("color", new BufferAttribute(new Uint8Array(bytes), 3, true));
const stored = [...mergeVertices(geometry).getAttribute("color").array].slice(0, bytes.length);
if (stored.every((value) => value <= 1)) {
  console.error("REPRO_MERGE_VERTICES_NORMALIZED");
  process.exit(1);
}
if (stored.join() !== bytes.join()) throw new Error(`Unexpected colours: ${stored.join()}`);
console.log("ok");
