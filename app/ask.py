"""Classify the request with Prism. Answer it from the checked facts."""

from app.schemas import CheckResult, Intent, Lang
from app.words import Sentence, late_line, lines_for, month_list, say, spans_years

UNSURE_BELOW = 0.60

INSTRUCTIONS = (
    "What is the worker asking about after comparing their payslips with their PF passbook? "
    "Choose the closest intent by meaning, in any Indian language or a mix of languages, "
    "including words written in another script. If the request is unrelated or unclear, choose other."
)

OPTIONS: dict[Intent, str] = {
    "which_months": "Which wage months have missing or partial PF deposits? Which months are affected?",
    "how_much": "How many rupees are missing or short? What amount was deducted for the missing months?",
    "what_now": "What should I do next about this result? How do I follow up or complain?",
    "why_missing": "Why might my PF be missing or less than the deduction? Where did the money go?",
    "are_you_sure": "Is this result correct? How did you check it and how can I verify or correct it?",
    "came_late": "Was any PF deposited late? Which months arrived late and when did they arrive?",
    "what_is_pf": "What does PF or provident fund mean? Why is PF taken out of my salary?",
    "employer_share": "What about the company's own contribution or matching share of PF?",
    "who_to_call": "Whom can I contact for help? What is the EPFO phone or helpline number?",
    "get_passbook": "Where or how can I see, download or get a new PF passbook?",
    "write_letter": "Write, draft, show or open a letter or message to my office or EPFO about these deposits.",
    "repeat": "Say the result again, repeat what you said or read the whole summary to me.",
    "other": "Anything else, including unrelated questions and speech with no clear request.",
}

_DETAIL_KEYS = {
    "which_months": {"missing", "short"},
    "how_much": {"missing_amount_one", "missing_amount_many", "short"},
}


def answer(intent: Intent, result: CheckResult, lang: Lang) -> tuple[list[Sentence], bool]:
    def reply(key: str, **values: str) -> tuple[list[Sentence], bool]:
        return [(key, say(lang, key, **values))], key == "answer_write_letter"

    unclear = result.verdict in {"cannot_tell", "needs_answer"}
    if intent in {"repeat", "came_late"} or intent in _DETAIL_KEYS:
        lines = lines_for(result.model_copy(update={"lang": lang}))
        if intent == "came_late" and result.verdict != "cannot_tell":
            late = {m.month: m for m in result.months if m.month and m.late}
            if late:
                return [late_line(lang, list(late.values()), spans_years(result.months))], False
            if any(m.arrived and m.late is None for m in result.months):
                return reply("answer_dates_unknown")
        if intent == "repeat" or unclear:
            return (lines, False) if lines else reply("answer_do_not_know")
        if intent in _DETAIL_KEYS:
            selected = [line for line in lines if line[0] in _DETAIL_KEYS[intent]]
            if selected:
                return selected, False
            if result.verdict in {"missing", "short"}:
                return reply("answer_do_not_know")
        if result.verdict == "nothing_to_check" or (
            result.verdict in {"waiting", "partly_checked"} and not result.totals.months_checked
        ):
            return lines, False
        return reply(f"answer_{intent}_none")

    affected = [m.month for m in result.months if m.month and m.state in {"missing", "short"}]
    if intent == "what_now":
        if unclear:
            return reply("answer_what_now_unclear")
        if not affected:
            return reply("answer_what_now_fine")
        return reply("answer_what_now", months=month_list(lang, affected, with_year=spans_years(result.months)))
    if intent == "write_letter" and (unclear or not affected):
        return reply("answer_write_letter_none")
    if intent == "other":
        return reply("answer_do_not_know")
    return reply(f"answer_{intent}")
