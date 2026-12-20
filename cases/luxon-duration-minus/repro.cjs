// Symptom: subtracting a one-week age from a 14-day warranty produces a fractional week.
// Exit 0: the remaining duration is P1W. Exit 1 with the signature: it is the reported wrong value.
// Other values and runtime errors are unrelated failures and throw distinctly.
const { DateTime, Duration } = require(`${process.cwd()}/src/luxon.js`);

const purchaseDate = DateTime.fromObject({ day: 1, month: 1, year: 2020 }, { zone: "UTC" });
const warranty = Duration.fromObject({ days: 14 }, { conversionAccuracy: "longterm" });
const now = DateTime.fromObject({ day: 8, month: 1, year: 2020 }, { zone: "UTC" });
const age = now.diff(purchaseDate).shiftToAll();
const warrantyLeft = warranty.minus(age).shiftToAll();
const result = warrantyLeft.toString();

if (result === "P1W") {
  console.log("ok");
} else if (result === "P0.651W2DT10H17M45.6S") {
  console.error("REPRO_DURATION_MINUS_INCORRECT");
  process.exit(1);
} else {
  throw new Error(`Unexpected remaining duration: ${result}`);
}
