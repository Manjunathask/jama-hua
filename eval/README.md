# Checking reading accuracy

Run these commands from the project root to make 24 payslips and eight passbooks, then preview the cost of checking 12 cases.

```powershell
../../.venv/Scripts/python.exe -m eval.make_eval --out eval/out --seed 7
../../.venv/Scripts/python.exe -m eval.run_eval --set eval/out --what cases
```

For live readings, put `SARVAM_API_KEY` in `.env` and add `--yes` to the second command. Use `--what payslips` or `--what passbooks` to check one kind of paper, and `--limit 3` to try the first three items. Each new page costs one rupee. Replies in `eval/out/raw/` are reused for unchanged pictures.

The table and `eval/out/report.json` compare parsed values with `truth.json`. Blank fields on both sides are skipped. An invented value counts as wrong. Only deposit lines are compared, because the answer uses no others. The smudged row is unreadable but still contributes to the printed total.

Cases compare verdicts and month states. When the app asks to confirm a payslip value, the runner answers like a person holding the paper, and counts it. Both `cannot_tell` and `needs_answer` count as declines. We count missed missing months and separately count every month called missing or short when the expected state was neither.
