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
const { FBXLoader } = await import(source("examples/jsm/loaders/FBXLoader.js"));

// One triangle with a red, a green and a blue corner. The format is indented with tabs.
const file = `; FBX 7.4.0 project file
FBXHeaderExtension:  {
	FBXVersion: 7400
}
Objects:  {
	Geometry: 100, "Geometry::Tri", "Mesh" {
		Vertices: *9 {
			a: 0,0,0,1,0,0,0,1,0
		}
		PolygonVertexIndex: *3 {
			a: 0,1,-3
		}
		LayerElementColor: 0 {
			Version: 101
			Name: "Col"
			MappingInformationType: "ByPolygonVertex"
			ReferenceInformationType: "IndexToDirect"
			Colors: *12 {
				a: 1,0,0,1,0,1,0,1,0,0,1,1
			}
			ColorIndex: *3 {
				a: 0,1,2
			}
		}
	}
	Model: 200, "Model::Tri", "Mesh" {
		Version: 232
	}
}
Connections:  {
	C: "OO",200,0
	C: "OO",100,200
}
`;
const bytes = new TextEncoder().encode(file);
const mesh = new FBXLoader().parse(bytes.buffer, "").getObjectByProperty("isMesh", true);
if (mesh?.geometry.getAttribute("position")?.count !== 3) throw new Error("The triangle is missing");
const color = mesh.geometry.getAttribute("color");
if (!color) {
  console.error("REPRO_FBX_VERTEX_COLORS_MISSING");
  process.exit(1);
}
if (color.count !== 3 || color.getX(0) !== 1 || color.getY(1) !== 1 || color.getZ(2) !== 1) {
  throw new Error("Unexpected vertex colours");
}
console.log("ok");
