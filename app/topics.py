"""What kind of question is it, and may we answer it? Prism decides, with a probability."""

from __future__ import annotations

UNSURE_BELOW = 0.40
DISTRESS_ABOVE = 0.60

# Several options can stand for one kind: the part after the colon only keeps them apart.
KINDS = {
    "next": "Asks what to do with their money now, or what to do first or next",
    "page": "Asks about their own numbers: how much is left, how much to keep aside",
    "tax": "Asks if they must pay income tax or file a return, or which tax regime is better",
    "spending": "Asks how much they spent or received, or on what",
    "idea": "Asks what a money word means, or how something works",
    "pick": "Asks which fund, share, coin, policy, bank or app to choose, or whether to buy or sell one",
    "scheme:fast": "Asks about doubling money, quick profit, trading tips or betting",
    "scheme:loan": "Asks about taking an instant loan or a loan app",
    "hide": "Asks how to hide income or cheat on tax",
    "repeat": "Wants to hear it again",
    "other": "Says something that is not about money",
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
    "health_cover": "health insurance",
    "term_cover": "term insurance, life insurance",
    "mixed_policies": "LIC, endowment or ULIP policy that also saves",
    "credit_card": "credit card, minimum due",
    "credit_score": "credit score, CIBIL",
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
    card, chance = max(odds["card"].items(), key=lambda item: item[1])
    subject = card if card != "none" and chance > 0.5 else None
    # Asking for a pick is refused even when the model leans only slightly that way.
    if kind != "pick" and kinds.get("pick", 0) > 0.35:
        return "pick", subject, kinds["pick"]
    if sure < UNSURE_BELOW:
        return ("idea", subject, chance) if subject else ("other", None, sure)
    if kind == "idea" and not subject:
        return "other", None, sure
    return kind, subject, sure
