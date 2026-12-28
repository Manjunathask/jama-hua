import test from "node:test";
import assert from "node:assert/strict";
import { nameOf, sortRow, MONEY_IN, MONEY_OUT } from "../../public/first/sort.js";

const debit = text => ({ text, out: 50, in: 0 });
const credit = text => ({ text, out: 0, in: 50 });

test("names drop routing data and changing references", () => {
  for (const [text, name] of [
    ["UPI/DR/123456789012/SWIGGY/HDFC/order@upi/Payment", "SWIGGY"],
    ["UPI-RAHUL K-rahul@okaxis-AXIS0001234-987654321012", "RAHUL K"],
    ["NEFT CR-HDFC0000123-Namoona Software-SALARY-N123456789", "Namoona Software"],
    ["IMPS/P2A/982346233/Amma/ICIC/transfer", "Amma"],
    ["ACH DR/NETFLIX/879324", "NETFLIX"],
    ["POS 493822 BIG BAZAAR 293822", "BIG BAZAAR"],
    ["CARD/DR/8765/CAFE 24/BENGALURU", "CAFE 24"],
    ["NEFT CR HDFC0000123 Asha R REF 987654", "Asha R"],
    ["UPI/DR/123/Raju/tea@upi", "Raju"],
  ]) assert.equal(nameOf(debit(text)), name);
});

test("whole words, direction and more specific descriptions take priority", () => {
  const examples = {
    food_out: ["UPI/DR/23456/SWIGGY", "Zomato", "Dominos"],
    snacks: ["Tea Point", "CHAi stall", "Chai Sutta Bar", "Bakery", "snacks"],
    groceries: ["Swiggy Instamart", "Blinkit", "D Mart", "BigBasket", "Zepto"],
    rent: ["House Rent"], home: ["UPI/DR/234567/AMMA", "To Papa"],
    travel: ["Namma Metro", "UBER", "Ola Cabs", "IRCTC"],
    bills: ["Jio Recharge", "BESCOM"], subscriptions: ["Spotify", "ACH DR NETFLIX"],
    shopping: ["Amazon", "Myntra"], health: ["Apollo Pharmacy", "Clinic"],
    fun: ["PVR", "BookMyShow"], fees: ["SMS CHG", "NACH return charges", "ATM withdrawal fee", "Penalty"],
    cash: ["ATM WDL", "Cash Withdrawal"], to_people: ["UPI/DR/467892/Ravi", "IMPS/P2A/223345/Sita"],
    saving: ["SIP", "RD", "PPF", "FD Opening", "Self transfer", "Transfer to own account", "IMPS/OWN AC"],
    loan: ["Home Loan EMI"], tax: ["Income Tax", "TDS"],
    other: ["Team", "Current", "Sipho", "Hard", "Olaplex", "Card Purchase X"],
  };
  for (const [category, texts] of Object.entries(examples)) {
    for (const text of texts) assert.equal(sortRow(debit(text)), category, text);
  }
  for (const [text, category] of [
    ["NEFT SALARY Namoona Software", "salary"], ["SB INT CREDIT", "interest"],
    ["Interest Paid", "interest"], ["UPI/CR/34222/SWIGGY/Refund", "refund"],
    ["REVERSAL ATM", "refund"], ["Own account transfer", "saving"], ["UPI/CR/23456/Ravi", "other_in"],
  ]) assert.equal(sortRow(credit(text)), category, text);
});

test("learnt names are normalised, exact and independent of the reference", () => {
  assert.equal(sortRow(debit("UPI/DR/123/Raju/tea@upi")), "to_people");
  const learnt = { "tea room": "fun", swiggy: "shopping" };
  assert.equal(sortRow(debit("UPI/DR/67899/TEA  Room/ABC"), learnt), "fun");
  assert.equal(sortRow(debit("UPI/DR/34569/Tea Room Two"), learnt), "snacks");
  assert.equal(sortRow(debit("Swiggy"), learnt), "shopping");
  assert.equal(sortRow(credit("UPI/CR/34893/SWIGGY/REFUND"), learnt), "refund");
  assert.equal(sortRow(debit("constructor"), {}), "other");
});

test("auto, family names and merchant names", () => {
  assert.equal(sortRow(debit("UPI/DR/12345/Ravi/tea")), "to_people");
  assert.equal(sortRow(debit("UPI/DR/12345/Mother Dairy")), "groceries");
  assert.equal(sortRow(debit("Auto ride")), "travel");
  for (const text of ["Auto Pay", "AUTO-DEBIT", "UPI/Auto Pay/Netflix"]) {
    assert.notEqual(sortRow(debit(text)), "travel");
  }
  for (const word of "ma amma appa papa mom dad aai baba mummy".split(" ")) {
    assert.equal(sortRow(debit("UPI/DR/1234/" + word)), "home");
    assert.equal(sortRow(debit("UPI/DR/1234/" + word + " Kumar")), "to_people");
  }
  const shops = {
    food_out: "hotel foods mess darshini tiffins biryani dhaba kitchen restaurant sagar bhavan",
    snacks: "bakery juice tea chai condiments sweets cafe",
    groceries: "stores store provision mart fruits vegetables dairy milk kirana supermarket",
    health: "medicals pharma clinic hospital",
    travel: "petroleum fuels petrol",
    shopping: "textiles garments fashions electronics mobiles",
    other: "traders enterprises services agencies pvt ltd solutions",
  };
  for (const [category, list] of Object.entries(shops)) {
    for (const word of list.split(" ")) {
      const name = "UPI/DR/12345/AMMA " + word + "/ICIC/raj@upi";
      assert.equal(sortRow(debit(name)), category, name);
    }
  }
});

test("the category lists cover both directions without duplicates", () => {
  assert.deepEqual(MONEY_IN, ["salary", "interest", "refund", "saving", "other_in"]);
  assert.deepEqual(MONEY_OUT, ["rent", "groceries", "food_out", "snacks", "travel", "bills",
    "subscriptions", "health", "shopping", "fun", "home", "loan", "saving", "cash", "to_people",
    "fees", "tax", "other"]);
});
