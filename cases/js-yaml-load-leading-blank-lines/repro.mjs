// Symptom: load() drops the blank lines at the start of a literal block scalar.
// Expected: they are part of the value, one line break each.
// Exit 0: correct. Exit 1 with the signature: the value starts at the first non-blank line.
// Anything else throws, so it is reported as an unrelated failure.
import { createRequire } from "node:module";

const yaml = createRequire(`${process.cwd()}/`)("./index.js");

// Control: blank lines elsewhere in the block must be kept, or this is some other problem.
const control = yaml.load("text: |-\n  Hello\n\n\n  world\n").text;
if (control !== "Hello\n\n\nworld") {
  throw new Error(`Control loaded as ${JSON.stringify(control)}`);
}

const { text } = yaml.load("text: |-\n\n\n  Hello\n  world\n");
if (text === "Hello\nworld") {
  console.error("REPRO_LEADING_BLANK_LINES_DROPPED");
  process.exit(1);
}
if (text !== "\n\nHello\nworld") throw new Error(`Unexpected value: ${JSON.stringify(text)}`);
console.log("ok");
