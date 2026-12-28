"""Understand a spoken question with Prism. Answer it from the checked facts."""

from app.schemas import CheckResult, Intent, Lang, Month
from app.words import Sentence, late_line, lines_for, month_lines, month_list, month_name, say, spans_years

UNSURE_BELOW = 0.40

# Prism picked best from short conditions without any background. See eval/run_questions.py.
# Several options can stand for one intent: the part after the colon only keeps them apart.
OPTIONS: dict[str, str] = {
    "which_months": "Asks if the money came, or which months have it",
    "how_much": "Asks how many rupees are missing",
    "what_now": "Asks what to do next, or how to complain",
    "why_missing": "Asks for the reason: why did it not come, where did it go, is someone cheating",
    "are_you_sure": "Doubts the result, or asks how the app knows",
    "came_late": "Asks whether money came late, or when it came",
    "what_is_pf": "Asks what PF is, or why it is cut from the salary",
    "employer_share": "Asks about the share the company must add",
    "who_to_call": "Asks for a phone number, or who can help",
    "get_passbook": "Asks where or how to get a passbook",
    "write_letter": "Wants a letter, mail or message written",
    "repeat": "Wants to hear it again",
    "other:take_out": "Asks about taking PF money out, or moving it",
    "other:balance": "Asks for the whole PF balance, interest or pension",
    "other:unrelated": "Says something that is not about PF",
}


def questions(result: CheckResult) -> dict[str, dict]:
    """What we ask Prism about the worker's words, all in one call."""
    asked = {"intent": {"type": "choice", "instructions": "What does the worker want?", "criteria": OPTIONS}}
    names = {m.month: month_name("en-IN", m.month, spans_years(result.months)) for m in result.months if m.month}
    if names:
        asked["month"] = {
            "type": "choice",
            "instructions": "Which month does the worker name?",
            "criteria": names | {"none": "They name no month"},
        }
        asked["names_month"] = {
            "type": "noul",
            "instructions": "Does the worker name a month of the year, such as July or September?",
        }
    return asked


def understand(odds: dict[str, dict[str, float]]) -> tuple[Intent, float, Month | None]:
    """The likeliest intent, how likely it is, and the month the worker named, if any."""
    wants: dict[Intent, float] = {}
    for option, chance in odds["intent"].items():
        intent = option.partition(":")[0]
        wants[intent] = wants.get(intent, 0) + chance
    intent = max(wants, key=wants.get)
    if wants[intent] < UNSURE_BELOW:
        return "other", wants[intent], None
    if odds.get("names_month", {}).get("yes", 0) > 0.5:
        month, chance = max(odds["month"].items(), key=lambda item: item[1])
        if month != "none" and chance > 0.5:
            return intent, wants[intent], month
    return intent, wants[intent], None


_DETAIL_KEYS = {
    "which_months": {"missing", "short"},
    "how_much": {"missing", "missing_amount_one", "missing_amount_many", "short"},
}


def answer(intent: Intent, result: CheckResult, lang: Lang, month: Month | None = None) -> tuple[list[Sentence], bool]:
    def reply(key: str, **values: str) -> tuple[list[Sentence], bool]:
        return [(key, say(lang, key, **values))], key == "answer_write_letter"

    unclear = result.verdict in {"cannot_tell", "needs_answer"}
    if month and not unclear and intent in {"which_months", "how_much", "came_late", "why_missing"}:
        named = [m for m in result.months if m.month == month]
        if intent != "why_missing" or not any(m.state in {"missing", "short"} for m in named):
            one = result.model_copy(update={"lang": lang, "months": named, "verdict": "partly_checked"})
            return month_lines(one) or reply("answer_do_not_know")[0], False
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
