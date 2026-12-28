# Jama Hua? The plan

*"Jama hua?" means "Was it deposited?"*

## What it is

**Your payslip shows what was cut for PF. Jama Hua? checks what reached your PF passbook, tells you in your own language, and helps you ask about anything that is not there.**

You show it two papers: your payslips and your PF passbook. It goes month by month.

## Who it is for

Savitha cleans offices at a tech park in Bengaluru. She works for a contractor. Her payslip shows PF of 1,800 rupees cut every month. The payslip and the passbook are both in English, so she has never compared them.

Savitha is made up. The problem is not:

- At the end of March 2024, employers still owed EPFO Rs 16,349.70 crore, and companies with their own PF trusts Rs 4,470.65 crore. ([EPFO Annual Report 2023-24, 4.16 to 4.20](https://pmvbry-cdn.epfindia.gov.in/wp-content/uploads/2025/08/Annual_Report_2023-24.pdf))
- On 10 December 2026 EPFO opened an online page where employers can answer alerts about unpaid PF. Workers are advised to compare their salary slips with the passbook, month by month. ([Business Today, 11 December 2026](https://www.businesstoday.in/personal-finance/story/pf-deducted-from-salary-but-not-deposited-by-employer-what-epfos-new-portal-means-for-employees-572596-2026-12-11))
- Since 1 November 2026 a worker can get the passbook on WhatsApp. ([Kotak811 guide](https://www.kotak811.bank.in/insights/epfo/epfo-whatsapp-service-explained))

## The one rule

**The worst mistake is a false accusation.** So:

1. The model reads the papers. **Code decides**, with rules that can be tested.
2. A line we did not find is not proof. We first check that no line was skipped, that the passbook covers the month, and that enough time has passed.
3. Every amount can be seen on the paper it came from.
4. If the papers cannot settle it, the app says so and says what is needed.
5. It says "I could not find it in this passbook". It never says anyone stole anything.

## The minute that matters

1. Savitha picks Kannada and shows four payslips and a passbook.
2. The months print one by one, like a passbook machine. July gets a violet stamp: deposited.
3. August prints, and the stamp hangs in the air. The app finds August's money further down the passbook, credited on 12 October. The stamp lands. Late, but there.
4. September prints. Nothing lands. October gets its stamp.
5. The voice says in Kannada: "August came late. I could not find the money for September in this passbook. Your payslip shows that 1,800 rupees was cut. This may only be a delay. Ask your office about it first."
6. She taps September and sees it herself: 1,800 on the payslip, and August and October next to each other in the passbook with nothing between.
7. One tap writes a polite message to her office, in English, and reads it to her in Kannada.

## Scope

| First, and it must be excellent | Then, if the first part is solid | Not now |
|---|---|---|
| Read payslips and passbook | Ask questions by voice | Logins, storing papers |
| The check, with every rule in the contract | Eight more languages | Sending anything for the user |
| Stamps, proof, spoken answer | Add your own words to the message | Employer's share, arrears, PF trusts |
| Kannada, Hindi, English | Message to EPFO | SMS, tax |
| The message to the office | Cover private details before sending | |
| Three made-up workers to try | | |

## Sarvam products, and why each is needed

| Product | Job |
|---|---|
| Document AI Extract | Reads both papers, with a confidence and a position for every value |
| Bulbul v4 Flash | Speaks the answer |
| Saaras v4 | Hears a question, or what happened in the worker's own words |
| Sarvam Prism | Picks which question was asked, with a probability |
| Sarvam Translate | Puts the finished message into her language, so she knows what she is sending |

## How it is built

Python and FastAPI on Vercel. Plain HTML, CSS and JavaScript. No database.

The browser keeps the papers. Our server passes them to Sarvam to be read and keeps nothing. Sarvam's Document AI keeps uploads for 45 days by default, and the app says this before anything is sent.

## How we prove it works

- At least 30 fixed cases for the rules, written before the code.
- Made-up papers in several layouts, clean and as bad phone photos, read by the live service. We report how many pages were tested, how often each value was right, how often the final answer was right, how often it declined to answer, and **how often it called money missing when it was there. The target is zero.**

## Time budget

| When | What |
|---|---|
| Mon midday | Plan reviewed, contract and cases fixed, repo public |
| Mon afternoon | Parts built side by side, joined, live |
| Mon evening | Real readings, Kannada and Hindi checked by ear |
| Tue morning | Accuracy test. **Gate at noon: is this good enough to be the entry?** |
| Tue until 16:00 | Stranger test on video, fixes. Live link, README and a first video all exist by 16:00 |
| Tue until 21:00 | Final video, submit |
