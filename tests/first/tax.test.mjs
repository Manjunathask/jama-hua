import test from "node:test";
import assert from "node:assert/strict";
import { estimate, both, hraExempt, mustFile, filing, settle } from "../../public/first/tax.js";

const years = ["2025-26", "2026-27"];
const year = "2026-27";
const claims = { saved123: 150000, health: 25000 };

const examples = [
  // Salary, regime, income, slab tax, rebate, cess, tax
  [600000, "new", 525000, 6250, 6250, 0, 0],
  [600000, "old", 550000, 22500, 0, 900, 23400],
  [900000, "new", 825000, 22500, 22500, 0, 0],
  [900000, "old", 850000, 82500, 0, 3300, 85800],
  [1275000, "new", 1200000, 60000, 60000, 0, 0],
  [1275000, "old", 1225000, 180000, 0, 7200, 187200],
  [1500000, "new", 1425000, 93750, 0, 3750, 97500],
  [1500000, "old", 1450000, 247500, 0, 9900, 257400],
];

const withClaims = [
  [600000, "new", 525000, 6250, 6250, 0, 0],
  [600000, "old", 375000, 6250, 6250, 0, 0],
  [900000, "new", 825000, 22500, 22500, 0, 0],
  [900000, "old", 675000, 47500, 0, 1900, 49400],
  [1275000, "new", 1200000, 60000, 60000, 0, 0],
  [1275000, "old", 1050000, 127500, 0, 5100, 132600],
  [1500000, "new", 1425000, 93750, 0, 3750, 97500],
  [1500000, "old", 1275000, 195000, 0, 7800, 202800],
];

for (const year of years) {
  for (const [part, rows, deductions] of [["A", examples, {}], ["B", withClaims, claims]]) {
    for (const [salary, regime, income, slab, rebate, cess, tax] of rows) {
      test([year, part, salary, regime].join(" "), () => {
        const r = estimate({ year, salary, regime, ...deductions });
        assert.equal(r.standard, regime === "new" ? 75000 : 50000);
        assert.deepEqual([r.income, r.slab_tax, r.rebate, r.relief, r.cess, r.tax, r.balance],
          [income, slab, rebate, 0, cess, tax, tax]);
      });
    }
  }

  test(year + " marginal relief depends on total income including interest", () => {
    const input = { year, regime: "new", salary: 1275000, interest: 10000 };
    const expected = {
      year, regime: "new", gross: 1285000, standard: 75000, deductions: [], income: 1210000,
      slabs: [
        { from: 0, to: 400000, rate: 0, amount: 400000, tax: 0 },
        { from: 400000, to: 800000, rate: 5, amount: 400000, tax: 20000 },
        { from: 800000, to: 1200000, rate: 10, amount: 400000, tax: 40000 },
        { from: 1200000, to: 1600000, rate: 15, amount: 10000, tax: 1500 },
      ],
      slab_tax: 61500, rebate: 0, relief: 51500, cess: 400, tax: 10400, tds: 0, balance: 10400, supported: true,
    };
    assert.deepEqual(estimate(input), expected);
    assert.deepEqual(estimate({ ...input, salary: 1285000, interest: 0 }), expected);
    assert.deepEqual(estimate({ ...input, ...claims, hra_exempt: 20000, own_nps: 50000 }), expected);
  });

  test(year + " each slab boundary and the first taxable slice on either side", () => {
    // Threshold, cumulative slab tax, rates below and above
    const bands = {
      new: [
        [400000, 0, 0, 5], [800000, 20000, 5, 10], [1200000, 60000, 10, 15],
        [1600000, 120000, 15, 20], [2000000, 200000, 20, 25], [2400000, 300000, 25, 30],
      ],
      old: [[250000, 0, 0, 5], [500000, 12500, 5, 20], [1000000, 112500, 20, 30]],
    };
    for (const [regime, rows] of Object.entries(bands)) {
      for (const [limit, total, below, above] of rows) {
        for (const delta of [-10, -6, -5, -1, 0, 1, 4, 5, 10]) {
          const r = estimate({ year, regime, salary: 0, interest: limit + delta });
          const change = delta < -5 ? -10 : delta >= 5 ? 10 : 0;
          assert.equal(r.income, limit + change);
          assert.equal(r.slab_tax, Math.round(total + change * (change > 0 ? above : below) / 100));
          assert.equal(r.slabs.at(-1).rate, change > 0 ? above : below);
          assert.equal(r.slabs.reduce((sum, s) => sum + s.amount, 0), r.income);
        }
      }
    }
  });

  test(year + " rebate cutoffs and the last ten rupees of marginal relief", () => {
    for (const delta of [-1, 0, 1, 4, 5]) {
      const n = estimate({ year, regime: "new", salary: 1275000 + delta });
      const o = estimate({ year, regime: "old", salary: 550000, interest: 10000 + delta, health: 10000 });
      assert.deepEqual([n.rebate, n.relief, n.tax], delta < 5 ? [60000, 0, 0] : [0, 59992, 10]);
      assert.deepEqual([o.rebate, o.relief, o.tax], delta < 5 ? [12500, 0, 0] : [0, 0, 13000]);
    }
    for (const income of [1270579, 1270580, 1270581, 1270584, 1270585, 1270587, 1270588, 1270589, 1270590, 1270591]) {
      const r = estimate({ year, regime: "new", salary: 0, interest: income });
      assert.equal(r.relief, income < 1270585 ? 7 : 0);
      assert.equal(r.tax, income < 1270585 ? 73400 : 73410);
    }
  });

  test(year + " salary standard deduction and filing thresholds", () => {
    for (const [regime, standard, limit] of [["old", 50000, 250000], ["new", 75000, 400000]]) {
      for (const delta of [-1, 0, 1]) {
        const salary = standard + delta;
        const r = estimate({ year, regime, salary, interest: 50000 });
        assert.equal(r.standard, Math.min(salary, standard));
        assert.equal(r.income, 50000);
        const gross = standard + limit + delta;
        for (const interest of [0, 20000]) {
          assert.deepEqual(mustFile({ year, regime, salary: gross - interest, interest }),
            { must: delta > 0, because: delta > 0 ? ["income"] : [], limit, refund_waiting: false });
        }
      }
    }
  });

  test(year + " filing triggers are independent of any refund", () => {
    const input = { year, regime: "new", salary: 300000 };
    for (const tds of [0, 24999, 25000, 25001]) {
      assert.deepEqual(mustFile({ ...input, tds }), {
        must: tds >= 25000, because: tds >= 25000 ? ["tds"] : [], limit: 400000, refund_waiting: tds > 0,
      });
    }
    const flags = ["foreign", "big_deposits", "big_power_bill", "big_travel"];
    for (const id of flags) {
      assert.deepEqual(mustFile({ ...input, [id]: true }),
        { must: true, because: [id], limit: 400000, refund_waiting: false });
    }
    const all = Object.fromEntries(flags.map(id => [id, true]));
    const result = mustFile({ ...input, ...all, salary: 1500000, tds: 50000 });
    assert.deepEqual(result.because.sort(), ["income", "tds", ...flags].sort());
    assert.equal(result.refund_waiting, false);
  });

  test(year + " annual transaction limits distinguish inclusive and strict thresholds", () => {
    const input = { year, regime: "new", salary: 0 };
    for (const delta of [-1, 0, 1]) {
      const current = 10000000 + delta;
      const savings = 5000000 + delta;
      assert.equal(mustFile({ ...input, big_deposits: { current } }).must, delta > 0);
      assert.equal(mustFile({ ...input, big_deposits: { savings } }).must, delta >= 0);
      assert.equal(mustFile({ ...input, big_power_bill: 100000 + delta }).must, delta > 0);
      assert.equal(mustFile({ ...input, big_travel: 200000 + delta }).must, delta > 0);
    }
    const big_deposits = { current: 10000001, savings: 5000000 };
    assert.deepEqual(mustFile({ ...input, big_deposits }).because, ["big_deposits"]);
  });
}

test("three months of earnings are not annualised", () => {
  const r = both({ year, salary: 300000, tds: 3000 });
  assert.deepEqual([r.new.income, r.old.income], [225000, 250000]);
  assert.deepEqual([r.new.balance, r.old.balance], [-3000, -3000]);
  assert.deepEqual([r.cheaper, r.saves, r.old_needs], ["same", 0, null]);
});

test("TDS changes the balance alone", () => {
  for (const tds of [97499, 97500, 97501, 100000]) {
    const input = { year, salary: 1500000, regime: "new", tds };
    const r = estimate(input);
    assert.equal(r.tax, 97500);
    assert.equal(r.tds, tds);
    assert.equal(r.balance, 97500 - tds);
    assert.equal(mustFile(input).refund_waiting, tds > 97500);
  }
});

test("fractional slab tax and cess are carried through to the final rounding", () => {
  const r = estimate({ year, regime: "new", salary: 1375030 });
  assert.deepEqual([r.slab_tax, r.cess, r.tax], [75005, 3000, 78000]);
  assert.equal(estimate({ year, regime: "new", salary: 1375035 }).tax, 78010);
});

test("each old claim has its own ceiling and is counted once", () => {
  for (const [id, cap] of [["saved123", 150000], ["health", 25000], ["own_nps", 50000]]) {
    for (const delta of [-1, 0, 1]) {
      const r = estimate({ year, regime: "old", salary: 1000000, [id]: cap + delta });
      assert.deepEqual(r.deductions, [{ id, amount: Math.min(cap, cap + delta) }]);
    }
  }
  const r = estimate({ year, regime: "old", salary: 1500000, ...claims, own_nps: 50000, hra_exempt: 75000 });
  assert.equal(r.income, 1150000);
  assert.deepEqual(Object.fromEntries(r.deductions.map(d => [d.id, d.amount])),
    { ...claims, own_nps: 50000, hra_exempt: 75000 });
  assert.equal(estimate({ year, regime: "old", salary: 65000, ...claims }).income, 0);
});

test("HRA and standard deduction can only offset salary", () => {
  const r = estimate({ year, regime: "old", salary: 60000, hra_exempt: 20000, interest: 50000 });
  assert.equal(r.standard, 40000);
  assert.equal(r.income, 50000);
});

test("old_needs finds the first extra rupee that matches rounded new tax", () => {
  const input = { year, salary: 1500003, ...claims };
  const r = both(input);
  assert.deepEqual([r.cheaper, r.saves], ["new", 105300]);
  assert.equal(r.old_needs, 368729);
  for (const delta of [-1, 0, 1]) {
    const tax = estimate({ ...input, regime: "old", hra_exempt: r.old_needs + delta }).tax;
    assert.equal(tax <= r.new.tax, delta >= 0);
  }
  const tie = both({ ...input, hra_exempt: r.old_needs });
  assert.deepEqual([tie.cheaper, tie.saves, tie.old_needs], ["same", 0, 0]);
  const old = both({ ...input, hra_exempt: 400000 });
  assert.deepEqual([old.cheaper, old.saves, old.old_needs], ["old", 6500, 0]);
  assert.equal(both({ year, salary: 900000 }).old_needs, null);
});

test("the old rebate can jump straight past the new tax", () => {
  const input = { year, salary: 1285000 };
  const r = both(input);
  assert.equal(r.new.tax, 10400);
  assert.equal(r.old_needs, 734996);
  assert.equal(both({ ...input, hra_exempt: r.old_needs - 1 }).old.tax, 13000);
  assert.equal(both({ ...input, hra_exempt: r.old_needs }).old.tax, 0);
});

const home = { year, basic: 40000, hra: 24000, rent: 30000, months: 3, big_city: "Delhi" };

test("HRA checks the city name for the income year", () => {
  for (const big_city of ["Mumbai", "Kolkata", " Delhi ", "CHENNAI"]) {
    for (const year of years) assert.equal(hraExempt({ ...home, year, big_city }), 60000);
  }
  for (const big_city of ["Hyderabad", "Pune", "Ahmedabad", "Bengaluru"]) {
    assert.equal(hraExempt({ ...home, year: "2025-26", big_city }), 48000);
    assert.equal(hraExempt({ ...home, year: "2026-27", big_city }), 60000);
  }
  for (const big_city of ["Noida", "Mumbai suburbs", true]) {
    assert.equal(hraExempt({ ...home, big_city }), 48000);
  }
});

test("HRA uses the least of three amounts and rounds once for the period", () => {
  for (const delta of [-1, 0, 1]) {
    assert.equal(hraExempt({ ...home, rent: 4000 + delta }), Math.max(0, delta) * 3);
    assert.equal(hraExempt({ ...home, hra: 20000 + delta }), Math.min(20000, 20000 + delta) * 3);
    for (const [big_city, cap] of [["Delhi", 20000], ["Jaipur", 16000]]) {
      const rent = 4000 + cap + delta;
      assert.equal(hraExempt({ ...home, big_city, rent }), Math.min(cap, cap + delta) * 3);
    }
  }
  assert.equal(hraExempt({ ...home, months: 0 }), 0);
  assert.equal(hraExempt({ ...home, basic: 40001 }), 60002);
  assert.equal(hraExempt({ ...home, basic: 40005, rent: 10000 }), 17999);
});

for (const [year, end] of [["2025-26", 2026], ["2026-27", 2027]]) {
  test(year + " first return opens after year end and includes both deadlines", () => {
    const due = end + "-07-31";
    const last_day = end + "-12-31";
    for (const [today, state, days_left, fee] of [
      [end + "-03-31", "not_open", null, 0],
      [end + "-04-01", "open", 121, 0],
      [end + "-07-30", "open", 1, 0],
      [due, "open", 0, 0],
      [end + "-08-01", "late", 152, 1000],
      [end + "-12-28", "late", 3, 1000],
      [last_day, "late", 0, 1000],
      [end + 1 + "-01-01", "closed", 0, 0],
    ]) {
      assert.deepEqual(filing({ year, today, income: 500000 }),
        { state, due, last_day, days_left, fee, only_new: state === "late" });
    }
  });

  test(year + " late first return fee uses total income", () => {
    for (const income of [499990, 499999, 500000, 500001, 500010]) {
      const result = filing({ year, today: end + "-12-28", income });
      assert.equal(result.fee, income <= 500000 ? 1000 : 5000);
      assert.equal(result.only_new, true);
    }
  });
}

test("explicit unknowns are distinct from zero", () => {
  const input = { year, regime: "new", salary: 1500000 };
  assert.equal(estimate({ ...input, salary: null }), null);
  assert.equal(estimate({ ...input, interest: null }), null);
  assert.equal(estimate({ ...input, tds: null }).balance, null);
  assert.equal(both({ ...input, health: null }).cheaper, null);
  assert.equal(mustFile({ ...input, salary: null }).must, null);
  assert.equal(mustFile({ ...input, tds: null }).must, true);
  assert.equal(mustFile({ ...input, salary: 0, big_deposits: { savings: null } }).must, null);
  assert.equal(hraExempt({ ...home, rent: null }), null);
  assert.equal(filing({ year, today: "2027-12-28", income: null }).fee, null);
});

test("the late fee is part of what is still to pay", () => {
  const sum = estimate({ year: "2025-26", regime: "new", salary: 600000, tds: 2000 });
  assert.equal(sum.tax, 0);
  assert.deepEqual(settle(sum, { fee: 5000, must: true }), { fee: 5000, balance: 3000 });
  assert.deepEqual(settle(sum, { fee: 5000, must: false }), { fee: 0, balance: -2000 });
  assert.deepEqual(settle(sum, { fee: 0, must: true }), { fee: 0, balance: -2000 });
});

test("incomes with a surcharge are not worked out", () => {
  assert.equal(estimate({ year, regime: "new", salary: 5075000 }).supported, true);
  assert.equal(estimate({ year, regime: "new", salary: 5075010 }).supported, false);
});

test("rent for three months does not count for twelve", () => {
  const rent = { year, basic: 70000, hra: 35000, rent: 42000, big_city: "Delhi" };
  const input = { year, salary: 1500000, saved123: 150000, health: 25000 };
  assert.equal(both({ ...input, hra_exempt: hraExempt({ ...rent, months: 12 }) }).cheaper, "old");
  assert.equal(both({ ...input, hra_exempt: hraExempt({ ...rent, months: 3 }) }).cheaper, "new");
});

test("professional tax lowers only the old tax", () => {
  const input = { year, salary: 900000, prof_tax: 2400 };
  assert.equal(estimate({ ...input, regime: "new" }).income, 825000);
  assert.equal(estimate({ ...input, regime: "old" }).income, 847600);
  assert.equal(estimate({ ...input, prof_tax: 9000, regime: "old" }).income, 847500);
});

test("allowances that are free of tax count under both", () => {
  const input = { year, salary: 900000, exempt: 20000 };
  assert.equal(estimate({ ...input, regime: "new" }).income, 805000);
  assert.equal(estimate({ ...input, regime: "old" }).income, 830000);
  assert.equal(estimate({ year, salary: 50000, exempt: 90000, regime: "new" }).income, 0);
});
