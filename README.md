# First Salary

**You start to earn, and the money just lies in the bank. First Salary is the elder sister who has been through it. Tell her in one sentence what comes in, what goes out and what is lying there. She writes your page: what is left, what to keep safe, and what to do next.**

**Try it on your phone: [firstsalary.vercel.app](https://firstsalary.vercel.app)** · **[Watch it in two minutes](https://firstsalary.vercel.app/video/)**. No sign-up. The pages are in English, हिन्दी and ಕನ್ನಡ, and you can talk to it in ten Indian languages.

![An open school notebook. On the cover: First Salary, name Asha, subject My money. On the page, in pen: 50,000 comes in, 30,000 goes out, 20,000 is left over. "If the salary stopped today, this would last you about 6 months." Safety money is ticked. Next step, marked in yellow: give 90,000 a job.](public/first/share.png)

Made for the Sarvam Year-End Hackathon 2026, track Save More Money.

## Why

In my first IT job I earned ₹50,000 a month, and it was just lying in the bank. First Salary is meant to solve exactly that.

Most apps for this answer "where did my money go?" This one starts with the question that comes before it: "what am I supposed to do with it?"

## The first two minutes

1. **Say it.** "I get 50 thousand. Rent and food take 22, I send 8 home, and 1.8 lakh is in the bank." In English or in any of ten Indian languages. None has to be chosen first.
2. **Check it.** The app writes down what it heard and asks "Did I hear you right?" An amount it isn't sure about is marked.
3. **Four taps.** Any card bill left over? Money sent home? Loan instalments? Will your income go on like this?
4. **Your page.** What is left each month, how long the money would last without a salary, and one next step with the reason and the sum behind it. If money is just lying around, it says what that costs: "Five years like this would cost you about ₹1,75,000."

![Three screens. A sentence in Kannada became three amounts. Asha's page with her next step. Two questions with answers: "Can I buy a phone for 40,000?" and "What happens if I pay only the minimum due?"](docs/pictures/first-talk.png)

## What else it does

- **Ask anything.** "Can I buy a phone for 40,000?" is answered from your own page, and never at the cost of your safety money. "What is an FD?" is explained in two or three sentences, in the language of the question.
- **Where it goes.** Open a bank statement as PDF. It is read on the phone and never uploaded. See a usual month, what repeats, and what the bank charges. Then ask: "How much did I spend on snacks last month?"
- **Income tax from your papers.** Add your Form 16 or payslips and the page fills itself. They are read on the phone. If Form 16 holds the employer's own tax sum, the app works it out again with the same numbers and says whether both agree. Months without a payslip are asked for, never guessed. Then: the whole sum line by line, whether you must file, until when, and how to do it yourself for free.
- **Just say what changed.** "I got a raise, it's 60 thousand now" changes the page after a yes. Every field for an amount has a small microphone too.
- **When will you need this money?** What people use for tomorrow, for three years and for twenty, what can go wrong, and what 1,000 a month becomes. The same page for everyone.
- **Payday reminder** in your phone's own calendar, goals, and a check whether your PF really arrives ([Jama Hua?](docs/pf/README.md)).

![Three screens: a usual month with marker bars, the tax sum line by line, and the page "When will you need this money?"](docs/pictures/first-more.png)

## Five rules

1. **The model listens and explains. Plain code does every sum.** The rules are in [plan.js](public/first/plan.js) and [tax.js](public/first/tax.js), and were agreed in [CONTRACT.md](docs/CONTRACT.md) before they were written.
2. **It never says yes on half an answer.** If something that matters is missing, it asks for that first.
3. **It never picks for you.** No fund, share, policy or bank is ever recommended. Texts about investing are the same for every reader, word for word. SEBI-registered advisers exist for personal advice, and the app says how to find one.
4. **Every rate has a source and a date.** They are all in [facts.js](public/first/facts.js), checked on 28 December 2026. More in [docs/facts](docs/facts).
5. **It says when it doesn't know.** A statement whose payments don't add up from the first balance to the last is refused, not guessed.

## Where Sarvam is used

| Product | What it does here | Code |
|---|---|---|
| Saaras v4 | Hears ten Indian languages and English without asking which one | [sarvam_api.py](app/sarvam_api.py) |
| Sarvam 105B | Turns a sentence into amounts, and a question into a search that runs on the phone. Explains money words from checked notes | [hearing.py](app/hearing.py), [first.py](app/first.py) |
| Sarvam Prism | Decides in one call what is asked, about which subject, and whether someone sounds hopeless. Also reads every written explanation before it is shown | [topics.py](app/topics.py) |
| Bulbul v4 Flash | Reads the page and the answers aloud, one voice per language | [words_first.py](app/words_first.py) |
| Document AI | Reads payslips that the phone can't, such as photos, and the papers of the PF check | [payslips.py](app/payslips.py) |

How mistakes are caught:

- Every amount is held against the numbers that were really said. "Rent and food take 25,000" must not become 50,000. If something doesn't match, the sentence is read again, and what stays doubtful is marked.
- "Dedh lakh", "sava do lakh" and "ಒಂದೂವರೆ ಲಕ್ಷ" are turned into digits by a small table, not by a model.
- An explanation is shown only if all its numbers are in our notes and Prism finds no advice and no invention in it. Otherwise the checked text itself is shown.

## What leaves the phone

| | |
|---|---|
| Your page, goals and tax | Stay in your browser. There is no account and no database |
| Your bank statement | Never leaves. Turn on flight mode and open one: it still works. The page may only talk to our own server, and the browser enforces that |
| What you say or type | Goes through our server to Sarvam. We don't store it |
| Sentences that are read aloud | Only after you say yes, and separately for amounts from your statement |
| Payslips and Form 16 as PDF | Read on the phone, like the statement. The app never offers to send a Form 16 |
| A photo of a payslip | Only after a yes for that photo. Sarvam keeps it for up to 45 days, and the app says so first |

"Tear everything out" empties the notebook. Nothing stays behind.

## What has been tested, and what has not

| What | Result |
|---|---|
| 45 descriptions of someone's money, written by another author who had not seen mine | 42 fully right, no wrong amount. In the other three, "I have none" was not noted, and the app then asks |
| 60 questions by the same author | 58 understood |
| Bank statements in 17 made-up layouts, printed as 29 PDFs | All 3,264 payments right. With a row missing or a digit changed, all refused |
| Amounts spoken by the voice and heard again, in three languages | All right |
| The same sentence and two questions in Tamil, Telugu, Malayalam, Marathi, Bengali, Gujarati, Punjabi and Odia ([run_languages.py](eval/run_languages.py)) | All 48 amounts right, typed and spoken by a synthetic voice, and all 16 questions understood. It's one sentence per language, so a first sign, not a proof |
| Payslips and Form 16 in 17 made-up layouts, printed as PDF | All read right. With a digit changed or a page missing, refused |
| Rules for the page, the tax and the papers | 263 tests, among them 16 worked tax cases and eleven made-up people |
| Server | 456 tests |

Another model, GPT-6.3 Astra, reviewed the plan before the first line of code and the finished app after it. It found 20 problems. The worst: card dues were promised to end that never would, and a late tax return showed a refund where money was due. Every one led to a change. The sums, the reading of amounts and the server also got a test for it; what happens on the screens was checked by hand.

Not tested yet: a statement from a real bank, and payslips from real employers. The layouts follow real ones, but every bank is a little different. If yours is refused, the message shows which headings were found, and nothing of what is in it.

## Limits

- It is for people with a salary. Tax covers salary and bank interest up to 50 lakh, for people under 60 who live in India.
- It teaches. It is not a financial adviser, and says so on the first page.
- All people, statements and payslips in this repository are made up.

## Run it yourself

```
python -m venv .venv
.venv/bin/pip install ".[dev]"
echo SARVAM_API_KEY=your-key > .env
.venv/bin/uvicorn app.main:app --port 8000
```

Tests: `pytest` and `node --test "tests/first/*.test.mjs"`. The key stays on the server and in `.env`, which is never committed.
