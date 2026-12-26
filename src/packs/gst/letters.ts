import type { LetterTemplate } from "@/core/types";

const rel = (f: Record<string, string>) => (f.relationship ? `, my ${f.relationship},` : "");

// Wording the agent may draft for a third person to sign. The agent never signs or attaches a draft.
export const LETTERS: LetterTemplate[] = [
  {
    id: "consent",
    title: "Consent letter from the owner of the premises",
    whenToUse: "the premises belong to another person, such as a parent or spouse, and are used with consent (rule G2)",
    needs: ["signer", "applicant", "business", "address"],
    note: "Rule G2 (CBIC Instruction No. 03/2025-GST) asks for three papers in a consent case: this consent letter on plain paper, the identity proof of the person giving consent, and one ownership document of that person.",
    render: (f) =>
      [
        "CONSENT LETTER",
        "Date: [date]",
        "To the Proper Officer, Goods and Services Tax",
        `I, ${f.signer}, am the owner of the premises at ${f.address}. I give my consent to ${f.applicant}${rel(f)} to use these premises as the principal place of business of "${f.business}" and to obtain GST registration at this address.`,
        `Signature: [signature of ${f.signer}]\nName: ${f.signer}`,
      ].join("\n\n"),
  },
];
