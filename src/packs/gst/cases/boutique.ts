import type { CaseFile, Script } from "@/core/types";

// Fictional sample case. All names, numbers, addresses and documents are invented.
const d = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10); // notice issued 3 days ago

const ADDRESS = "Shop No. 12, First Floor, Sai Plaza, Karve Road, Kothrud, Pune 411038";

export const boutiqueCase: CaseFile = {
  id: "boutique",
  packId: "gst",
  title: "Priya's tailoring studio",
  blurb: "A tailoring studio in a rented shop in Pune. The GST registration came back with three queries.",
  owner: "Priya Nair",
  application: {
    "Legal name": "Priya Nair",
    "Trade name": "Priya Stitch Studio",
    PAN: "BBBPN0000B",
    State: "Maharashtra",
    "Constitution of business": "Proprietorship",
    "Principal place of business": ADDRESS,
    "Nature of possession": "Rented",
  },
  documents: [
    {
      id: "pan",
      title: "PAN card of applicant",
      text: "Income Tax Department. Permanent Account Number BBBPN0000B. Name: Priya Nair. Father's name: Mohan Nair.",
    },
    {
      id: "rent",
      title: "Rent agreement (notarised, not registered)",
      text: `LEAVE AND LICENCE AGREEMENT dated 1 October 2026, notarised, not registered. Licensor: Shri Suresh Kulkarni. Licensee: Ms Priya Nair, PAN BBBPN0000D. Premises: ${ADDRESS}. Period: 11 months. Monthly fee: Rs 14,000. Signed by both parties before a notary.`,
    },
    {
      id: "tax",
      title: "Property tax receipt of the landlord",
      text: `Pune Municipal Corporation. Property tax receipt for 2026-27. Owner: Suresh Kulkarni. Property: ${ADDRESS}. Amount paid: Rs 9,850.`,
    },
  ],
  notice:
    "FORM GST REG-03. 1. Rent agreement uploaded is not registered; proof of principal place of business is incomplete. 2. PAN of the applicant does not match the PAN mentioned in the rent agreement. 3. Produce the original property tax receipt of the owner at this office for verification.",
  noticeDate: d,
  hints: [
    {
      keywords: ["suresh", "landlord", "identity", "driving licence"],
      answer: "Yes. Mr Kulkarni gave me a copy of his driving licence when we signed the agreement.",
      addDoc: {
        id: "lessor_id",
        title: "Driving licence of Suresh Kulkarni",
        text: "Transport Department, Government of Maharashtra. Driving Licence. Name: Suresh Kulkarni. Date of birth: 12-03-1968. Address: 4, Mayur Colony, Kothrud, Pune 411038. Valid till: 11-03-2028.",
      },
    },
  ],
};

export const boutiqueScript: Script = {
  objections: [
    {
      id: "O1",
      title: "Rent agreement is not registered",
      quote: "Rent agreement uploaded is not registered; proof of principal place of business is incomplete.",
      plain: "Your rent agreement is notarised but not registered, so the officer says the proof of your shop is incomplete.",
      plainHi: "आपका किरायानामा नोटरी से प्रमाणित है पर रजिस्टर्ड नहीं है, इसलिए अधिकारी दुकान के सबूत को अधूरा मान रहे हैं।",
    },
    {
      id: "O2",
      title: "PAN differs on the rent agreement",
      quote: "PAN of the applicant does not match the PAN mentioned in the rent agreement.",
      plain: "The PAN number in your form is not the same as the PAN number typed in the rent agreement.",
      plainHi: "फ़ॉर्म में लिखा पैन नंबर किरायानामे में लिखे पैन नंबर से अलग है।",
    },
    {
      id: "O3",
      title: "Asks for an original paper in person",
      quote: "Produce the original property tax receipt of the owner at this office for verification.",
      plain: "The officer wants the landlord's original tax receipt brought to the office. The official instructions say originals must not be demanded.",
      plainHi: "अधिकारी मकान मालिक की टैक्स रसीद की मूल प्रति दफ़्तर में माँग रहे हैं। सरकारी निर्देशों के अनुसार मूल प्रति नहीं माँगी जा सकती।",
    },
  ],
  plays: {
    O1: {
      turns: [
        {
          thought:
            "I will read the agreement and the landlord's tax receipt, and look up what the rules require for rented premises when the agreement is not registered.",
          actions: [
            { tool: "read_document", args: { doc_id: "rent" } },
            { tool: "read_document", args: { doc_id: "tax" } },
            { tool: "lookup_rule", args: { topic: "rented premises unregistered agreement lessor" } },
          ],
        },
        {
          thought:
            "G3 does not require registration. With an unregistered agreement it asks for one more thing: the landlord's identity proof, with the agreement and his ownership document. The tax receipt is here. His identity proof is not, and only Priya can provide it.",
          ask: "Your rent agreement is notarised but not registered. In that case the rules also need an identity proof of your landlord, Suresh Kulkarni. Do you have a copy of his driving licence, voter ID or passport?",
        },
        {
          thought: "Priya has a copy of the landlord's driving licence. I will read it before relying on it.",
          actions: [{ tool: "read_document", args: { doc_id: "lessor_id" } }],
        },
        {
          thought:
            "The licence is in the name of Suresh Kulkarni, the same person named in the agreement and on the tax receipt. That completes the three documents in G3.",
          final: {
            reply:
              "The premises are rented under a notarised agreement dated 1 October 2026, which is not registered. For an unregistered agreement, the prescribed proof is the agreement, one ownership document of the lessor and the lessor's identity proof [G3]. All three are attached: the agreement, the property tax receipt in the name of Shri Suresh Kulkarni, and his driving licence.",
            attach: ["rent", "tax", "lessor_id"],
            changes: [],
          },
        },
      ],
      verdicts: [
        {
          verdict: "accept",
          reason: "The agreement, the lessor's ownership document and the lessor's identity proof are furnished. Query closed.",
        },
      ],
    },
    O2: {
      turns: [
        {
          thought:
            "Two PAN numbers disagree. Before touching anything I will check the form against the PAN card and against the agreement, and check whether PAN can be changed in a reply at all.",
          actions: [
            { tool: "check_match", args: { field: "PAN", doc_id: "pan" } },
            { tool: "check_match", args: { field: "PAN", doc_id: "rent" } },
            { tool: "can_correct", args: { field: "PAN" } },
            { tool: "lookup_rule", args: { topic: "correct particulars part a locked" } },
          ],
        },
        {
          thought:
            "The form matches the PAN card. The agreement has a different last letter, so the typing error is in the agreement, not in the form. PAN is locked under G5 anyway, and changing it to match the agreement would make the form wrong. The form stays as it is.",
          final: {
            reply:
              "The PAN in the application, BBBPN0000B, is correct and matches the applicant's PAN card, attached. The rent agreement carries a typing error in the last letter of the PAN. The agreement is furnished as proof of the premises, not of the PAN. No change to the PAN is sought, and it is not a particular that can be modified in this reply [G5].",
            attach: ["pan"],
            changes: [],
          },
        },
      ],
      verdicts: [
        {
          verdict: "accept",
          reason: "The PAN in the application is verified against the PAN card. The discrepancy lies in the agreement and does not affect the proof of premises. Query closed.",
        },
      ],
    },
    O3: {
      turns: [
        {
          thought: "Before sending Priya to the office with her landlord's papers, I will check what the rules say about ownership documents and originals.",
          actions: [
            { tool: "lookup_rule", args: { topic: "ownership document property tax receipt original" } },
            { tool: "read_document", args: { doc_id: "tax" } },
          ],
        },
        {
          thought:
            "G6 lists the property tax receipt as a valid ownership document, and says original physical copies must not be demanded. The receipt is already uploaded, so the right reply is a polite one that points to the rule.",
          final: {
            reply:
              "The latest property tax receipt of the owner, Shri Suresh Kulkarni, is uploaded as the ownership document [G6]. CBIC Instruction No. 03/2025-GST provides that original physical copies of such documents are not to be called for. It is respectfully requested that the uploaded copy be accepted and this query be treated as complied with.",
            attach: ["tax"],
            changes: [],
          },
        },
      ],
      verdicts: [
        {
          verdict: "accept",
          reason: "The ownership document is on record in the prescribed form. Production of the original is not insisted upon. Query closed.",
        },
      ],
    },
  },
};
