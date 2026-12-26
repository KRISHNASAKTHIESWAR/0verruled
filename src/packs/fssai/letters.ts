import type { LetterTemplate } from "@/core/types";

const rel = (f: Record<string, string>) => (f.relationship ? `, my ${f.relationship},` : "");

// Wording the agent may draft for a third person to sign. The agent never signs or attaches a draft.
export const LETTERS: LetterTemplate[] = [
  {
    id: "noc",
    title: "No Objection Certificate for the premises",
    whenToUse: "the premises papers are in another person's name and that person must permit the business",
    needs: ["signer", "signer_role", "applicant", "business", "address"],
    note: "A No Objection Certificate from the person named on the premises papers is common practice reported by filing guides (rule R5). It is not official text, so confirm with your Registering Authority.",
    render: (f) =>
      [
        "NO OBJECTION CERTIFICATE",
        "Date: [date]",
        "To whom it may concern",
        `I, ${f.signer}, ${f.signer_role} of the premises at ${f.address}, state that I have no objection to ${f.applicant}${rel(f)} running the food business "${f.business}" from these premises, and to this address being used for that business in the application for registration under the Food Safety and Standards Act, 2006.`,
        `Signature: [signature of ${f.signer}]\nName: ${f.signer}\nPhone: [phone number]`,
      ].join("\n\n"),
  },
];
