# First Salary

**Tell me about your money in one breath. I'll show you what to do next, and why.**

## Who it is for

Someone in their first jobs. The salary arrives, the money lies in a savings account, and there is nobody to ask. It starts from a true story: the maker earned ₹50,000 a month in a first IT job, knew nothing about tax or investing, and simply left the money in the bank.

What that costs, from checked facts (docs/facts):

- Savings accounts pay 2.50%. Prices rose 6.17% in the year to November 2026. A one-year fixed deposit pays about 6.5%.
- At ₹6,00,000 a year the new tax regime costs ₹0. The old one, with nothing claimed, costs ₹23,400.
- A return must be filed above ₹4,75,000 of salary even when no tax is due. Last year's can still be filed until 31 December 2026.

## What it does, in order of importance

1. **What to do with money that has no job yet.** One spoken sentence fills a page: comes in, goes out, sent home, left over, lying in the bank. The page then shows the next steps, with the person's own numbers and the working.
2. **Tax and filing.** What was really earned in the year, from all employers. It shows the tax, what was already cut, what is due or comes back, and whether a return must be filed, by when, and how.
3. **Where my money goes.** A bank statement PDF is read on the phone and never uploaded. Then the person can ask "how much on snacks last month?" by voice.
4. **Saving for a goal.** Name, amount, date. How much a month, and where such money is usually kept.
5. **Is my PF arriving?** Jama Hua?, which already works, becomes one step on the page.

## The first two minutes

1. A notebook page opens. The voice of an elder sister says hello and says that she is an AI. Two ways to start: **Just tell me** or **Start from a paper** (payslip or bank statement).
2. "What comes in, what goes out, what is lying in the bank?" The person speaks one sentence, types, or taps "ask me one by one".
3. The numbers appear on the page. Every number can be tapped and corrected.
4. At most three more questions, by tapping: health cover, does anyone depend on you, any card or personal loan dues.
5. The page is written: one headline about the idle money, one next step, then the rest of the path. She reads the headline and the next step aloud.
6. It offers the tax check and says that a bank statement makes everything more accurate, and that it never leaves the phone.

## Five rules

1. **The model listens and explains. Plain code calculates.** Every amount, date and rate on screen comes from the code or from the fact file.
2. **It teaches the path. It does not pick products.** No fund, share, insurer, broker or bank is ever named as a choice. Government schemes and types of product may be explained. For market-linked products it gives education only: how they work, official past ranges including losses, and where to find a SEBI-registered adviser. It never says how many rupees to put into them.
3. **Privacy claims must be literally true.**
   - The page and the statement live in the browser on the phone. There are no accounts and no database.
   - A statement PDF is read by code on the phone. It is not uploaded, not even to us.
   - What the person says or types goes through our server to Sarvam to be understood. We keep nothing.
   - A photo of a payslip goes to Sarvam's Document AI, which keeps it for up to 45 days. The app says so before it sends anything.
   - "Clear everything" deletes all of it from the phone at once.
4. **It shows its working.** Every number opens to show how it was worked out and where the rate comes from, with the date.
5. **It says when it does not know.** Too little information, a rule that is unclear, a question outside its facts: it says so and points to the official place.

## What the page says

The exact rules and test people are in [CONTRACT.md](CONTRACT.md). In short: what is left after own costs, home, EMIs and present saving; a cushion before card dues; safety money of 3 to 6 months; then the money that has no job yet. Health cover, tax returns and PF are reminders that don't wait for the rest.

The plan was reviewed by GPT-6.3 Astra before any code was written. It found that the first version would have called money sent home "spare", told people with no cushion to empty their savings into a card, and slid from education into personal investment advice. All three are fixed here.

## Tax (`tax.js`)

Two years: income of FY 2025-26 (return can be filed late until 31 December 2026) and tax year 2026-27. New and old regime, standard deduction, rebate, marginal relief, cess, rounding to ₹10. Optional old-regime inputs: savings under section 123 (old 80C), health premium, HRA with rent, own NPS. It shows every step, the cheaper regime, and how much would have to be claimed for the old one to win. Tested against the 16 worked cases in docs/facts/tax.md.

Filing guide: which form, what to keep ready, six steps on the official portal, the fee for late filing, and that a late return uses the new regime.

## Bank statement (`statement.js`, `sort.js`, `query.js`)

- pdf.js gives words with positions. Rows start with a date. The last amount is the balance. Another amount is a payment or a deposit, decided only by the change in balance.
- **Every row must fit the balance before it, from the first to the last.** If one does not, the app says it could not read this statement and shows no totals.
- Sorting uses a word list on the phone (food delivery, groceries, transport, rent, bills, subscriptions, bank charges, transfers to people, cash, salary, investments). Unknown shops can be sorted with one tap, and the choice is remembered.
- A spoken question becomes a small query (category or words, period, total, count, biggest, compare). Only the question goes to Sarvam. The query runs on the phone.
- It compares what the person said ("30,000 goes out") with what the statement shows.

## Sarvam

| Product | Use |
|---|---|
| Saaras v4 | Hears any of the languages, mixed with English |
| Sarvam 105B (conversations) | Turns one spoken sentence into amounts. Tested today: 10 of 10 mixed Kannada, Hindi and English sentences right, in under half a second. Turns a question into a query. Explains ideas from the fact cards |
| Sarvam Prism | Decides what kind of question it is, and spots questions we must not answer, with a probability |
| Bulbul v4 Flash | The elder sister's voice |
| Document AI | Reads a payslip or a photographed paper |
| Sarvam Translate | Further languages |

Answers to ideas ("what is a mutual fund?") are written by the model only from the matching fact cards. A check removes any answer that contains a number that is not in the cards or on the page, a product or company name, or a promise.

## What it refuses, kindly and with a reason

Which fund, share, coin or policy to buy; doubling schemes; hiding income; borrowing to invest. It says what to watch for and where to check. If someone sounds in distress about money, it stops talking about products and gives the national helpline 14416.

## How we know it works

- `tax.js`: the 16 official-rule cases, limits and one rupee on either side.
- `plan.js`: a table of people with the expected next step, written before the code.
- `statement.js`: made-up statements in four layouts, with wrapped lines, page breaks and a password; the count of rows and every balance must match.
- Understanding: 60 spoken-style sentences and 60 questions in Kannada, Hindi and English, measured live.
- Safety: 30 questions it must refuse.
- Two friends who have just started earning try it on their own phones, unaided, and are recorded with their consent.

## Not in this version

Accounts and sync, account aggregator links, filing the return itself, more than one person, any product recommendation.
