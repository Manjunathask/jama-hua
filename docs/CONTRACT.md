# Contract for First Salary

What the calculators take in and give back. They are plain ES modules in `public/first/`, run in the browser and in Node 24, use no packages, no network and no clock (the date comes in as `today`, "YYYY-MM-DD"). They return numbers and ids, never sentences. Amounts are whole rupees. `null` means "not told yet" and is never treated as zero without saying so.

The PF checker keeps its own contract in `docs/pf/CONTRACT.md`.

## The page: `me`

| Field | Meaning |
|---|---|
| `comes_in` | Everything that comes in during a usual month, bank and cash. For irregular income, the lowest usual month |
| `own_costs` | Rent, food, travel, everything for oneself |
| `sent_home` | Money given to family. It is a commitment, never "spare" |
| `emi` | All loan instalments |
| `already_saving` | SIP, RD, PPF and other saving each month |
| `in_savings`, `in_deposits`, `invested` | Lying in savings accounts, in FD or RD, and in funds, shares, PPF, gold |
| `card` | Card dues carried over from month to month. 0 means the bill is paid in full |
| `income` | `steady`, `new` (first months, probation) or `uncertain` (notice, contract, changes from month to month) |
| `depends` | `yes` or `no`: does anyone depend on this income |
| `cover` | Health cover: `employer`, `own`, `both`, `none` |
| `goals` | `[{ name, amount, saved, by }]`, `by` is "YYYY-MM" |

## `facts.js`

`export const FACTS` holds every rate and date with `{ value, as_of, source }`. Nothing else in the code may contain a rate, a limit or a deadline, except the tax tables in `tax.js`, which carry their own sources.

## `plan.js`: `makePlan(me, facts, today)`

```js
{
  ready,        // comes_in and own_costs are known
  ask,          // what to ask next, most useful first
  left,         // comes_in - own_costs - sent_home - emi - already_saving, null until ready
  not_told,     // amounts that are still null and count as 0 for now, so the page must say so
  essentials,   // own_costs + sent_home + emi
  safety: { months, why, target, have, short, done, runway, months_to_go },
  free,         // savings and deposits above the safety target, 0 or more
  sleeping: { amount, savings_year, deposit_year, gain, prices_year } | null,
  bank_limit: { limit, over } | null,
  path: [{ id, state, data }],   // in order: gap, cushion, card, safety, free
  next,                          // id of the first path step that is not done
  sure,                          // false if a step before it is still unknown
  also: [{ id, urgent, data }],  // reminders that do not wait for the path: cover, life, late_return, pf
}
```

- **Safety target:** 3 months of essentials. 6 months if income is `new` or `uncertain`, or if someone depends on the person. `have` counts `in_savings + in_deposits`, never `invested`. `runway = have / essentials` in months, one decimal, rounded down.
- `months_to_go` only if income is `steady`, `left > 0` and nothing is short because of card dues. Otherwise `null`.
- **sleeping:** what lies in savings above one month of essentials. `deposit_year` uses the lowest one-year rate in the facts. `prices_year` is what the same amount lost to the latest yearly price rise. Only when it is at least ₹10,000.
- **bank_limit:** when savings and deposits together are above the insured limit. We do not know if they are in one bank, so the screen asks.

Path steps and when each is **not** done:

| Step | Not done when | Data |
|---|---|---|
| `gap` | `left <= 0` | `left` |
| `cushion` | `card > 0` and savings are below one month of essentials | `target`, `have` |
| `card` | `card > 0` | `card`, `from_savings` (never touches one month of essentials), `rest`, `months` from `left`, or `null` |
| `safety` | `safety.short > 0` | the safety object |
| `free` | `free > 0` | `amount`, and `idle: { amount, monthly, years, cost }` or `null`: what this money and what is left over each month would bring less in a savings account than in plain bank deposits, after five years at today's rates. Never counts safety money or money that is in deposits already. Rounded down, and only from ₹1,000 |

States: `done`, `next` (the first one not done), `later`, `unknown` (the amounts it needs are missing, so the page asks for them right there). If everything is done, `next` is `null`.

`afford({ price, monthly }, me, plan, today)` answers "can I buy this?". It never touches safety money: `yes`, `wait` or `short` (with `months` and `when`), `card` (dues come first), `none`, `monthly_yes`, `monthly_no`, `unknown`.

Reminders: `cover` when it is `none`, `employer` or unknown (urgent when `none`, or when income is `uncertain` and cover is `employer`). `life` when `depends` is `yes`. `late_return` until 31 December 2026 (urgent, with `days_left`). `pf` always.

### People the tests must contain (rupees in thousands)

| Person | In | Expected `next` | Also check |
|---|---|---|---|
| Family supporter | in 45, own 12, home 25, savings 30, depends yes, steady | `safety` | left 8, essentials 37, target 222 |
| Card borrower | in 40, own 25, savings 0, card 35 | `cushion` | card is `later` |
| New joiner | in 50, own 25, savings 20, income new | `safety` | `months_to_go` null |
| Irregular earner | in 15, own 25, savings 80, uncertain | `gap` | runway 3.2 |
| Large depositor | in 60, own 25, savings 600, steady | `free` | bank_limit.over 100 |
| Existing investor | in 55, own 25, saving 15, savings 20, invested 300 | `safety` | left 15, have 20 |
| Education borrower | in 45, own 20, emi 10, savings 50 | `safety` | EMI counted once, essentials 30 |
| Serving notice | in 50, own 25, savings 100, uncertain, cover employer | `safety` | target 150, runway 4, cover urgent |
| Paid partly in cash | in 32, own 25, savings 10 | `safety` | left 7 |
| Breaking even | in 35, own 30, emi 5, savings 15 | `gap` | left 0, `months_to_go` null |
| The maker | in 50, own 30, savings 180, steady, card 0, depends no | `free` | target 90, free 90, sleeping 150 |

## `tax.js`

```js
estimate({ year, regime, salary, interest, saved123, health, hra_exempt, own_nps, tds })
// { year, regime, gross, standard, deductions: [{ id, amount }], income, slabs: [{ from, to, rate, amount, tax }],
//   slab_tax, rebate, relief, cess, tax, tds, balance }     balance > 0 is still to pay, < 0 comes back
both(input)                        // { new, old, cheaper: "new" | "old" | "same", saves, old_needs }
hraExempt({ year, basic, hra, rent, big_city, months })
mustFile({ year, regime, salary, interest, tds, foreign, big_deposits, big_power_bill, big_travel })
//   { must, because: [ids], limit, refund_waiting }
filing({ year, today, income })    // { state, due, last_day, days_left, fee, only_new }
```

`year` is `"2025-26"` or `"2026-27"`. `salary` is what was really earned in that year from all employers, before tax, not the package. `old_needs` is how much more would have to be claimed for the old regime to cost no more than the new one, or `null` if no claim can do that better than zero. States of `filing`: `not_open`, `open`, `late`, `closed`. A late first return uses only the new regime. Source for every rule: `docs/facts/tax.md`.

## `statement.js`, `sort.js`, `query.js`

```js
readStatement(pages)     // pages: [{ words: [{ text, x1, y1, x2, y2 }] }], fractions of the page
// { ok, layout, rows: [{ date, text, out, in, balance, page }], opening, closing, problem }
sortRow(row, learnt)     // a category id
overview(rows, learnt, today)  // months, typical month, by category, repeats, charges, biggest
runQuery(query, rows, learnt, today)
```

- **All or nothing.** `ok` is true only if every row follows from the balance before it, from the opening to the closing balance, in either order of dates, and printed totals agree where there are any. Otherwise `ok` is false, `problem` says why, and no totals are shown.
- Transfers between own accounts, investments, refunds and cash withdrawals are kept apart from spending.
- `query`: `{ op: "total" | "count" | "biggest" | "list" | "compare", category, words, period: { kind: "last_month" | "this_month" | "month" | "last_days" | "all", month, days }, direction: "out" | "in" }`.

## What leaves the phone

| What | Where it goes |
|---|---|
| The page, goals, tax inputs | Nowhere. The browser's own storage |
| A bank statement, its rows and every amount found in it | Nowhere. Not to speech either, unless the person taps "say it aloud" and agrees |
| What the person says or types | Our server passes it to Sarvam to be understood |
| Sentences read aloud from the page | Our server passes them to Sarvam to be spoken |
| A payslip that the phone can't read, such as a photo | Sarvam's Document AI, after a yes for that paper. Sarvam keeps it for up to 45 days |
| Payslips and Form 16 as PDF with text | Nowhere |

Our server stores none of it. To stop misuse it counts requests per internet address, in memory, for up to a day.

## Investing: the same words for everyone

Shares, funds and other securities appear only in a small library that is identical for every reader. No personal amount, goal or result is ever connected to them. The page never says that someone is ready to invest or which kind of product suits them.

## Less typing (added 29 December)

People should not have to copy numbers that a paper, the statement or their own voice already holds. Nothing is filled in silently: each value shows where it came from and can be changed, and nothing is guessed. GPT-6.3 Astra reviewed the first version of this plan. It would have multiplied one payslip by twelve, which repeats a bonus eleven times and invents tax that was never cut.

### Papers, read on the phone: `papers.js`

```js
readPaper(pages)   // the same words with places that readStatement gets
// { kind: "payslip" | "form16" | "other", ok, problem, details, payslip, form16 }
payslip: { month, gross, cuts, net, tds, pf, prof_tax, basic, hra }
form16:  { year, from, to, salary, other_employer, exempt, hra_exempt, lta_exempt, prof_tax, saved123, own_nps, employer_nps,
           health, interest, tds, employer_tax, new_regime }
```

- Whole rupees. `null` means not printed. Never a zero that is not on the paper.
- **A payslip counts only if gross, cuts and net are all printed and gross minus cuts is net, to the rupee.** They come from the column of this month's pay, not from a fixed, arrears or year-to-date column. The single amounts come from the same column.
- **Form 16** has one official layout. `salary` is line 1(d). `other_employer` is line 1(e), which only tells that another employer exists. `exempt` is the total of line 2. `tds` is the total deducted in Part A. `employer_tax` is "Net tax payable". It counts only if the lines add up: 1(a) + 1(b) + 1(c) = 1(d).
- Form 16 is never sent anywhere. A payslip that can't be read on the phone is sent to Sarvam only after a yes of its own.

### From papers to a year: `year.js`

```js
fromPapers({ payslips, forms }, year)
// { source, salary, tds, pf, prof_tax, basic, hra, exempt, interest, months, usual, twice, both, elsewhere, other_employer }
withMore(result, more, usual)   // { salary, tds }  after the person said how many other months bring a salary
```

- Only papers from the chosen year count. `elsewhere` names the other years.
- Form 16 papers are added up over employers, and payslips are then not used for salary and tax.
- Payslips are added up. The same month with the same amounts counts once (`twice`). The same month with different amounts counts twice, because it can be a second job, and is named (`both`).
- **Months without a paper are asked for, never filled in.** `usual` is the middle one of the payslips, offered as a start. Tax already cut is only what the papers show, and it is `null` as long as months are missing.

### What the app already knows

| Field | Filled from |
|---|---|
| Interest from banks | Interest in the bank statement, as an amount to edit, with the months it covers. It goes when the statement goes |
| A goal | "Can I buy a bike?" answered with "in 4 months" offers to write the goal down |

### Saying instead of typing

Every field for an amount has a small microphone. `amountSaid(text)` finds the amount in what was heard, in three languages, without a model. The amount stands in the field and can be changed.

"My salary is 60,000 now" changes the page after a yes, with before and after (`news(told, me)`). A new rent replaces the rent if the page knows it. If the page knows only the total of all costs, the app asks for the new total instead of guessing.

### Keeping it

The notebook lives in one browser. So it can be put on the home screen, and copied to another phone as a file. An iPhone forgets websites after about a week without a visit, unless they are on the home screen, and the app says so before anything is written.

Left out on purpose: joining several statements, because two accounts could be mixed up unseen.
