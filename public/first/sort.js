export function normalise(text) {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\d]+/gu, " ").trim();
}

const channel = /^(?:upi|neft|rtgs|imps|nach|ach|ecs|pos|ecom|card|debit card|visa|mastercard|p2a|p2p|p2m|dr|cr|by|to|trf|transfer|payment|purchase|ref|txn|no|from|b[il]l|inb|sal(?:ary)?|refund)\b[\s.:]*/i;
const bank = /^(?:hdfc|icic|sbin|axis|utib|yesb|paytm bank|ibl|ybl|okaxis|oksbi|okhdfcbank|okicici|[a-z]{4}0\w{6})$/i;
const reference = /^(?:[a-z]*\d{4,}\w*|[x*]+\d+|\S+@\S+)\s*/i;

/** "HOUSE RENT" as "House Rent". Short words such as ATM and SMS stay. */
export const calm = name => name === name.toUpperCase()
  ? name.replace(/\p{L}{4,}/gu, word => word[0] + word.slice(1).toLowerCase())
  : name;

export function nameOf(row) {
  const text = row.text.replace(/\s+/g, " ").trim();
  for (let part of text.split(/\s*[/|:*–-]+\s*/)) {
    while (channel.test(part) || reference.test(part)) {
      part = part.replace(channel, "").replace(reference, "").trim();
    }
    part = part.replace(/\s+(?:\S+@\S+|[a-z]*\d{4,}\w*|[a-z]{4}0\w{6}|ref|txn|salary|refund)\b.*$/i, "");
    if (/\p{L}/u.test(part) && !bank.test(part)) return part;
  }
  return text.split(/[/|: -]/)[0];
}

export const MONEY_OUT = [
  "rent", "groceries", "food_out", "snacks", "travel", "bills", "subscriptions", "health",
  "shopping", "fun", "home", "loan", "saving", "cash", "to_people", "fees", "tax", "other",
];
export const MONEY_IN = ["salary", "interest", "refund", "saving", "other_in"];

const family = ["ma", "maa", "amma", "appa", "papa", "mom", "dad", "aai", "baba", "mummy"];

const merchants = {
  food_out: "hotel|foods|mess|darshini|tiffins|biryani|dhaba|kitchen|restaurant|sagar|bhavan",
  snacks: "bakery|juice|tea|chai|condiments|sweets|cafe",
  health: "medicals|pharma|clinic|hospital",
  travel: "petroleum|fuels|petrol",
  shopping: "textiles|garments|fashions|electronics|mobiles",
  groceries: "stores|store|provision|mart|fruits|vegetables|dairy|milk|kirana|supermarket",
  other: "traders|enterprises|services|agencies|pvt|ltd|solutions",
};

const fees = "charge|charges|chg|chgs|chrgs|fee|fees|penalty|penal|surcharge|nach return|ecs return|bounce chg|smschgs";

const rules = {
  saving: "sip|rd|fd|ppf|nps|mutual fund|mutual funds|fixed deposit|recurring deposit|own account|own accounts|own a c|own ac|self|sweep|investment|investments",
  cash: "atm|atw|nwd|cash withdrawal|cash wdl|cash withdrawn|cash withdraw",
  tax: "tax|tds|gst|challan",
  loan: "emi|loan|instalment|installment",
  rent: "rent|landlord|flat rent|house rent",
  home: "mother|father|parents|family|sent home|send home",
  groceries: "groceries|grocery|instamart|bigbasket|big basket|bbnow|blinkit|zepto|dmart|d mart|reliance fresh|jiomart|more retail|milkbasket|freshmart",
  food_out: "swiggy|zomato|eatsure|dominos|domino s|pizza hut|mcdonalds|mcdonald s|kfc|faasos|behrouz|dinner|food delivery|canteen",
  snacks: "snack|snacks|chaayos|coffee|samosa|chaat|tiffin|starbucks|third wave|chayos|vada pav|ice cream",
  travel: "metro|bmrcl|dmrc|mmrcl|uber|ola|rapido|namma yatri|cab|cabs|taxi|irctc|redbus|bmtc|ksrtc|fastag|fuel|indigo|makemytrip",
  subscriptions: "subscription|subscriptions|netflix|spotify|prime video|amazon prime|hotstar|jiohotstar|youtube premium|youtube music|apple music|sonyliv|zee5|google one",
  bills: "recharge|airtel|jio|bsnl|vodafone|electricity|bescom|mseb|broadband|postpaid|prepaid|bill|bills|lpg|indane|tata power",
  health: "medical|pharmacy|medplus|1mg|pharmeasy|doctor|dentist|diagnostics|netmeds",
  shopping: "amazon|flipkart|myntra|meesho|ajio|nykaa|shopping|mall|decathlon|croma|reliance digital",
  fun: "bookmyshow|book my show|pvr|inox|movie|cinema|games|concert|gaming",
  to_people: "upi|neft|imps|rtgs|transfer|p2p",
};

function matches(text, list) {
  return list.split("|").some(word => text.includes(" " + word + " "));
}

export function sortRow(row, learnt = {}) {
  const name = normalise(nameOf(row));
  const text = " " + normalise(row.text.replace(/[\w.-]+@[\w.-]+/g, "")) + " ";
  if (row.in > 0) {
    if (matches(text, "refund|reversal|reversed|rev|cashback|chargeback|reversal of")) return "refund";
    if (matches(text, "salary|sal|payroll")) return "salary";
    if (matches(text, "interest|int|intpd|intcredit")) return "interest";
  }
  if (Object.prototype.hasOwnProperty.call(learnt, name)) return learnt[name];
  if (row.in > 0) return matches(text, rules.saving) ? "saving" : "other_in";
  if (family.includes(name)) return "home";
  const shop = matches(text, "upi") ? " " + name + " " : text;
  if (matches(text, fees)) return "fees";
  for (const [category, list] of Object.entries(merchants)) {
    if (matches(shop, list)) return category;
  }
  for (const [category, list] of Object.entries(rules)) {
    if (category === "travel" && /\bauto\b(?! (?:pay|debit)\b)/.test(text)) return "travel";
    if (matches(text, list)) return category;
  }
  return "other";
}
