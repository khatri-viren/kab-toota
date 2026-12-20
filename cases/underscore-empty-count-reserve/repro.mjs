// Symptom: _.first() and _.last() return undefined, not an empty array, when given an
// explicit count and an empty array.
// Expected: an empty array.
// Exit 0: correct. Exit 1 with the signature: every fixed-count call on an empty array
// returned undefined. Any other outcome throws with a different message.
import { createRequire } from "node:module";

const _ = createRequire(`${process.cwd()}/`)("./underscore.js");

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Preconditions that hold whether or not the symptom is present.
if (typeof _.first !== "function" || typeof _.last !== "function") {
  throw new Error("_.first or _.last is missing");
}
if (!same(_.first([1, 2, 3], 2), [1, 2]) || !same(_.last([1, 2, 3], 2), [2, 3])) {
  throw new Error("Fixed-count _.first/_.last on a non-empty array is wrong");
}
if (_.first([]) !== undefined || _.last([]) !== undefined) {
  throw new Error("_.first/_.last without a count on an empty array did not return undefined");
}

const outcomes = [];
for (const name of ["first", "last"]) {
  for (const count of [1, 3, 10]) {
    const result = _[name]([], count);
    if (result === undefined) {
      outcomes.push("undefined");
    } else if (Array.isArray(result) && result.length === 0) {
      outcomes.push("empty");
    } else {
      throw new Error(`Unexpected _.${name}([], ${count}) result: ${JSON.stringify(result)}`);
    }
  }
}

if (outcomes.every((outcome) => outcome === "undefined")) {
  console.error("REPRO_EMPTY_COUNT_UNDEFINED");
  process.exit(1);
}
if (outcomes.some((outcome) => outcome === "undefined")) {
  throw new Error(`Mixed fixed-count results on an empty array: ${outcomes.join(",")}`);
}
console.log("ok");
