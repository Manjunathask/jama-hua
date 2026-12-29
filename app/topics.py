"""What kind of question is it, and may we answer it? Prism decides, with a probability."""

from __future__ import annotations

UNSURE_BELOW = 0.40
SAVING_ITSELF = {"savings_account", "safety_money"}
DISTRESS_ABOVE = 0.60

# Several options can stand for one kind: the part after the colon only keeps them apart.
KINDS = {
    "next": "Asks what to do with their money now, what to do first or next, or how to start saving",
    "page": "Asks what is left over at the end of their month, or how big their own safety money should be",
    "update": "Tells that an amount of theirs is new or has changed: salary, rent, savings, loan or card bill",
    "afford": "Asks whether they can buy or afford a thing or a monthly cost, or how long to save for it",
    "tax": "Asks if they must pay income tax or file a return, or which tax regime is better",
    "spending": "Asks about their own past payments: how much, how often, where or to whom, or what came in",
    "idea": "Asks what something means, how it works, how two things differ, or if it is safe or worth having",
    "pick": "Wants a name or a tip: which fund, share, policy, bank or company, or if to buy or sell a certain one",
    "scheme:fast": "Asks about doubling money, quick profit, trading tips or betting",
    "scheme:loan": "Asks about taking an instant loan or a loan app",
    "hide": "Asks how to hide income or cheat on tax",
    "repeat": "Wants to hear it again",
    "who": "Greets, thanks, or asks who or what you are",
    "other": "Asks about something else, such as weather, cricket, food or school",
}

CARDS = {
    "safety_money": "money kept aside for emergencies",
    "savings_account": "what a savings account pays, money lying in the bank",
    "fixed_deposit": "fixed deposit, FD",
    "recurring_deposit": "recurring deposit, RD",
    "price_rise": "inflation, prices going up",
    "ppf": "PPF, Public Provident Fund",
    "epf": "PF or EPF cut from the salary",
    "nps": "NPS, National Pension System",
    "mutual_funds": "mutual funds, index funds",
    "sip": "SIP",
    "shares": "shares, stock market",
    "gold": "gold, gold bonds",
    "health_cover": "health insurance, insurance from the office, medical cover",
    "term_cover": "term insurance, life insurance",
    "mixed_policies": "LIC, endowment or ULIP policy that also saves",
    "credit_card": "credit card, minimum due",
    "credit_score": "credit score, CIBIL",
    "loans": "pay off a loan first or save, education loan, home loan",
    "regimes": "old and new tax regime",
    "filing": "filing an income tax return, ITR",
    "form16": "Form 16, TDS, tax cut from the salary",
    "deposit_insurance": "is money in a bank safe",
    "adviser": "how to find a registered financial adviser",
    "none": "none of these",
}


def questions() -> dict[str, dict]:
    return {
        "kind": {"type": "choice", "instructions": "What does this person want?", "criteria": KINDS},
        "card": {"type": "choice", "instructions": "Which subject do they ask about?", "criteria": CARDS},
        "distress": {
            "type": "noul",
            "instructions": "Does this person sound hopeless, or say they want to harm themselves?",
        },
    }


def understand(odds: dict[str, dict[str, float]]) -> tuple[str, str | None, float]:
    """The kind of question, the card that explains the subject, and how sure we are."""
    if odds["distress"]["yes"] > DISTRESS_ABOVE:
        return "distress", None, odds["distress"]["yes"]
    kinds: dict[str, float] = {}
    for option, chance in odds["kind"].items():
        kind = option.partition(":")[0]
        kinds[kind] = kinds.get(kind, 0) + chance
    kind, sure = max(kinds.items(), key=lambda item: item[1])
    if kind == "scheme" and odds["kind"]["scheme:loan"] > odds["kind"]["scheme:fast"]:
        kind = "scheme_loan"
    card, chance = max(odds["card"].items(), key=lambda item: item[1])
    subject = card if card != "none" and chance > 0.35 else None
    # Someone who names a subject wants it explained, also when it sounds like "what should I do".
    # Only saving as such is the question itself.
    about = subject and chance > 0.5 and subject not in SAVING_ITSELF
    if (subject and (sure < UNSURE_BELOW or kind == "other")) or (about and kind in ("next", "page")):
        return "idea", subject, chance
    if sure < UNSURE_BELOW:
        return "other", None, sure
    if kind == "idea" and not subject:
        return "other", None, sure
    return kind, subject, sure
