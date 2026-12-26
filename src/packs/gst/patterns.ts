import type { Need, Pattern } from "@/core/types";

// The kinds of REG-03 query the simulated agent (no model) recognises, most specific first.
// A query that matches none of these is handed to a person; the simulated agent never guesses.

const OWNERSHIP: Need = {
  label: "one ownership document of the premises (property tax receipt, electricity bill, khata copy or water bill)",
  words: ["property tax", "tax receipt", "electricity", "khata", "water bill", "municipal", "sale deed"],
};
const OTHER_ID: Need = {
  label: "the identity proof of the owner or landlord",
  words: ["voter", "driving licen", "passport", "aadhaar", "identity"],
  notApplicant: true,
};

export const PATTERNS: Pattern[] = [
  {
    id: "owner-papers-demanded",
    match: [
      ["photograph", "aadhaar", "pan card"],
      ["owner of the premises", "of the owner", "landlord", "lessor"],
    ],
    title: "Asked for the owner's PAN, Aadhaar or photo",
    plain: "The officer wants the premises owner's own identity papers or photograph. The rules tell officers not to ask for these.",
    plainHi: "अधिकारी जगह के मालिक का पैन, आधार या फ़ोटो माँग रहे हैं। नियम के अनुसार अधिकारी ये नहीं माँग सकते।",
    ruleTopic: "officer should not ask pan aadhaar photograph additional documents",
    cite: "G4",
    strategy: "decline-demand",
    decline:
      "The PAN, Aadhaar and photograph of the owner of the premises are outside the prescribed list of documents, and officers are directed not to ask for them",
    support: ["consent", "property tax", "tax receipt", "electricity", "rent", "khata"],
  },
  {
    id: "originals-demanded",
    match: [["original"], ["produce", "at this office", "in person", "physical", "appear", "visit"]],
    title: "Asked to bring original papers",
    plain: "The officer wants you to bring the original paper to the office. The rules say original copies must not be demanded.",
    plainHi: "अधिकारी चाहते हैं कि आप मूल काग़ज़ दफ़्तर लेकर आएँ। नियम के अनुसार मूल प्रति नहीं माँगी जा सकती।",
    ruleTopic: "ownership document property tax original",
    cite: "G6",
    strategy: "decline-demand",
    decline: "A copy of the ownership document is uploaded with the application, and original physical copies must not be demanded",
    support: ["property tax", "tax receipt", "electricity", "khata", "water bill"],
  },
  {
    id: "rent-not-registered",
    match: [
      ["rent agreement", "lease", "leave and licen", "rental"],
      ["not registered", "unregistered", "incomplete", "notar"],
    ],
    title: "Rent agreement is not registered",
    plain: "Your rent agreement is not registered, so the officer needs the landlord's identity proof and one ownership paper with it.",
    plainHi: "आपका किराया अनुबंध पंजीकृत नहीं है, इसलिए अधिकारी को मकान मालिक का पहचान पत्र और स्वामित्व का एक काग़ज़ भी चाहिए।",
    ruleTopic: "rented premises agreement lessor",
    cite: "G3",
    strategy: "needs-document",
    needs: [{ label: "the rent agreement", words: ["rent", "lease", "leave and licen"] }, OTHER_ID, OWNERSHIP],
  },
  {
    id: "premises-with-consent",
    match: [
      ["possession", "ownership", "premises", "place of business"],
      ["not in the name", "consent", "owned by", "relative"],
    ],
    title: "Premises papers not in your name",
    plain: "The premises belong to someone else. The officer needs that person's consent letter, their identity proof and one ownership paper.",
    plainHi: "जगह किसी और की है। अधिकारी को उनका सहमति पत्र, उनका पहचान पत्र और स्वामित्व का एक काग़ज़ चाहिए।",
    ruleTopic: "consent owned by relative not in the name ownership",
    cite: "G2",
    strategy: "needs-document",
    needs: [{ label: "a signed consent letter from the owner of the premises", words: ["consent", "no objection", "noc"] }, OTHER_ID, OWNERSHIP],
    set: { field: "Nature of possession", to: "Consent" },
  },
  {
    id: "pan-mismatch",
    match: [["pan"], ["match", "mismatch", "differ"]],
    title: "PAN doesn't match",
    plain: "The PAN in your form is not the same as the PAN on one of your papers.",
    plainHi: "फ़ॉर्म में लिखा पैन आपके किसी काग़ज़ पर लिखे पैन से अलग है।",
    ruleTopic: "correct change particulars part a locked",
    cite: "G5",
    strategy: "correct-field",
    fields: ["PAN"],
    value: /\b[A-Z]{5}\d{4}[A-Z]\b/,
    trust: ["pan card"],
  },
  {
    id: "address-vague",
    match: [
      ["address", "principal place"],
      ["vague", "incomplete", "match", "mismatch", "differ"],
    ],
    title: "Address is incomplete or doesn't match",
    plain: "The business address in your form is not complete, or is not the same as on the paper you uploaded.",
    plainHi: "फ़ॉर्म में लिखा व्यवसाय का पता अधूरा है, या आपके अपलोड किए काग़ज़ के पते से अलग है।",
    ruleTopic: "address vague incomplete match principal place",
    cite: "G7",
    strategy: "correct-field",
    fields: ["Principal place of business"],
    value: "address",
    trust: ["electricity", "bill", "property tax", "tax receipt", "rent", "lease", "khata"],
  },
  {
    id: "name-mismatch",
    match: [["name"], ["match", "mismatch", "differ", "spelling"]],
    title: "Name doesn't match your PAN",
    plain: "The legal name in your form is not written the same way as on your PAN card.",
    plainHi: "फ़ॉर्म में लिखा नाम आपके पैन कार्ड के नाम जैसा नहीं है।",
    ruleTopic: "correct change particulars part a",
    cite: "G5",
    strategy: "correct-field",
    fields: ["Legal name"],
    value: "name",
    trust: ["pan card"],
  },
  {
    id: "premises-proof-missing",
    match: [
      ["proof of principal place", "address proof", "proof of address", "proof of ownership", "ownership document"],
      ["not uploaded", "illegible", "not legible", "missing", "not attached", "unclear"],
    ],
    title: "Proof of the premises missing or unreadable",
    plain: "The officer could not find, or could not read, the paper that proves your business premises.",
    plainHi: "अधिकारी को आपके व्यवसाय की जगह का सबूत नहीं मिला, या वह पढ़ा नहीं जा सका।",
    ruleTopic: "ownership document property tax electricity bill",
    cite: "G6",
    strategy: "needs-document",
    needs: [OWNERSHIP],
  },
];
