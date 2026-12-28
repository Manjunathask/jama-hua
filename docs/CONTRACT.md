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
- A box with `"wide": true` is only the area that holds the value. Sarvam often gives every passbook row the box of the whole table.
- Months and dates are read exactly as printed, and code turns them into values. A label that names two months names none.
- A value that was not found is `null` with confidence 0.
- A value is **clear** when the person confirmed it, or its confidence is at least 0.80. Otherwise it is **doubtful**.

We never ask Document AI for net pay, bank details, address or Aadhaar.

## Rules of the check

`app/engine.py` has one public function: `check(request: CheckRequest) -> CheckResult`. It is pure. It calls no model, no network and no clock.

**1. Which wage month is a row for?** Only rows of kind `contribution` count. The reader accepts "Cont.", "Contribution" and "Contributions".
- Use the printed wage month when it is clear.
- A due month is one month after the wage month. "Due-Month 092026", "Due Month 09/2026" and "Due-Month 09-2026" are all for wages of August 2026. The same numeric formats work for a printed wage month.
- If both are printed they must agree. If they disagree, neither is clear, or the particulars mention a due month that cannot be read, the reason is `month_label_unclear`.
- A credit before the first day of the wage month also gives `month_label_unclear`. If only a due month is printed, the credit must be on or after the first day of that due month.

**2. Do the papers belong together?**
- Doubtful names and numbers count here too. They cannot settle anything, but if they contradict another paper the check stops.
- Compare people first across all papers. Equal UANs settle it for that pair. Otherwise different clear UANs or plainly different names give `different_person`. A doubtful UAN alone does not split two papers with the same name.
- Compare the payslips with each other. Different member IDs or plainly different company names give `two_jobs`. No answer can join two jobs.
- Compare the one job with the passbook. Different member IDs give `different_account`. The same company can give one worker two member IDs.
- Two member IDs that differ only in how many zeros stand in a row prove nothing either way, because a run of zeros is easily miscounted. Then the company names decide.
- Ask `same_employer` only when comparing a payslip with the passbook, their member IDs prove nothing and their company names plainly differ. A no gives `different_employer`.
- Ignore case, punctuation, spacing and words such as Pvt, Ltd, Private, Limited, M/s when comparing names. Allow initials and a different word order. Usual spellings of one name count as the same: Savitha and Savita, Lakshmi and Laxmi. Kavitha and Savitha do not.

**3. Were all rows read?**
- Two contribution rows count as a repeated reading if their boxes on the same page overlap vertically by more than half the smaller height (wide boxes do not count), or if their wage month, employee amount and credit date match. Treat two absent dates alike for this check. Stop with `rows_do_not_add_up` even if the total matches. Separate instalments on different dates are added.
- Yearly totals and closing balances have kind `total`. Only the employee share on "Total Contributions for the year" can supply the yearly total. Compare it with the separate total field. Use the line if the field is absent. If they disagree, keep the reading that disagrees with the sum of the contributions.
- A clear yearly total must match the clear contribution amounts exactly, without the ₹2 tolerance. A mismatch gives `rows_do_not_add_up`. Resolve doubtful amounts before trusting the sum.
- A row still marked `other` with a positive employee share gives `row_not_read`, even if the total matches.
- Without a clear total, before calling a covered month missing or short, ask `all_pages` once if the month is outside a pair of deposits. A no gives `pages_missing`. A yes lets the check continue. A month between deposits skips this question.
- Without a clear total, ask `look_for_row` for each such month, including months between deposits. Show the nearby rows. Ask about another line if some money arrived. The answer `line` gives `row_not_read`. Only `no_line` lets the check continue.

**4. Does the passbook cover the month?** Check the printed financial year first when assessing a possible gap.
- For 2026-2027, only wages from March 2026 through March 2027 are in range. April 2026 through February 2027 are covered. Each March needs a deposit on both sides.
- Only wage months inside the range can supply `row_before` and `row_after`. They are the original row indices of the nearest earlier and later wage months. Both are needed for `between_deposits`. A late credit for an older year cannot extend the range.
- A doubtful financial year counts if every deposit is for a month inside it, not counting the two Marches.
- Without a financial year, use all contribution rows and require `between_deposits`.

Otherwise the state is `not_covered`.

**5. As-of date.** Use the clear printed date first, then the date the person downloaded the passbook from EPFO. Never guess it from the last deposit. Without a date, a clear credit after the show-by date is enough for that month. Otherwise ask `passbook_date` once. If the date is needed and `answers.date_unknown` is true, stop with `date_unknown`.

**6. State of each payslip month**

| State | When |
|---|---|
| `unclear` | The month or amount is doubtful, voluntary PF needs an answer, or the payslips disagree under rule 9 |
| `no_cut` | The payslip shows no PF cut |
| `arrived` | Arrived matches the cut |
| `arrived_late` | Arrived matches the cut, but the last credit came after the show-by date |
| `excess` | More arrived than was cut. Never counted as a problem, never offset against another month |
| `not_covered` | Nothing or too little arrived, and the passbook does not cover the month |
| `waiting` | Nothing or too little arrived, and the as-of date is on or before the show-by date |
| `unsure` | Nothing or too little arrived, and rule 3 or 5 still has an open question |
| `short` | Something arrived, more than ₹2 below the cut, and rules 3 to 5 and the confirmations in rule 8 are satisfied |
| `missing` | Nothing arrived, and rules 3 to 5 are satisfied |

`proof` gives the evidence for a gap. Use `between_deposits` first, then `your_date` for a download date supplied by the person, otherwise `printed_date` for a printed date or later credit.

`MonthResult.late` is independent of the amount and state. It is true if any clear credit date is after the show-by date, false if every date is clear and in time, and null if nothing arrived or dates are unreadable with no known late credit. The `came_late` answer names all late months, including short ones. If none is known late but a deposit date is unclear, say so. The totals still count states.

**7. Voluntary PF.** A nonempty `vpf_cut.raw` with a null value needs `confirm_value`. If the payslip shows voluntary PF, the cut is either PF alone or PF plus voluntary PF. If PF plus voluntary PF matches what arrived, use it. Otherwise ask `vpf_inside`.

**8. Confirming values.** Ask `confirm_value` for a doubtful payslip amount or month and for doubtful contribution readings that matter to the check. Before calling a month short, require the person's confirmation of the PF cut and any voluntary amount added to it, even for clear readings. Unless a clear yearly total adds up, also confirm each deposit for that month in row order. Ask for one value at a time and check again after each answer.

**9. Two payslips for one month.** Count the same amount once. For different amounts ask `confirm_value` for the month on the second slip. If the person confirms the same month, leave both `unclear`, explain once why the month was left out and give the rest of the result. Do not ask again.

**10. Verdict**, the first that applies:

| Verdict | When |
|---|---|
| `cannot_tell` | There is any reason from rules 1 to 5, or the passbook has no contributions (`passbook_empty`), or every month with a cut is `not_covered` (`wrong_year`) |
| `needs_answer` | There is any question |
| `missing` | At least one month is `missing` |
| `short` | At least one month is `short` |
| `nothing_to_check` | No payslip shows a PF cut |
| `all_arrived` | Every month with a cut is `arrived` or `arrived_late` |
| `waiting` | At least one month is `waiting`, and the rest have arrived |
| `partly_checked` | Anything else |

**11. Totals.** `gap` is the sum of the cut for each `missing` month and the difference for each `short` month. Nothing else is added or taken away. `months_checked` counts `arrived`, `arrived_late`, `short` and `missing`.

**12. Order.** Sort months oldest first. Ask in this order — `confirm_value`, `vpf_inside`, `same_employer`, `passbook_date`, `all_pages`, `look_for_row`. Every question has spoken words. Ask the person to type an unreadable amount or deposit, choose an unreadable month, or confirm a doubtful zero cut.

**13. Gaps without a payslip.** Wage months between the first and last contribution that have no row and no payslip are listed in `gaps_without_payslip`. They are not part of the verdict.

We say nothing about the employer's own share. The rules for it have too many exceptions to judge from these two papers.

## How questions are answered

Set `answers.passbook_id` to the current passbook's `id` when answering. Clear old passbook answers when replacing it. If the ID is set and differs, the check ignores `passbook_date`, `date_unknown`, `same_employer`, `all_pages` and `looked`. An omitted ID keeps the old behaviour. Voluntary PF answers stay with each payslip.

| Question | The browser does this, then calls `/api/check` again |
|---|---|
| `confirm_value` | Sets `value` and `confirmed: true` at `target` in its own copy of the paper |
| `vpf_inside` | Sets `answers.vpf_inside[payslip_id]` |
| `same_employer` | Sets `answers.same_employer` |
| `passbook_date` | Sets `answers.passbook_date` to the EPFO download date or sets `answers.date_unknown` to true (default false). While true, this flag overrides any previous answer about the date |
| `all_pages` | Sets `answers.all_pages` to true or false (default null) |
| `look_for_row` | Sets `answers.looked[month]` |

## Routes

| Route | In | Out |
|---|---|---|
| `GET /api/health` | | `{"ok": true, "live": true}` |
| `POST /api/papers` | form: `kind`, `file` (1 for a payslip, 1 to 3 pictures for a passbook) | `202 {"paper_id": "..."}` |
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
- Sarvam Prism picks one of the listed intents and the month that was named, each with a probability. Below 0.40 for the intent, the app says these papers do not tell it that. A month needs more than 0.50, or it is ignored.
- A question about one month gets the state of that month. "Why is it missing?" gets the general answer only if that month is missing or short.
- Every sentence with a month, an amount or a name is a fixed template filled by code. No language model writes or changes them.
