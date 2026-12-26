import type { Rule } from "@/core/types";

// The model may only cite rules from this file.
// "official" = taken from fssai.gov.in / foscos.fssai.gov.in documents.
// "practice" = widely reported practice, not official text. The UI and README say so.

export const REGISTRATION_TURNOVER_MAX = 12_00_000; // Rs 12 lakh
export const REGISTRATION_CAPACITY_MAX = 100; // kg or litres per day
export const STATE_TURNOVER_MAX = 20_00_00_000; // Rs 20 crore
export const CENTRAL_CAPACITY_MIN = 2000; // above 2 MT per day

export const RULES: Rule[] = [
  {
    id: "R1",
    topic: "Who needs Registration (Form A)",
    keywords: ["registration", "form a", "petty", "turnover", "12 lakh", "tier", "eligib", "small"],
    text: "A petty food business with annual turnover up to Rs 12 lakh applies for Registration in Form A. For food production other than milk and meat, the capacity limit for Registration is 100 kg or litres per day.",
    basis: "official",
    source: "FSS (Licensing and Registration of Food Businesses) Regulations, 2011; FoSCoS Kind of Business eligibility table",
  },
  {
    id: "R2",
    topic: "Who needs a State or Central Licence (Form B)",
    keywords: ["licence", "license", "form b", "state", "central", "20 crore", "turnover", "tier", "eligib"],
    text: "Above the Registration limit a licence in Form B is mandatory. For retailers, restaurants, caterers, distributors and suppliers: State Licence up to Rs 20 crore annual turnover, Central Licence above Rs 20 crore. General manufacturers are sorted by capacity: Central Licence above 2 MT per day.",
    basis: "official",
    source: "FoSCoS Kind of Business eligibility table",
  },
  {
    id: "R3",
    topic: "Kind of Business must match the real activity",
    keywords: ["kind of business", "kob", "category", "manufactur", "retail", "nature", "activity", "prepar", "selected"],
    text: "The Kind of Business selected in the application decides eligibility and fee, so it must match what the business actually does. A unit that prepares or processes food itself is a manufacturer, even if it also sells directly; a retailer only sells food made by others.",
    basis: "official",
    source: "FoSCoS Kind of Business eligibility table",
  },
  {
    id: "R4",
    topic: "Time limit to answer the officer's query",
    keywords: ["30 days", "deadline", "revert", "reply", "time", "auto", "reject", "respond", "query"],
    text: "When the authority asks for more information, the applicant must respond within 30 days of the notice. If there is no response in 30 days the application stands rejected automatically and the fee is not refunded.",
    basis: "official",
    source: "FSS Licensing Regulations, 2011; FSSAI Licensing & Registration FAQs; FoSCoS Guidance Document",
  },
  {
    id: "R5",
    topic: "Proof of possession of premises",
    keywords: ["premises", "possession", "address proof", "rent", "noc", "owner", "name of applicant", "electricity", "landlord", "husband"],
    text: "The application needs proof that the applicant may use the premises, such as a rent agreement or utility bill. When that document is in another person's name, applicants commonly add a No Objection Certificate signed by that person, together with the document itself.",
    basis: "practice",
    source: "Common practice reported by filing guides; confirm with your Registering Authority",
  },
  {
    id: "R6",
    topic: "Address must be identical across the application and documents",
    keywords: ["address", "match", "mismatch", "pin", "pincode", "house", "differ", "uploaded document"],
    text: "The premises address typed in the application must match the address on the supporting documents exactly, including house number and PIN code. A typing error in the application is corrected in the application itself; the supporting document is not altered.",
    basis: "practice",
    source: "Common practice reported by filing guides; confirm with your Registering Authority",
  },
  {
    id: "R7",
    topic: "How to answer in FoSCoS",
    keywords: ["foscos", "answer", "format", "point", "upload", "response", "how"],
    text: "A reverted application appears on the applicant's FoSCoS dashboard. Each query is answered separately, with the supporting document for that query uploaded alongside it.",
    basis: "official",
    source: "FoSCoS Guidance Document; FSSAI Licensing & Registration FAQs",
  },
  {
    id: "R8",
    topic: "If the application is auto-rejected",
    keywords: ["reactivat", "auto-reject", "rejected", "appeal", "after rejection"],
    text: "An application auto-rejected for non-response can be reactivated by an online request through FoSCoS within a short window announced by FSSAI. A refusal by the officer can be appealed to the State Commissioner of Food Safety under Section 32 of the FSS Act, 2006.",
    basis: "official",
    source: "FSSAI SOP on reactivation (letter of 15 Dec 2020); FSS Act, 2006 s.32",
  },
];

/** Which tier a business qualifies for. Plain arithmetic, so the model never decides this. */
export function tierFor(turnoverRs: number, kgPerDay: number): string {
  if (turnoverRs <= REGISTRATION_TURNOVER_MAX && kgPerDay <= REGISTRATION_CAPACITY_MAX)
    return "Registration (Form A): turnover is within Rs 12 lakh and capacity within 100 kg/day [R1].";
  if (kgPerDay > CENTRAL_CAPACITY_MIN || turnoverRs > STATE_TURNOVER_MAX) return "Central Licence (Form B) [R2].";
  return "State Licence (Form B): above the Registration limit [R1, R2].";
}
