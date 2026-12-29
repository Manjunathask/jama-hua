import test from "node:test";
import assert from "node:assert/strict";
import { FACTS } from "../../public/first/facts.js";
import { afford, goalsFit, makePlan } from "../../public/first/plan.js";

const today = "2026-12-28";
const base = {
  comes_in: 50_000, own_costs: 25_000, sent_home: 0, emi: 0, already_saving: 0,
  in_savings: 0, in_deposits: 0, invested: 0, card: 0,
  income: "steady", depends: "no", cover: "own", goals: [],
};

function plan(changes, date = today) {
  return makePlan({ ...base, ...changes }, FACTS, date);
}

function step(p, id) {
  return p.path.find(item => item.id === id);
}

function reminder(p, id) {
  return p.also.find(item => item.id === id);
}

function checkNumbers(value, key) {
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value), key);
    if (["months", "runway", "months_to_go"].includes(key)) assert.ok(value >= 0, key);
  } else if (value !== null && typeof value === "object") {
    for (const [name, part] of Object.entries(value)) checkNumbers(part, name);
  }
}

test("Family supporter", () => {
  const p = plan({ comes_in: 45_000, own_costs: 12_000, sent_home: 25_000,
    in_savings: 30_000, depends: "yes" });
  assert.equal(p.next, "safety");
  assert.equal(p.left, 8_000);
  assert.equal(p.essentials, 37_000);
  assert.equal(p.safety.target, 222_000);
  assert.equal(p.safety.months_to_go, 24);
  assert.deepEqual(step(p, "safety").data, p.safety);
  assert.ok(reminder(p, "life"));
  assert.equal(p.sleeping, null);
});

test("Card borrower", () => {
  const p = plan({ comes_in: 40_000, card: 35_000 });
  assert.equal(p.next, "cushion");
  assert.deepEqual(p.path.map(s => s.id), ["gap", "cushion", "card", "safety", "free"]);
  assert.deepEqual(p.path.map(s => s.state), ["done", "next", "later", "later", "done"]);
  assert.deepEqual(step(p, "cushion").data, { target: 25_000, have: 0 });
  assert.deepEqual(step(p, "card").data, {
    card: 35_000, interest: 1_313, from_savings: 0, rest: 35_000, months: 3, never: false,
  });
  assert.equal(p.safety.months_to_go, null);
});

test("New joiner", () => {
  const p = plan({ in_savings: 20_000, income: "new" });
  assert.equal(p.next, "safety");
  assert.equal(p.safety.target, 150_000);
  assert.equal(p.safety.months_to_go, null);
});

test("Irregular earner", () => {
  const p = plan({ comes_in: 15_000, in_savings: 80_000, income: "uncertain" });
  assert.equal(p.next, "gap");
  assert.deepEqual(step(p, "gap").data, { left: -10_000 });
  assert.equal(p.safety.runway, 3.2);
  assert.equal(p.safety.months_to_go, null);
});

test("Large depositor", () => {
  const p = plan({ comes_in: 60_000, in_savings: 600_000 });
  assert.equal(p.next, "free");
  assert.deepEqual(p.bank_limit, { limit: 500_000, over: 100_000 });
  assert.deepEqual(step(p, "free").data, { amount: 525_000, idle: { amount: 525_000, monthly: 35_000, years: 5, cost: 338_000 } });
});

test("Existing investor", () => {
  const p = plan({ comes_in: 55_000, already_saving: 15_000,
    in_savings: 20_000, invested: 300_000 });
  assert.equal(p.next, "safety");
  assert.equal(p.left, 15_000);
  assert.equal(p.safety.have, 20_000);
  assert.equal(p.safety.short, 55_000);
  assert.equal(p.safety.done, false);
  assert.equal(p.safety.months_to_go, 4);
  assert.equal(p.free, 0);
});

test("Education borrower", () => {
  const p = plan({ comes_in: 45_000, own_costs: 20_000, emi: 10_000, in_savings: 50_000 });
  assert.equal(p.next, "safety");
  assert.equal(p.essentials, 30_000);
  assert.equal(p.left, 15_000);
  assert.equal(p.safety.runway, 1.6);
});

test("Serving notice", () => {
  const p = plan({ in_savings: 100_000, income: "uncertain", cover: "employer" });
  assert.equal(p.next, "safety");
  assert.equal(p.safety.target, 150_000);
  assert.equal(p.safety.runway, 4);
  assert.equal(p.safety.months_to_go, null);
  assert.equal(reminder(p, "cover").urgent, true);
});

test("Paid partly in cash", () => {
  const p = plan({ comes_in: 32_000, in_savings: 10_000 });
  assert.equal(p.next, "safety");
  assert.equal(p.left, 7_000);
});

test("Breaking even", () => {
  const p = plan({ comes_in: 35_000, own_costs: 30_000, emi: 5_000, in_savings: 15_000 });
  assert.equal(p.next, "gap");
  assert.equal(p.left, 0);
  assert.equal(p.safety.months_to_go, null);
});

test("The maker", () => {
  const p = plan({ own_costs: 30_000, in_savings: 180_000 });
  assert.equal(p.next, "free");
  assert.equal(p.safety.target, 90_000);
  assert.equal(p.free, 90_000);
  assert.deepEqual(p.sleeping, {
    amount: 150_000, savings_year: 3_750, deposit_year: 9_375, gain: 5_625, prices_year: 9_255,
  });
  assert.deepEqual(p.ask, []);
  assert.deepEqual(p.not_told, []);
});

test("only comes_in known", () => {
  const p = makePlan({ comes_in: 12_000 }, FACTS, today);
  assert.equal(p.ready, false);
  assert.equal(p.ask[0], "own_costs");
  assert.equal(p.left, null);
  assert.equal(p.essentials, null);
  assert.equal(p.safety.target, null);
  assert.equal(p.next, null);
  assert.deepEqual(p.not_told, ["own_costs", "sent_home", "emi", "already_saving", "in_savings", "in_deposits"]);
});

test("everything unknown, whether omitted or null", () => {
  const p = makePlan({}, FACTS, today);
  const unknown = Object.fromEntries(Object.keys(base).map(key => [key, null]));
  assert.deepEqual(p, makePlan(unknown, FACTS, today));
  assert.equal(p.ready, false);
  assert.deepEqual(p.ask.slice(0, 2), ["comes_in", "own_costs"]);
  assert.deepEqual(p.not_told, ["comes_in", "own_costs", "sent_home", "emi", "already_saving", "in_savings", "in_deposits"]);
  assert.equal(p.safety.have, null);
  assert.equal(p.safety.short, null);
  assert.equal(p.safety.runway, null);
  assert.equal(p.free, null);
  assert.equal(p.sleeping, null);
  assert.equal(p.bank_limit, null);
  assert.equal(p.next, null);
  assert.ok(p.path.every(s => s.state === "unknown"));
  assert.deepEqual(p.also.map(r => r.id), ["cover", "late_return", "pf"]);
  checkNumbers(p);
});

test("own_costs without comes_in still gives a cost of living", () => {
  const p = makePlan({ own_costs: 20_000 }, FACTS, today);
  assert.equal(p.ready, false);
  assert.equal(p.ask[0], "comes_in");
  assert.equal(p.left, null);
  assert.equal(step(p, "gap").state, "unknown");
  assert.equal(p.essentials, 20_000);
  assert.equal(p.safety.months_to_go, null);
});

test("zero is known and missing monthly amounts are disclosed in estimates", () => {
  const p = plan({ comes_in: 0, own_costs: 0 });
  assert.equal(p.ready, true);
  assert.equal(p.left, 0);
  assert.equal(p.essentials, 0);
  assert.equal(p.safety.runway, null);
  assert.equal(p.next, "gap");
  assert.deepEqual(p.not_told, []);
  assert.deepEqual(p.ask, []);
  const partial = plan({ sent_home: null, emi: null, already_saving: null });
  assert.equal(partial.ready, true);
  assert.equal(partial.left, 25_000);
  assert.equal(partial.essentials, 25_000);
  assert.deepEqual(partial.not_told, ["sent_home", "emi", "already_saving"]);
  assert.deepEqual(partial.ask, partial.not_told);
  assert.equal(plan({ own_costs: null }).ready, false);
  assert.equal(plan({ comes_in: null }).ready, false);
});

test("a missing balance counts as nothing for now, and is listed", () => {
  for (const [name, have] of [["in_savings", 100_000], ["in_deposits", 120_000]]) {
    const p = plan({ in_savings: 120_000, in_deposits: 100_000, [name]: null });
    assert.equal(p.safety.have, have);
    assert.equal(p.free, have - 75_000);
    assert.deepEqual(p.not_told, [name]);
    assert.deepEqual(p.ask, [name]);
  }
});

test("nothing is called free before dues, family, instalments and the job are known", () => {
  for (const key of ["card", "sent_home", "emi", "income"]) {
    const p = plan({ [key]: null, in_savings: 120_000 });
    assert.equal(step(p, "free").state, "unknown", key);
    assert.deepEqual(p.missing, [key]);
    assert.notEqual(p.next, "free");
  }
  const told = plan({ in_savings: 120_000 });
  assert.equal(told.next, "free");
  assert.equal(told.sure, true);
  assert.deepEqual(told.missing, []);
});

test("half a questionnaire never leads to a yes", () => {
  const half = { comes_in: 50_000, own_costs: 25_000, in_savings: 120_000 };
  const p = makePlan(half, FACTS, today);
  assert.equal(p.next, null);
  assert.deepEqual(afford({ price: 40_000 }, half, p, today), { state: "unknown", missing: ["card", "sent_home", "emi", "income"] });
});

test("whoever has changing pay is asked for a weak month", () => {
  assert.ok(plan({ income: "uncertain" }).ask.includes("weak_month"));
  assert.ok(!plan({ income: "uncertain", weak_month: 15_000 }).ask.includes("weak_month"));
  assert.ok(!plan({ income: "steady" }).ask.includes("weak_month"));
});

test("card dues that grow faster than they are paid never end", () => {
  const p = plan({ comes_in: 27_000, in_savings: 25_000, card: 100_000 });
  assert.equal(p.left, 2_000);
  const { interest, months, never } = step(p, "card").data;
  assert.deepEqual({ interest, months, never }, { interest: 3_750, months: null, never: true });
});

test("interest makes clearing dues take longer", () => {
  const { months, never } = step(plan({ comes_in: 30_000, in_savings: 25_000, card: 50_000 }), "card").data;
  assert.equal(months, 13); // 50,000 at 5,000 a month would be 10 without interest
  assert.equal(never, false);
});

test("the first questions are those that decide what comes first", () => {
  assert.deepEqual(makePlan({}, FACTS, today).ask.slice(0, 7), ["comes_in", "own_costs", "in_savings", "card", "sent_home", "emi", "income"]);
});

test("dues exceed savings, with family support and instalments protected", () => {
  const p = plan({ own_costs: 10_000, sent_home: 20_000, emi: 5_000, already_saving: 5_000,
    in_savings: 45_000, in_deposits: 20_000, card: 55_000 });
  assert.equal(p.next, "card");
  assert.equal(p.left, 10_000);
  assert.deepEqual(step(p, "card").data, {
    card: 55_000, interest: 2_063, from_savings: 10_000, rest: 45_000, months: 6, never: false,
  });
  assert.equal(p.safety.months_to_go, null);
});

test("one month in savings is untouched even with deposits", () => {
  const p = plan({ in_savings: 25_000, in_deposits: 80_000, card: 25_000 });
  assert.equal(p.next, "card");
  assert.equal(step(p, "cushion").state, "done");
  assert.equal(step(p, "card").data.from_savings, 0);
  assert.equal(step(p, "free").state, "later");
  assert.equal(plan({ in_savings: 24_999, in_deposits: 80_000, card: 1 }).next, "cushion");
});

test("do not offer a payment before the full cost of a month is known", () => {
  for (const key of ["own_costs", "sent_home", "emi"]) {
    const p = plan({ [key]: null, in_savings: 50_000, card: 10_000 });
    assert.deepEqual(p.not_told, [key]);
    assert.equal(step(p, "cushion").state, "unknown");
    assert.equal(step(p, "card").data.from_savings, null);
    assert.equal(step(p, "card").data.rest, null);
    assert.equal(step(p, "card").data.months, null);
    assert.equal(p.sure, false);
  }
});

test("too little for the costs we know of is too little, whatever is still missing", () => {
  const p = plan({ sent_home: null, in_savings: 10_000, card: 10_000 });
  assert.equal(p.next, "cushion");
  assert.equal(p.sure, true);
});

test("a gap never releases family support or produces a payoff time", () => {
  const p = plan({ comes_in: 30_000, sent_home: 10_000, card: 8_000, in_savings: 32_000 });
  assert.equal(p.next, "gap");
  assert.deepEqual(step(p, "gap").data, { left: -5_000 });
  assert.deepEqual(step(p, "card").data, {
    card: 8_000, interest: 300, from_savings: 0, rest: 8_000, months: null, never: false,
  });
});

test("payment never exceeds dues", () => {
  const p = plan({ in_savings: 60_000, card: 1_000 });
  assert.deepEqual(step(p, "card").data, {
    card: 1_000, interest: 38, from_savings: 1_000, rest: 0, months: 0, never: false,
  });
  assert.equal(p.safety.months_to_go, null);
});

test("exactly the target completes the path", () => {
  const p = plan({ in_savings: 75_000 });
  assert.equal(p.safety.short, 0);
  assert.equal(p.safety.done, true);
  assert.equal(p.free, 0);
  assert.equal(p.next, null);
  assert.ok(p.path.every(s => s.state === "done"));
  assert.equal(plan({ in_savings: 25_000, in_deposits: 50_001 }).free, 1);
});

test("sleeping starts at 10,000 and excludes deposits", () => {
  assert.equal(plan({ in_savings: 34_999, in_deposits: 200_000 }).sleeping, null);
  assert.deepEqual(plan({ in_savings: 35_000 }).sleeping, {
    amount: 10_000, savings_year: 250, deposit_year: 625, gain: 375, prices_year: 617,
  });
});

test("round half up only after calculating the entire gain", () => {
  assert.deepEqual(plan({ in_savings: 35_008 }).sleeping, {
    amount: 10_008, savings_year: 250, deposit_year: 626, gain: 375, prices_year: 617,
  });
  assert.equal(plan({ in_savings: 40_000 }).sleeping.prices_year, 926);
});

test("rates keep all their decimal places through the gain calculation", () => {
  const facts = { ...FACTS, savings_rate: { value: 2.125 }, deposit_rate: { value: 6.375 } };
  const p = makePlan({ ...base, in_savings: 45_000 }, facts, today);
  assert.equal(p.sleeping.savings_year, 425);
  assert.equal(p.sleeping.deposit_year, 1_275);
  assert.equal(p.sleeping.gain, 850);
});

test("insurance combines accounts and deposits strictly above the limit", () => {
  assert.equal(plan({ in_savings: 400_000, in_deposits: 100_000, invested: 1 }).bank_limit, null);
  assert.deepEqual(plan({ in_savings: 400_000, in_deposits: 100_001 }).bank_limit,
    { limit: 500_000, over: 1 });
});

test("uncertain income and dependants extend the target only once", () => {
  const p = plan({ depends: "yes", income: "uncertain", cover: "none" });
  assert.equal(p.safety.months, 6);
  assert.equal(p.safety.target, 150_000);
  assert.ok(p.safety.why.includes("depends"));
  assert.ok(p.safety.why.includes("uncertain"));
  assert.deepEqual(p.also.map(r => r.id), ["cover", "life", "late_return", "pf"]);
  assert.equal(reminder(p, "cover").urgent, true);
});

test("cover urgency depends on cover and income", () => {
  for (const cover of ["own", "both"]) assert.equal(reminder(plan({ cover }), "cover"), undefined);
  for (const cover of ["employer", null]) assert.equal(reminder(plan({ cover }), "cover").urgent, false);
  assert.equal(reminder(plan({ income: "uncertain", cover: null }), "cover").urgent, false);
});

test("late return includes the last day", () => {
  for (const [date, days] of [["2026-12-30", 1], ["2026-12-31", 0]]) {
    const late = reminder(plan({}, date), "late_return");
    assert.equal(late.urgent, true);
    assert.equal(late.data.days_left, days);
  }
  assert.deepEqual(plan({}, "2027-01-01").also.map(r => r.id), ["pf"]);
});

test("rates, limits, months and deadline come from the supplied facts", () => {
  const facts = {
    ...FACTS, savings_rate: { value: 2 }, deposit_rate: { value: 5, highest: 8 },
    price_rise: { value: 4 }, insured: { value: 30_000 },
    safety_months: { value: 4, uncertain: 8 }, late_return: { value: "2028-03-01" },
  };
  const me = Object.freeze({ ...base, in_savings: 35_000 });
  const p = makePlan(me, facts, "2028-02-28");
  assert.equal(p.safety.months, 4);
  assert.equal(makePlan({ ...me, income: "new" }, facts, today).safety.months, 8);
  assert.deepEqual(p.sleeping, {
    amount: 10_000, savings_year: 200, deposit_year: 500, gain: 300, prices_year: 400,
  });
  assert.deepEqual(p.bank_limit, { limit: 30_000, over: 5_000 });
  assert.equal(reminder(p, "late_return").data.days_left, 2);
});

test("an overdraft increases the shortfall without giving negative months", () => {
  const p = plan({ in_savings: -10_000, card: 5_000 });
  assert.equal(p.safety.runway, 0);
  assert.equal(p.safety.short, 85_000);
  assert.equal(step(p, "card").data.from_savings, 0);
  assert.equal(p.next, "cushion");
  checkNumbers(p);
});

test("zero, unknown and tiny balances keep months finite and payments safe", () => {
  for (const comes_in of [null, 0, 1, 50_000]) {
    for (const own_costs of [null, 0, 1, 25_000]) {
      for (const in_savings of [null, 0, 1, 50_000]) {
        for (const card of [null, 0, 1, 60_000]) {
          const p = plan({ comes_in, own_costs, in_savings, card });
          checkNumbers(p);
          const { from_savings } = step(p, "card").data;
          if (from_savings > 0) {
            assert.ok(own_costs !== null && in_savings - from_savings >= own_costs);
            assert.ok(from_savings <= card);
          }
        }
      }
    }
  }
});

function buy(changes, price, monthly = false, date = today) {
  const me = { ...base, ...changes };
  return afford({ price, monthly }, me, makePlan(me, FACTS, date), date);
}

test("buying something out of money without a job", () => {
  assert.deepEqual(buy({ in_savings: 165_000 }, 40_000), { state: "yes", free: 90_000, after: 50_000 });
  assert.equal(buy({ in_savings: 165_000 }, 90_000).after, 0);
});

test("buying something later, with safety money kept whole", () => {
  assert.deepEqual(buy({ in_savings: 165_000 }, 90_001), { state: "wait", short: 0, left: 25_000, months: 1, when: "2027-01" });
  assert.deepEqual(buy({ in_savings: 25_000 }, 40_000), { state: "short", short: 50_000, left: 25_000, months: 4, when: "2027-04" });
});

test("no yes when months cost more than they bring, or dues come first", () => {
  assert.deepEqual(buy({ comes_in: 25_000 }, 5_000), { state: "gap", left: 0 });
  assert.deepEqual(buy({ comes_in: 15_000, income: "uncertain", in_savings: 200_000 }, 40_000), { state: "gap", left: -10_000 });
  assert.deepEqual(buy({ card: 9_000, in_savings: 500_000 }, 5_000), { state: "card", card: 9_000 });
  assert.deepEqual(buy({ comes_in: 27_000, card: 100_000 }, 2_000, true), { state: "card", card: 100_000 });
  assert.deepEqual(buy({ in_savings: null, in_deposits: null }, 5_000), { state: "unknown", missing: ["in_savings"] });
});

test("a new cost every month", () => {
  assert.deepEqual(buy({ in_savings: 75_000 }, 18_000, true), { state: "monthly_yes", left: 25_000, after: 7_000, short: 0 });
  assert.deepEqual(buy({}, 18_000, true), { state: "monthly_short", left: 25_000, after: 7_000, short: 75_000 });
  assert.equal(buy({ in_savings: 75_000 }, 25_001, true).state, "monthly_no");
});

test("goals wait for dues and safety money", () => {
  const fit = (changes, need) => { const me = { ...base, ...changes }; return goalsFit(need, me, makePlan(me, FACTS, today)).state; };
  assert.equal(fit({ in_savings: 75_000 }, 25_000), "fits");
  assert.equal(fit({ in_savings: 75_000 }, 25_001), "not_fit");
  assert.equal(fit({ in_savings: 74_999 }, 5_000), "short");
  assert.equal(fit({ card: 1 }, 5_000), "card");
  assert.equal(fit({ comes_in: 20_000 }, 5_000), "gap");
  assert.equal(fit({ emi: null }, 5_000), "unknown");
});

const idle = (changes) => plan(changes).path.find(({ id }) => id === "free").data.idle;

test("what it costs to leave the money lying", () => {
  assert.deepEqual(idle({ own_costs: 25_000, in_savings: 150_000 }), { amount: 75_000, monthly: 25_000, years: 5, cost: 175_000 });
  assert.deepEqual(idle({ own_costs: 30_000, in_savings: 180_000 }), { amount: 90_000, monthly: 20_000, years: 5, cost: 146_000 });
});

test("safety money and deposits do not count as lying around", () => {
  assert.equal(idle({ own_costs: 25_000, in_savings: 75_000 }), null);
  assert.equal(idle({ own_costs: 25_000, in_savings: 40_000, in_deposits: 200_000 }).amount, 15_000);
  assert.equal(idle({ own_costs: 25_000, in_savings: 20_000, in_deposits: 200_000 }), null);
});

test("a month with nothing left over adds nothing", () => {
  assert.deepEqual(idle({ comes_in: 25_000, own_costs: 25_000, in_savings: 115_000 }), { amount: 40_000, monthly: 0, years: 5, cost: 8_900 });
  assert.equal(idle({ comes_in: 25_000, own_costs: 25_000, in_savings: 77_000 }), null);
});
