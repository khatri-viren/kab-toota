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

// A triangle that turns 90 degrees around X. Only that axis has a curve. Indented with tabs.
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
	}
	Model: 200, "Model::Tri", "Mesh" {
		Version: 232
	}
	AnimationStack: 300, "AnimStack::Turn", "" {
		Version: 100
	}
	AnimationLayer: 301, "AnimLayer::Base", "" {
		Version: 100
	}
	AnimationCurveNode: 302, "AnimCurveNode::R", "" {
		Version: 100
	}
	AnimationCurve: 303, "AnimCurve::", "" {
		Default: 0
		KeyVer: 4008
		KeyTime: *2 {
			a: 0,46186158000
		}
		KeyValueFloat: *2 {
			a: 0,90
		}
	}
}
Connections:  {
	C: "OO",200,0
	C: "OO",100,200
	C: "OO",301,300
	C: "OO",302,301
	C: "OP",302,200, "Lcl Rotation"
	C: "OP",303,302, "d|X"
}
`;
const bytes = new TextEncoder().encode(file);
let scene;
try {
  scene = new FBXLoader().parse(bytes.buffer, "");
} catch (error) {
  if (!/no keyframes in track/.test(error?.message)) throw error;
  console.error("REPRO_FBX_SINGLE_AXIS_ROTATION");
  process.exit(1);
}
if (scene.animations.length !== 1) throw new Error("The animation is missing");
console.log("ok");
