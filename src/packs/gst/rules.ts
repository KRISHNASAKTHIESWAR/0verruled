import type { Rule } from "@/core/types";

// GST registration: replying to a notice in FORM GST REG-03.
// Every rule here comes from the CGST Rules, 2017 or CBIC Instruction No. 03/2025-GST (17 April 2025).

const RULE_9 = "CGST Rules, 2017, rule 9";
const INSTRUCTION = "CBIC Instruction No. 03/2025-GST, 17 April 2025";

export const RULES: Rule[] = [
  {
    id: "G1",
    topic: "Time limit to reply to a REG-03 notice",
    keywords: ["deadline", "time", "seven", "7", "working days", "reg-04", "reg-03", "reply", "reject", "reg-05"],
    text: "A notice in FORM GST REG-03 must be answered in FORM GST REG-04 within seven working days. If there is no reply, or the reply is not satisfactory, the officer may reject the application in FORM GST REG-05 with written reasons.",
    basis: "official",
    source: `${RULE_9}(2) and (4)`,
  },
  {
    id: "G2",
    topic: "Premises used with the owner's consent (spouse, parent, relative)",
    keywords: ["consent", "relative", "spouse", "father", "mother", "identity proof", "owned by", "not in the name", "ownership", "possession"],
    text: "Where the premises belong to another person such as a spouse or relative and are used with consent, the proof is: a consent letter on plain paper from the owner, the identity proof of the person giving consent, and one ownership document of that person.",
    basis: "official",
    source: INSTRUCTION,
  },
  {
    id: "G3",
    topic: "Rented premises",
    keywords: ["rent", "rented", "lease", "lessor", "landlord", "agreement", "tenant"],
    text: "For rented premises with a registered agreement, the agreement and one ownership document of the lessor are enough, and the lessor's identity proof is not required. With an unregistered agreement, the lessor's identity proof is added. If the electricity or water connection is in the tenant's name, that bill with the rent agreement is valid proof.",
    basis: "official",
    source: INSTRUCTION,
  },
  {
    id: "G4",
    topic: "What an officer may and may not ask for",
    keywords: ["should not ask", "not ask", "pan", "aadhaar", "photograph", "photo", "additional", "presumptive", "ground", "not required", "prescribed"],
    text: "A query may be raised only where a document is illegible or incomplete, the address does not match or is not validly proved by the document, the address is vague, or a cancelled or suspended GSTIN is linked to the applicant's PAN. Officers are directed not to ask for documents outside the prescribed list, such as the PAN, Aadhaar or photographs of the owner of the premises, and not to raise presumptive queries.",
    basis: "official",
    source: INSTRUCTION,
  },
  {
    id: "G5",
    topic: "What can be corrected in the reply",
    keywords: ["correct", "modify", "change", "part a", "locked", "particulars", "amend"],
    text: "The reply may correct or modify the particulars in the application, except the PAN, State, mobile number and e-mail address declared in Part A of FORM GST REG-01.",
    basis: "official",
    source: `${RULE_9}(2), Explanation`,
  },
  {
    id: "G6",
    topic: "What counts as an ownership document",
    keywords: ["ownership document", "property tax", "khata", "electricity bill", "water bill", "own premises", "owned"],
    text: "Any one of these proves ownership of the premises: the latest property tax receipt, a municipal khata copy, the owner's electricity bill, or a similar document such as a water bill. Original physical copies must not be demanded.",
    basis: "official",
    source: INSTRUCTION,
  },
  {
    id: "G7",
    topic: "Address must be complete and match the proof",
    keywords: ["address", "vague", "incomplete", "match", "mismatch", "principal place", "floor", "building"],
    text: "The address of the principal place of business must be complete and must match the document uploaded as proof. A vague address, or one that does not match the proof, is a valid ground for a query.",
    basis: "official",
    source: INSTRUCTION,
  },
];
