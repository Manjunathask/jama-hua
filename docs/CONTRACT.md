# Contract

What every part of Jama Hua? agrees on. The types are in `app/schemas.py`. If this page and the types differ, the types win and this page gets fixed.

**The worst mistake is a false accusation.** A line we did not find is not proof that money is missing. Most of the rules below exist for that reason.

## Words

| Word | Meaning |
|---|---|
| wage month | The month the salary is for, written `YYYY-MM` |
| cut | Employee PF taken from the pay for that month |
| arrived | Employee-share contributions in the passbook for that wage month, added up |
| deadline | The last day for the employer to pay: the 15th of the next month, unless EPFO moved it |
| show-by date | Deadline plus 15 days. The extra days are our own caution, not a legal rule |
| as-of date | The date the passbook is true for |

Money is whole rupees. Printed paise are rounded half up. Two amounts match when they differ by ₹2 or less. That is our own tolerance for rounding.

**Moved deadlines.** Wages for September 2026 were due by 31 October 2026 (EPFO circular of 13 October 2026).

## A value read from a paper

```json
{"value": 1800, "raw": "1,800.00", "confidence": 0.97, "confirmed": false,
 "box": {"page": 1, "x1": 0.61, "y1": 0.42, "x2": 0.70, "y2": 0.45}}
```

- `page` starts at 1. The box is a fraction of the upright picture, from its top left. It can be `null`.
- A value that was not found is `null` with confidence 0.
- A value is **clear** when the person confirmed it, or its confidence is at least 0.80. Otherwise it is **doubtful**.

We never ask Document AI for net pay, bank details, address or Aadhaar.

## Rules of the check

`app/engine.py` has one public function: `check(request: CheckRequest) -> CheckResult`. It is pure. It calls no model, no network and no clock.

**1. Which wage month is a row for?** Only rows of kind `contribution` count.
- Use the printed wage month when it is clear.
- A due month is one month after the wage month. "Due-Month 092025" is for wages of August 2025.
- If both are printed they must agree. If they do not, or neither is clear, the reason is `month_label_unclear`.
- If only a due month is printed and the credit date is before that month begins, the reason is `month_label_unclear`.

**2. Do the papers belong together?**
- Both UANs clear and different, or both names clear and plainly different: reason `different_person`.
- Both member IDs clear and different: reason `different_account`. The person cannot override this. The same company can give one worker two member IDs.
- Member IDs not both clear, and company names plainly different: ask `same_employer`. If the answer is no, the reason is `different_employer`.
- Ignore case, punctuation, spacing and words such as Pvt, Ltd, Private, Limited, M/s when comparing names. Allow initials and a different word order. Usual spellings of one name count as the same: Savitha and Savita, Lakshmi and Laxmi. Kavitha and Savitha do not.
- If both UANs are clear and equal, the names are not compared.

**3. Were all rows read?**
- If the printed yearly total of employee contributions is clear, the contribution rows must add up to it. If they do not, the reason is `rows_do_not_add_up`. If they do, the rows are proved complete.
- If no total is printed, nothing can be called missing or short until the person has looked. Ask `look_for_row` for that month. The browser shows the passbook around the place, and the person answers `no_line` or `line`. The answer `line` gives the reason `row_not_read`.

**4. Does the passbook cover the month?** A month is covered when either is true:
- there are contributions for an earlier and for a later wage month (`between_deposits`), or
- the printed financial year covers it. A passbook for 2026-2027 covers wages of April 2026 to February 2027. March sits on the edge, so it is covered only by `between_deposits`.

Otherwise the state is `not_covered`.

**5. As-of date.** The printed date if it is clear, otherwise the date the person gave. Never guess it from the last deposit. If neither exists but some deposit was credited after the show-by date, that is enough for that month. Otherwise ask `passbook_date`.

**6. State of each payslip month**

| State | When |
|---|---|
| `unclear` | The month or the amount on the payslip is doubtful. Ask `confirm_value` |
| `no_cut` | The payslip shows no PF cut |
| `arrived` | Arrived matches the cut |
| `arrived_late` | Arrived matches the cut, but the last credit came after the show-by date |
| `excess` | More arrived than was cut. Never counted as a problem, never offset against another month |
| `not_covered` | Nothing or too little arrived, and the passbook does not cover the month |
| `waiting` | Nothing or too little arrived, and the as-of date is on or before the show-by date |
| `unsure` | Nothing or too little arrived, and rule 3 or 5 still has an open question |
| `short` | Something arrived, less than the cut, and rules 3 to 5 are satisfied |
| `missing` | Nothing arrived, and rules 3 to 5 are satisfied |

`proof` says why we are allowed to say so: `between_deposits`, else `printed_date`, else `your_date`.

**7. Voluntary PF.** If a payslip shows voluntary PF, the cut is either PF alone or PF plus voluntary PF. If PF plus voluntary PF matches what arrived, use it. Otherwise ask `vpf_inside`. Never assume the smaller amount, because that could hide a real shortfall.

**8. A doubtful amount or month on a contribution row** that matters to a payslip month is asked with `confirm_value`.

**9. Two payslips for one month.** The same amount: count it once. Different amounts: both are `unclear`, and `confirm_value` is asked for the month of the second one.

**10. Verdict**, the first that applies:

| Verdict | When |
|---|---|
| `cannot_tell` | There is any reason from rules 1 to 3, or the passbook has no contributions (`passbook_empty`), or every month with a cut is `not_covered` (`wrong_year`) |
| `needs_answer` | There is any question |
| `missing` | At least one month is `missing` |
| `short` | At least one month is `short` |
| `nothing_to_check` | No payslip shows a PF cut |
| `all_arrived` | Every month with a cut is `arrived` or `arrived_late` |
| `waiting` | At least one month is `waiting`, and the rest have arrived |
| `partly_checked` | Anything else |

**11. Totals.** `gap` is the sum of the cut for each `missing` month and the difference for each `short` month. Nothing else is added or taken away. `months_checked` counts `arrived`, `arrived_late`, `short` and `missing`.

**12. Order.** Months are sorted oldest first. Questions are in the order they should be asked: `confirm_value`, `vpf_inside`, `same_employer`, `passbook_date`, `look_for_row`.

**13. Gaps without a payslip.** Wage months between the first and last contribution that have no row and no payslip are listed in `gaps_without_payslip`. They are not part of the verdict.

We say nothing about the employer's own share. The rules for it have too many exceptions to judge from these two papers.

## How questions are answered

| Question | The browser does this, then calls `/api/check` again |
|---|---|
| `confirm_value` | Sets `value` and `confirmed: true` at `target` in its own copy of the paper |
| `vpf_inside` | Sets `answers.vpf_inside[payslip_id]` |
| `same_employer` | Sets `answers.same_employer` |
| `passbook_date` | Sets `answers.passbook_date` |
| `look_for_row` | Sets `answers.looked[month]` |

## Routes

| Route | In | Out |
|---|---|---|
| `GET /api/health` | | `{"ok": true, "live": true}` |
| `POST /api/papers` | form: `kind`, `lang`, `file` (1 for a payslip, 1 to 3 pictures for a passbook) | `202 {"paper_id": "..."}` |
| `GET /api/papers/{paper_id}` | | `PaperReply` |
| `POST /api/check` | `CheckRequest` | `CheckReply` |
| `POST /api/speech` | `SpeechRequest` | `audio/mpeg` |
| `POST /api/ask` | form: `token`, `lang`, and `audio` or `intent` | `AskReply` |
| `POST /api/note` | form: `audio`, `lang` | `NoteReply` |
| `POST /api/letter` | `LetterRequest` | `LetterReply` |

- `paper_id` is the Sarvam job ID and the kind, signed by the server, good for one hour. The server keeps nothing in memory between requests, because Vercel may answer the next request from another machine.
- `token` holds the whole `CheckResult`, signed by the server, good for 12 hours. `/api/ask` and `/api/letter` accept only a token, so a changed result cannot become a letter.
- `sig` is the server's signature of one sentence and its language. `/api/speech` refuses any other text. The note has a `sig` too, and `/api/letter` takes it only with that signature (`note_sig`). So nobody can use the app as a free translator or voice service.
- A request is at most 4 MB in all. Recordings are at most 25 seconds.
- Errors are `{"error": "<code>"}` with a fitting HTTP status. Codes: `too_big`, `wrong_type`, `bad_request`, `limit_reached`, `no_credit`, `not_configured`, `could_not_read`, `could_not_hear`, `bad_signature`, `expired`, `upstream`.
- Every route sends `Cache-Control: no-store`. Nothing from a paper, a voice or a letter is ever logged.

## Languages

`en-IN hi-IN kn-IN ta-IN te-IN ml-IN mr-IN bn-IN gu-IN pa-IN od-IN`

- `app/strings/<code>.json` holds every sentence the server speaks. `public/strings/<code>.json` holds every label on screen.
- Every file has exactly the keys of the English file and the same `{placeholders}`. A test checks this.
- Amounts are written as `₹1,800`, with Indian grouping.

## What a model may and may not do

- Document AI reads values. It does not decide anything.
- Sarvam Prism picks one of the listed intents, with a probability. Below 0.60 the app says it did not hear well.
- Every sentence with a month, an amount or a name is a fixed template filled by code. No language model writes or changes them.
