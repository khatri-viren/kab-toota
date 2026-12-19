// Symptom: _.shuffle() stops shuffling when it is given a string.
// Expected: an array holding the string's characters in random order.
// Exit 0: correct. Exit 1 with the signature: the string comes back as it went in.
// Anything else throws, so it is reported as an unrelated failure.
import { createRequire } from "node:module";

const _ = createRequire(`${process.cwd()}/`)("./underscore.js");

const input = "abcdefghijklmnopqrstuvwxyz";
const results = Array.from({ length: 5 }, () => _.shuffle(input));

// 26 characters: five unchanged results in a row cannot happen by chance.
if (results.every((result) => result === input)) {
  console.error("REPRO_SHUFFLE_STRING_UNCHANGED");
  process.exit(1);
}
for (const result of results) {
  if (!Array.isArray(result) || [...result].sort().join("") !== input) {
    throw new Error(`Unexpected shuffle result: ${JSON.stringify(result)}`);
  }
}
if (results.every((result) => result.join("") === input)) {
  throw new Error("Shuffle returned an array, but never changed the order");
}
console.log("ok");
