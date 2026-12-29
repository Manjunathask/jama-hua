import assert from "node:assert/strict";
import { test } from "node:test";
import { amountIn, amountSaid } from "../../public/first/words.js";

const heard = [
  ["6,40,000", 640000], ["It was 6 lakh 40 thousand", 640000], ["6.4 lakh", 640000], ["about 52,000 rupees", 52000], ["52000.", 52000],
  ["मेरी सैलरी 6 लाख 40 हजार थी", 640000], ["५२,००० रुपये", 52000], ["ಆರು... 6.5 ಲಕ್ಷ", 650000], ["52 ಸಾವಿರ", 52000], ["೫೨೦೦೦", 52000],
  ["1 crore 20 lakh", 12000000], ["12k", 12000], ["zero, 0", 0], ["nothing", null], ["500 rupees", 500],
];
for (const [text, amount] of heard) test(`heard: ${text}`, () => assert.equal(amountSaid(text), amount));

test("two amounts are not added up", () => {
  assert.equal(amountSaid("52,000 and then 48,000"), 52000);
  assert.equal(amountSaid("5 lakh, no, 6 lakh"), 500000);
});

test("typed amounts", () => {
  assert.equal(amountIn("50,000"), 50000);
  assert.equal(amountIn("50k"), 50000);
  assert.equal(amountIn("1.5 lakh"), 150000);
  assert.equal(amountIn("abc"), null);
});
