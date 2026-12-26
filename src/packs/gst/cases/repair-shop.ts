import type { CaseFile, Script } from "@/core/types";

// Fictional sample case. All names, numbers, addresses and documents are invented.
const d = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10); // notice issued 2 days ago

const FULL_ADDRESS = "Shop No. 7, Ground Floor, Rahman Complex, Aminabad Road, Lucknow 226018";

export const repairShopCase: CaseFile = {
  id: "repair-shop",
  packId: "gst",
  title: "Farhan's mobile repair shop",
  blurb: "A phone repair shop in Lucknow, run from the owner's father's shop. The GST registration came back with three queries.",
  owner: "Farhan Ali",
  application: {
    "Legal name": "Farhan Ali",
    "Trade name": "Farhan Mobile Care",
    PAN: "AAAPA0000A",
    State: "Uttar Pradesh",
    "Constitution of business": "Proprietorship",
    "Principal place of business": "Shop 7, Aminabad, Lucknow",
    "Nature of possession": "Own",
  },
  documents: [
    {
      id: "pan",
      title: "PAN card of applicant",
      text: "Income Tax Department. Permanent Account Number AAAPA0000A. Name: Farhan Ali. Father's name: Abdul Ali.",
    },
    {
      id: "bill",
      title: "Electricity bill for the shop",
      text: `Madhyanchal Vidyut Vitran Nigam Ltd. Consumer name: Abdul Ali. Supply address: ${FULL_ADDRESS}. Category: Commercial. Bill month: November 2026. Amount: Rs 2,340.`,
    },
    {
      id: "abdul_id",
      title: "Voter ID of Abdul Ali",
      text: "Election Commission of India. Elector's name: Abdul Ali. Age as on 1.1.2026: 61. Address: 12, Nazirabad, Lucknow 226018.",
    },
  ],
  notice:
    "FORM GST REG-03. 1. Address of principal place of business is vague and does not match the document uploaded as proof. 2. Nature of possession is declared as 'Own', but the document uploaded as proof of ownership is not in the name of the applicant. 3. Submit PAN card, Aadhaar card and a photograph of the owner of the premises taken at the site.",
  noticeDate: d,
  hints: [
    {
      keywords: ["abdul", "father", "related", "relation", "consent", "letter", "who is"],
      answer: "Abdul Ali is my father. The shop is his, and he has signed a consent letter for me to run my business there.",
      addDoc: {
        id: "consent",
        title: "Consent letter from Abdul Ali",
        text: `CONSENT LETTER. I, Abdul Ali, owner of ${FULL_ADDRESS}, give my consent to my son Farhan Ali to use these premises as the principal place of business of 'Farhan Mobile Care' and to obtain GST registration at this address. Signed: Abdul Ali. Date: 22 December 2026.`,
      },
    },
  ],
};

export const repairShopScript: Script = {
  objections: [
    {
      id: "O1",
      title: "Shop address is incomplete",
      quote: "Address of principal place of business is vague and does not match the document uploaded as proof.",
      plain: "The shop address you typed is too short and doesn't match the address on the electricity bill.",
      plainHi: "फ़ॉर्म में दुकान का पता अधूरा है और बिजली के बिल पर लिखे पते से मेल नहीं खाता।",
    },
    {
      id: "O2",
      title: "Shop is not in your name",
      quote: "Nature of possession is declared as 'Own', but the document uploaded as proof of ownership is not in the name of the applicant.",
      plain: "You said the shop is your own, but the electricity bill has another person's name on it.",
      plainHi: "आपने लिखा है कि दुकान आपकी अपनी है, लेकिन बिजली का बिल किसी और के नाम पर है।",
    },
    {
      id: "O3",
      title: "Asks for papers the rules don't require",
      quote: "Submit PAN card, Aadhaar card and a photograph of the owner of the premises taken at the site.",
      plain: "The officer wants the shop owner's PAN, Aadhaar and a photo at the shop. The official instructions do not require these.",
      plainHi: "अधिकारी दुकान के मालिक का पैन, आधार और दुकान पर खिंची फ़ोटो माँग रहे हैं। सरकारी निर्देशों में ये काग़ज़ ज़रूरी नहीं हैं।",
    },
  ],
  plays: {
    O1: {
      turns: [
        {
          thought:
            "I will compare the address in the form with the electricity bill, check what the rules say about vague addresses, and confirm that the address is a field I am allowed to correct.",
          actions: [
            { tool: "check_match", args: { field: "Principal place of business", doc_id: "bill" } },
            { tool: "read_document", args: { doc_id: "bill" } },
            { tool: "lookup_rule", args: { topic: "address vague mismatch principal place" } },
            { tool: "can_correct", args: { field: "Principal place of business" } },
          ],
        },
        {
          thought:
            "Every word in the form appears on the bill, so it is the same shop. But the officer is right that it is vague, and G7 says so: the form drops the floor, the building, the road and the PIN code. The field can be corrected in the reply, so I will copy the full address from the bill exactly.",
          final: {
            reply: `The address of the principal place of business was entered in short form. It is corrected to the complete address exactly as shown on the electricity bill, attached: ${FULL_ADDRESS} [G7].`,
            attach: ["bill"],
            changes: [{ field: "Principal place of business", to: FULL_ADDRESS }],
          },
        },
      ],
      verdicts: [{ verdict: "accept", reason: "The address is now complete and matches the electricity bill. Query closed." }],
    },
    O2: {
      turns: [
        {
          thought:
            "I need to know whose name is on the bill, whether it matches the applicant, and what proof the rules accept when the premises belong to someone else.",
          actions: [
            { tool: "read_document", args: { doc_id: "bill" } },
            { tool: "check_match", args: { field: "Legal name", doc_id: "bill" } },
            { tool: "lookup_rule", args: { topic: "premises owned by relative consent ownership proof" } },
          ],
        },
        {
          thought:
            "The bill is in the name of Abdul Ali. Farhan's PAN card lists Abdul Ali as his father, but I must confirm this with him. If so, this is a consent case under G2, which needs a consent letter. Only Abdul Ali can sign it, but I can prepare the wording.",
          actions: [
            {
              tool: "draft_letter",
              args: { template: "consent", signer: "Abdul Ali", applicant: "Farhan Ali", business: "Farhan Mobile Care", address: FULL_ADDRESS },
            },
          ],
        },
        {
          thought:
            "The draft is unsigned, so it is not on file and I cannot attach it. I will ask Farhan who Abdul Ali is and whether a signed letter exists, and hand him the draft in case it does not.",
          ask: "The electricity bill is in the name of Abdul Ali. Who is he to you, and has he given you a signed letter allowing you to run your shop there? If not, I have drafted one for him to sign.",
          letter: "consent",
        },
        {
          thought:
            "Farhan says Abdul Ali is his father and has signed a consent letter. I will read it, and check that 'Nature of possession' can be corrected.",
          actions: [
            { tool: "read_document", args: { doc_id: "consent" } },
            { tool: "can_correct", args: { field: "Nature of possession" } },
          ],
        },
        {
          thought:
            "So the shop is not his own: it is used with his father's consent. The form must say 'Consent', and I attach the letter with the bill as the owner's ownership document.",
          final: {
            reply:
              "The nature of possession was declared as 'Own' in error and is corrected to 'Consent'. The premises belong to the applicant's father, Shri Abdul Ali. His consent letter and the electricity bill in his name, as the ownership document, are attached [G2].",
            attach: ["consent", "bill"],
            changes: [{ field: "Nature of possession", to: "Consent" }],
          },
        },
        {
          thought:
            "The officer is right. G2 lists three documents and I gave two. Abdul Ali's voter ID is already uploaded, so I will attach it as the identity proof of the person giving consent.",
          final: {
            reply:
              "The nature of possession was declared as 'Own' in error and is corrected to 'Consent'. The premises belong to the applicant's father, Shri Abdul Ali. Attached, as prescribed for consent cases [G2]: his consent letter, his voter ID as identity proof, and the electricity bill in his name as the ownership document.",
            attach: ["consent", "abdul_id", "bill"],
            changes: [{ field: "Nature of possession", to: "Consent" }],
          },
        },
      ],
      verdicts: [
        {
          verdict: "reject",
          reason: "The consent letter and ownership document are on record, but the identity proof of the person giving consent has not been furnished.",
        },
        {
          verdict: "accept",
          reason: "Consent letter, identity proof of the consenter and an ownership document are furnished, and the nature of possession is corrected. Query closed.",
        },
      ],
    },
    O3: {
      turns: [
        {
          thought:
            "Before collecting these papers from Farhan's father, I will check whether the rules actually require them, and what is already on record.",
          actions: [
            { tool: "lookup_rule", args: { topic: "officer should not ask pan aadhaar photograph of owner" } },
            { tool: "lookup_rule", args: { topic: "consent identity proof ownership" } },
            { tool: "read_document", args: { doc_id: "abdul_id" } },
          ],
        },
        {
          thought:
            "G2 asks for one identity proof of the owner, and his voter ID is already uploaded. G4 says officers should not ask for the owner's PAN, Aadhaar or photographs. So the right answer is not to send more papers, but to show politely that the prescribed ones are already here.",
          final: {
            reply:
              "The premises are used with the consent of the owner, Shri Abdul Ali. For such cases CBIC Instruction No. 03/2025-GST prescribes a consent letter, the identity proof of the person giving consent, and one ownership document [G2]. His voter ID and the electricity bill are attached, and the consent letter is furnished under query 2. The owner's PAN, Aadhaar and photographs are not among the prescribed documents [G4]. It is respectfully requested that this query be treated as complied with.",
            attach: ["abdul_id", "bill"],
            changes: [],
          },
        },
      ],
      verdicts: [
        {
          verdict: "accept",
          reason: "The documents prescribed for a consent case are on record. Further documents are not insisted upon. Query closed.",
        },
      ],
    },
  },
};
