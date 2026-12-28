// Every rate, limit and date that the page uses, with where it comes from and when it was
// true. Checked on 28 December 2026. More in docs/facts. The tax tables are in tax.js.
export const CHECKED = "2026-12-28";

export const FACTS = {
  // Percent a year. SBI, HDFC Bank, ICICI Bank and Canara Bank all pay this on ordinary balances.
  savings_rate: { value: 2.5, as_of: "2026-12-28", source: "https://sbi.bank.in/web/interest-rates/savings-bank-deposits" },
  // One-year deposits at the same four banks. The page always calculates with the lowest.
  deposit_rate: { value: 6.25, highest: 6.6, as_of: "2026-12-28", source: "https://www.icici.bank.in/personal-banking/deposits/fixed-deposit/fd-interest-rates" },
  // How much consumer prices rose in a year, all India.
  price_rise: { value: 6.17, average_12_months: 4.13, as_of: "2026-11", source: "https://www.mospi.gov.in/uploads/latestreleasesfiles/1797245162241-Press%20Release%20of%20CPI%20for%20November%202026.pdf" },
  // Percent a month on a card bill that is not paid in full. The usual rate at SBI Card, HDFC, ICICI and Axis.
  card_rate: { value: 3.75, as_of: "2026-12-28", source: "https://www.sbicard.com/sbi-card-en/assets/docs/pdf/kfs/key-fact-statement.pdf" },
  // Rupees insured per person and bank, savings and deposits together, interest included.
  insured: { value: 500000, as_of: "2026-12-28", source: "https://www.dicgc.org.in/FAQs" },
  // Months of living costs to keep aside.
  safety_months: { value: 3, uncertain: 6, as_of: "2026-12-28", source: "https://ncfe.org.in/mr/wp-content/uploads/2023/12/I-Can-Do-Financial-Planning.pdf#page=124" },
  epf_rate: { value: 8.25, as_of: "2025-26", source: "https://www.epfindia.gov.in/" },
  ppf_rate: { value: 7.1, years: 15, as_of: "2026-12-31", source: "https://www.nsiindia.gov.in/InternalPage.aspx?Id_Pk=132" },
  nsc_rate: { value: 7.7, years: 5, as_of: "2026-12-31", source: "https://www.nsiindia.gov.in/InternalPage.aspx?Id_Pk=132" },
  post_office_rd: { value: 6.7, years: 5, as_of: "2026-12-31", source: "https://www.nsiindia.gov.in/InternalPage.aspx?Id_Pk=132" },
  // Income earned from April 2025 to March 2026 can still be declared for the first time until this day.
  late_return: { value: "2026-12-31", as_of: "2026-12-28", source: "https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/%20income%20tax%20returns-faq" },
};
