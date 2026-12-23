import { join } from "node:path";
import { pathToFileURL } from "node:url";

const source = (path) => import(pathToFileURL(join(process.cwd(), path)));
const { BatchedMesh } = await source("src/objects/BatchedMesh.js");
const { MeshBasicMaterial } = await source("src/materials/MeshBasicMaterial.js");

const mesh = new BatchedMesh(1, 3, 3, new MeshBasicMaterial());
let json;
try {
  json = JSON.parse(JSON.stringify(mesh));
} catch (error) {
  if (!(error instanceof TypeError)) throw error;
  console.error("REPRO_BATCHED_MESH_JSON");
  process.exit(1);
}
if (json.object?.type !== "BatchedMesh") throw new Error(`Unexpected type: ${json.object?.type}`);
console.log("ok");
