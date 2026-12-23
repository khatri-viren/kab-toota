import { join } from "node:path";
import { pathToFileURL } from "node:url";

const source = (path) => import(pathToFileURL(join(process.cwd(), path)));

// Stands in for the browser's image decoder.
class ImageBitmap {
  close() {}
}
globalThis.ImageBitmap = ImageBitmap;
globalThis.createImageBitmap = async () => new ImageBitmap();

const { Cache } = await source("src/loaders/Cache.js");
const { ImageBitmapLoader } = await source("src/loaders/ImageBitmapLoader.js");

// Two requests for one image at the same time must both get the image.
Cache.enabled = true;
const url = "data:image/png;base64,AAAA";
const load = () =>
  new Promise((resolve, reject) => new ImageBitmapLoader().load(url, resolve, undefined, reject));
const [first, second] = await Promise.all([load(), load()]);
if (!(first instanceof ImageBitmap)) throw new Error("The first request got no image");
if (second === undefined) {
  console.error("REPRO_IMAGE_BITMAP_CACHE_UNDEFINED");
  process.exit(1);
}
if (!(second instanceof ImageBitmap)) throw new Error("The second request got something else");
console.log("ok");
