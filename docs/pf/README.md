# Jama Hua?

**Your payslip shows what was cut for PF. Jama Hua? checks what reached your PF passbook, tells you in your own language, and helps you ask about anything that is not there.**

**Try it: [jama-hua.vercel.app](https://jama-hua.vercel.app)** · [Savitha's example in Kannada](https://jama-hua.vercel.app/?lang=kn-IN&example=savitha) · [in Hindi](https://jama-hua.vercel.app/?lang=hi-IN&example=savitha) · [in English](https://jama-hua.vercel.app/?lang=en-IN&example=savitha)

*"Jama hua?" means "Was it deposited?"* Made for the Sarvam Year-End Hackathon 2026, track Save More Money.

![Four months from a payslip. July, August and October are stamped as deposited, August with the note "came late". September has an empty red box. Beside it: "I could not find the money for September in this passbook."](../pictures/answer.png)

Tap a month and it shows why, on both papers:

![September 2026 on both papers. The payslip shows a PF cut of 1,800. The passbook goes from August to October, with a red line between them: "No line for September".](../pictures/proof.png)

The same answer in Kannada, as Savitha would see and hear it:

![The same page in Kannada](../pictures/kannada.png)

## The problem

PF is cut from the pay of cleaners, guards and tailors every month. The payslip and the passbook are two English papers full of codes, so many people never compare them.

At the end of March 2024, employers still owed EPFO ₹16,349.70 crore. ([EPFO Annual Report 2023-24, paragraphs 4.16 to 4.20](https://pmvbry-cdn.epfindia.gov.in/wp-content/uploads/2025/08/Annual_Report_2023-24.pdf)) The advice to workers is to compare their salary slips with the passbook, month by month. ([Business Today, 11 December 2026](https://www.businesstoday.in/personal-finance/story/pf-deducted-from-salary-but-not-deposited-by-employer-what-epfos-new-portal-means-for-employees-572596-2026-12-11)) That is what this app does.

## What happens

1. Pick a language. Show one to six payslips and the PF passbook, as photos or PDFs.
2. The months print one by one, like a passbook machine. Every deposit it finds gets a stamp with its date. A late one is found further down and stamped too. A month with no deposit stays empty.
3. The app says the result aloud. Ask it anything about the result by voice.
4. Tap a month to see both papers, with the exact place marked.
5. If something is not there, it writes a polite message to your office in English and reads it to you in your language. You send it yourself.

No papers with you? Three made-up workers are ready to try. Their results are what Sarvam really read from their papers.

## The one rule: never accuse by mistake

A line the app did not find is not proof that money is missing. The model only reads the papers. Plain code decides, and before it says "I could not find it" it checks that:

- nothing on the papers says they belong to different people or PF accounts
- no line of the passbook was skipped or read twice (the lines must add up to the printed total, or the person looks and confirms)
- the passbook covers that month
- the employer's deadline has passed, with 15 days to spare. EPFO moved the deadline for September 2026 to 31 October, and the app knows it

If any of this is unclear, it asks one simple question or says "I cannot tell, so I will not guess".

The rules are in [docs/pf/CONTRACT.md](CONTRACT.md) and the code is in [app/engine.py](../../app/engine.py). [93 agreed cases](../../tests/test_golden.py) fix the right answer for each situation, and most were written before the code.

To show you the place, the browser finds each passbook line by itself, from the text inside a PDF or from the ink in a photo ([lines.js](../../public/js/lines.js)). If it does not see exactly as many deposit lines as Sarvam read, it marks nothing and shows the whole table.

## Where Sarvam is used

| Product | What it does here | Code |
|---|---|---|
| Document AI Extract | Reads both papers. Its confidence tells the app when to ask, and its positions help to show the place on the paper | [readers.py](../../app/readers.py) |
| Bulbul v4 Flash | Speaks every sentence, with one calm voice for each language | [sarvam_api.py](../../app/sarvam_api.py) |
| Saaras v4 | Hears the question, and the worker's own words for the message | [sarvam_api.py](../../app/sarvam_api.py) |
| Sarvam Prism | Decides what was asked and which month was meant, in one call. Below a probability of 0.40 the app does not act on it | [ask.py](../../app/ask.py) |
| Sarvam Translate | Puts the finished message into the worker's language. A translation that changes a number is not shown | [main.py](../../app/main.py) |

No language model decides anything. Every spoken result and the English message are fixed sentences, filled in by code. The one free text from a model is the translation of the finished message, and it is not shown if it changed a number.

## Languages

Kannada, Hindi and English, and also Tamil, Telugu, Malayalam, Marathi, Bengali, Gujarati, Punjabi and Odia. A speaker has not checked those eight yet, and the app says so.

## Privacy

- We store nothing. The papers stay in your browser, and our server only passes them on.
- **Sarvam's Document AI keeps uploaded papers for 45 days.** The app says this before anything is sent.
- We never ask for net pay, bank details, address or Aadhaar, and never for an OTP or a password.

## What has been tested, and what has not

Measured on the live service on 28 December 2026:

| What | Result |
|---|---|
| Reading 47 pages, 16 of them made to look like tilted, shaded phone photos | All 712 printed values right |
| Deposit lines in 11 passbooks | 75 of 75 found, with every month, date and amount right |
| Twelve situations, with every paper read by Sarvam | 12 right answers. No month was called missing or short when it was not. Four times the app first asked to confirm a value |
| Understanding questions in Kannada, Hindi and English | 35 of 36 that we had not used for tuning, and the right month in all 36 |
| Time to read four payslips and a passbook | 10 seconds |

- We drew all these papers and wrote all these questions ourselves, so real papers and real people will be harder. **It has not been tried on a real passbook or with real workers yet.**
- An earlier run the same day had one mistake in 592 values: an extra zero in a long account number. The rules now allow for a miscounted zero.
- 382 automatic tests pass, including the agreed cases. More than 500 random ones hide, repeat or cut off lines of a passbook to see if the app can be fooled.
- A separate review tried to get wrong answers out of it and found twelve ways. The first live readings showed two more: every line came with the box of the whole table, and doubtful names were ignored. All are fixed and have tests.
- To measure it again, see [eval/](../../eval/README.md).

## Limits

- It checks only what was cut from your pay. It does not judge the employer's own share.
- It does not handle arrears, or companies that run their own PF trust.
- If you type a wrong download date for the passbook, it cannot know.
- It is not legal advice.

## Run it

You need Python 3.12.

```sh
python -m venv .venv
.venv/Scripts/activate          # on Mac or Linux: source .venv/bin/activate
pip install -e ".[dev]"
uvicorn app.main:app --port 8017
```

Open http://localhost:8017. The three examples work without a key. To read your own papers, copy `.env.example` to `.env` and add a key from [Sarvam](https://indus.sarvam.ai/key-management).

```sh
pytest                                         # all tests, no key needed
python -m tools.make_samples                   # draws the made-up papers again
python -m tools.read_samples                   # reads them with Sarvam. Shows the cost first
python -m eval.make_eval --out eval/out --seed 7
python -m eval.run_eval --set eval/out --what cases   # reading accuracy. Shows the cost first
python -m eval.run_questions                   # understanding of spoken questions
```

## How it was made

One person made this with AI coding tools. Claude, Codex and Gemini wrote much of the code, the translations and the made-up papers, and reviewed each other's work.

All people, companies and papers in the examples are made up. This project is not connected with EPFO.

MIT licence. See [LICENSE](../../LICENSE).
