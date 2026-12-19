// Symptom: a function section inside a partial receives the wrong text when the partial's tag is
// indented in the parent template.
// Expected: the function receives the section's own source text.
// Exit 0: correct. Exit 1 with the signature: the function receives some other slice of text.
// Anything else throws, so it is reported as an unrelated failure.
import { createRequire } from "node:module";

const mustache = createRequire(`${process.cwd()}/`)("./mustache.js");

function sectionText(template) {
  const received = [];
  const view = { wrap: () => (text) => (received.push(text), text) };
  mustache.render(template, view, { item: "<p>\n{{#wrap}}hello world{{/wrap}}\n</p>\n" });
  if (received.length !== 1 || typeof received[0] !== "string") {
    throw new Error(`Function section called unexpectedly: ${JSON.stringify(received)}`);
  }
  return received[0];
}

// Control: without indentation the text must be right, or this is some other problem.
const control = sectionText("{{>item}}\n");
if (control !== "hello world") {
  throw new Error(`Control received ${JSON.stringify(control)}`);
}

const actual = sectionText("<div>\n    {{>item}}\n</div>\n");
if (actual !== "hello world") {
  console.error("REPRO_PARTIAL_SECTION_WRONG_TEXT");
  console.error(`received ${JSON.stringify(actual)}`);
  process.exit(1);
}
console.log("ok");
