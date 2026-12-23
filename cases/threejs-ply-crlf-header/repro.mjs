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
const { PLYLoader } = await import(source("examples/jsm/loaders/PLYLoader.js"));

// The same binary file, with either kind of line ending in its text header.
const values = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
const load = (lineEnding) => {
  const header = Buffer.from(
    [
      "ply",
      "format binary_little_endian 1.0",
      "element vertex 3",
      "property float x",
      "property float y",
      "property float z",
      "end_header",
      "",
    ].join(lineEnding),
  );
  const file = Uint8Array.from([...header, ...new Uint8Array(values.buffer)]);
  return [...new PLYLoader().parse(file.buffer).getAttribute("position").array].join();
};

// If Unix line endings fail too, this is some other problem.
if (load("\n") !== values.join()) throw new Error("An ordinary file is misread as well");
let read;
try {
  read = load("\r\n");
} catch (error) {
  if (!(error instanceof RangeError)) throw error;
}
if (read !== values.join()) {
  console.error("REPRO_PLY_CRLF_HEADER");
  process.exit(1);
}
console.log("ok");
