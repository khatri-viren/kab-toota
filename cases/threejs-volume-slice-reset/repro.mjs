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

// Stands in for the browser's 2D canvas.
globalThis.document = {
  createElement: () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      getImageData: (x, y, width, height) => ({
        data: new Uint8ClampedArray(Math.max(1, width * height) * 4),
      }),
      putImageData() {},
      drawImage() {},
    }),
  }),
};
const { Matrix4 } = await import(source("src/Three.js"));
const { Volume } = await import(source("examples/jsm/misc/Volume.js"));

const volume = new Volume(4, 5, 6, "uint8", new Uint8Array(120).buffer);
volume.spacing = [1, 1, 1];
volume.matrix = new Matrix4();
volume.inverseMatrix = new Matrix4();
volume.RASDimensions = [4, 5, 6];
const slice = volume.extractSlice("z", 2);
if (slice.iLength === 0 && slice.jLength === 0) {
  console.error("REPRO_VOLUME_SLICE_RESET");
  process.exit(1);
}
if (!(slice.iLength > 0 && slice.jLength > 0) || typeof slice.sliceAccess !== "function") {
  throw new Error(`Unexpected slice: ${slice.iLength} x ${slice.jLength}`);
}
console.log("ok");
