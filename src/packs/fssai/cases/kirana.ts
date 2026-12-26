import type { CaseFile, Script } from "@/core/types";

// Fictional sample case. All names, addresses and documents are invented.
// It ends with one objection handed to a person: the owner does not have the paper the officer wants,
// and the agent will not make one up.
const d = new Date(Date.now() - 24 * 86400000).toISOString().slice(0, 10); // reverted 24 days ago

const SHOP = "Shop No. 3, Kidwai Nagar Market, Kanpur 208011";

export const kiranaCase: CaseFile = {
  id: "kirana",
  packId: "fssai",
  title: "Meena's kirana store",
  blurb: "A small grocery shop in Kanpur selling packaged food. The registration came back with three queries, and one paper does not exist.",
  owner: "Meena Gupta",
  application: {
    "Applicant name": "Meena G.",
    "Business name": "Gupta Kirana Store",
    "Applied for": "Registration (Form A)",
    "Kind of Business": "Retailer",
    "Annual turnover (Rs)": "48,00,000",
    "Production capacity (kg/day)": "Not applicable (retail only)",
    "Premises address": SHOP,
  },
  documents: [
    {
      id: "aadhaar",
      title: "Aadhaar card (photo ID)",
      text: "Government of India. Name: Meena Gupta. Year of birth: 1979. Female. Address: 22/5, Juhi Colony, Kanpur, Uttar Pradesh 208014.",
    },
    {
      id: "bill",
      title: "Electricity bill for the shop",
      text: `Kanpur Electricity Supply Company Ltd. Consumer name: Harish Tandon. Supply address: ${SHOP}. Category: Commercial. Bill month: November 2026. Amount: Rs 1,460.`,
    },
    {
      id: "declaration",
      title: "Self-declaration by applicant",
      text: `I, Meena Gupta, declare that I run Gupta Kirana Store at ${SHOP}. I sell only packaged food made by others: flour, pulses, oil, biscuits and spices. I do not prepare or repack any food. My sales are about Rs 40,000 a month, which is about Rs 4,80,000 a year.`,
    },
  ],
  notice:
    "Application reverted. 1. Annual turnover declared exceeds the limit for Registration; clarify or apply in the correct category. 2. Document uploaded as proof of possession of premises is not in the name of the applicant; submit rent agreement or NOC from the owner. 3. Name of applicant in the application does not match the photo identity proof.",
  noticeDate: d,
  hints: [
    {
      keywords: ["harish", "rent agreement", "landlord", "signed letter"],
      answer:
        "No. Harish Tandon is my landlord, but we never made a written agreement. I pay the rent in cash. He lives abroad now, so I cannot get a letter signed by him this month.",
    },
  ],
};

export const kiranaScript: Script = {
  objections: [
    {
      id: "O1",
      title: "Turnover looks too high for Registration",
      quote: "Annual turnover declared exceeds the limit for Registration; clarify or apply in the correct category.",
      plain: "The yearly sales figure in your form is above the limit for the simple registration you applied for.",
      plainHi: "फ़ॉर्म में लिखी सालाना बिक्री उस सीमा से ज़्यादा है जिस तक साधारण रजिस्ट्रेशन मिलता है।",
    },
    {
      id: "O2",
      title: "Shop papers not in your name",
      quote: "Document uploaded as proof of possession of premises is not in the name of the applicant; submit rent agreement or NOC from the owner.",
      plain: "The shop's electricity bill has another person's name on it. The officer wants a rent agreement or a signed letter from the owner.",
      plainHi: "दुकान का बिजली बिल किसी और के नाम पर है। अधिकारी किरायानामा या मालिक का हस्ताक्षर किया हुआ पत्र माँग रहे हैं।",
    },
    {
      id: "O3",
      title: "Name doesn't match your ID",
      quote: "Name of applicant in the application does not match the photo identity proof.",
      plain: "The name you typed in the form is not written the same way as on your Aadhaar card.",
      plainHi: "फ़ॉर्म में लिखा नाम आपके आधार कार्ड पर लिखे नाम जैसा नहीं है।",
    },
  ],
  plays: {
    O1: {
      turns: [
        {
          thought:
            "The category depends on arithmetic, so I will run the tier check on the declared figures, read what Meena says about her sales, and look up the limit.",
          actions: [
            { tool: "check_tier", args: {} },
            { tool: "read_document", args: { doc_id: "declaration" } },
            { tool: "lookup_rule", args: { topic: "registration turnover eligib 12 lakh" } },
          ],
        },
        {
          thought:
            "The form says Rs 48,00,000, which would need a State Licence. But her signed declaration says about Rs 40,000 a month, Rs 4,80,000 a year. The form has one zero too many. Rs 4,80,000 is inside the Registration limit in R1, so the figure is corrected and the category stays.",
          final: {
            reply:
              "The annual turnover was entered as Rs 48,00,000 through a typing error. The correct figure is Rs 4,80,000 (about Rs 40,000 a month), as stated in the attached self-declaration. The application is corrected. This is within the Rs 12 lakh limit for Registration in Form A [R1], so the category applied for remains correct.",
            attach: ["declaration"],
            changes: [{ field: "Annual turnover (Rs)", to: "4,80,000" }],
          },
        },
      ],
      verdicts: [
        {
          verdict: "accept",
          reason: "The corrected turnover agrees with the applicant's declaration and is within the Registration limit. Query closed.",
        },
      ],
    },
    O2: {
      turns: [
        {
          thought: "I need to see whose name is on the premises document and what the rules pack says when it is not the applicant's.",
          actions: [
            { tool: "read_document", args: { doc_id: "bill" } },
            { tool: "lookup_rule", args: { topic: "premises possession proof noc landlord" } },
          ],
        },
        {
          thought:
            "The bill is in the name of Harish Tandon. R5 says the usual fix is a rent agreement, or a No Objection Certificate signed by him. Neither is uploaded. Only he can sign such a letter, but I can prepare the wording for him.",
          actions: [
            {
              tool: "draft_letter",
              args: {
                template: "noc",
                signer: "Harish Tandon",
                signer_role: "holder of the electricity connection",
                applicant: "Meena Gupta",
                business: "Gupta Kirana Store",
                address: SHOP,
              },
            },
          ],
        },
        {
          thought:
            "The draft is unsigned, so it is not on file. Only Meena can tell me whether a rent agreement or a signed letter already exists. I will ask, and give her the draft in case it does not.",
          ask: "The shop's electricity bill is in the name of Harish Tandon. Do you have a rent agreement with him, or a signed letter from him allowing you to run the shop there? If not, I have drafted one for him to sign.",
          letter: "noc",
        },
        {
          thought:
            "Meena has no rent agreement and no letter, and the landlord is abroad. I will check whether anything already uploaded connects her to the shop address.",
          actions: [
            { tool: "check_match", args: { field: "Premises address", doc_id: "aadhaar" } },
            { tool: "read_document", args: { doc_id: "declaration" } },
          ],
        },
        {
          thought:
            "Her Aadhaar shows her home, not the shop. I will not invent a rent agreement or a letter from the landlord. The honest reply is to explain the tenancy and attach the one premises document that exists.",
          final: {
            reply:
              "The shop is rented from Shri Harish Tandon on an oral tenancy, and there is no written rent agreement. The electricity bill for the shop, in his name, is attached. A No Objection Certificate from him is not available at present, as he is abroad.",
            attach: ["bill"],
            changes: [],
          },
        },
        {
          thought:
            "The officer's point is the one in R5. The only other paper is Meena's own declaration that she runs the shop there. I can offer it, but I must say plainly that it is her statement, not the owner's consent.",
          final: {
            reply:
              "The applicant's signed declaration that she runs the shop at this address is attached with the electricity bill. It is the applicant's own statement and is not offered as a substitute for the owner's No Objection Certificate [R5]. The applicant requests that it be considered until the owner's letter can be obtained.",
            attach: ["bill", "declaration"],
            changes: [],
          },
        },
        {
          thought:
            "There is nothing else truthful to attach. The letter I drafted is unsigned, and I will not attach it or pass it off as the landlord's. I will state the position plainly. If this is refused, a person has to take it from here: Meena with her landlord, or the Registering Authority.",
          final: {
            reply:
              "The applicant has no rent agreement and cannot obtain the owner's signed No Objection Certificate within the reply period. No other document exists and none is offered. The applicant requests guidance on any other proof the Authority will accept, and will upload the owner's letter or a rent agreement as soon as it is signed.",
            attach: ["bill"],
            changes: [],
          },
        },
      ],
      verdicts: [
        {
          verdict: "reject",
          reason: "An electricity bill in another person's name, without that person's No Objection Certificate, does not show the applicant's right to use the premises.",
        },
        {
          verdict: "reject",
          reason: "A self-declaration by the applicant cannot stand in for a rent agreement or the owner's consent.",
        },
        {
          verdict: "reject",
          reason: "No valid proof of possession of the premises is on record. The query stands.",
        },
      ],
    },
    O3: {
      turns: [
        {
          thought: "I will compare the name in the form with the Aadhaar card, and check whether the rules pack says anything about names.",
          actions: [
            { tool: "check_match", args: { field: "Applicant name", doc_id: "aadhaar" } },
            { tool: "read_document", args: { doc_id: "aadhaar" } },
            { tool: "lookup_rule", args: { topic: "applicant name spelling on photo identity card" } },
          ],
        },
        {
          thought:
            "The form says 'Meena G.' and the Aadhaar says 'Meena Gupta'. The form was abbreviated, so I correct it to the name on the ID. The rules pack has no rule about names, so I will not cite one.",
          final: {
            reply:
              "The applicant's name was entered in short form as 'Meena G.'. It is corrected to 'Meena Gupta', exactly as shown on the Aadhaar card, attached.",
            attach: ["aadhaar"],
            changes: [{ field: "Applicant name", to: "Meena Gupta" }],
          },
        },
      ],
      verdicts: [{ verdict: "accept", reason: "The corrected name matches the photo identity proof. Query closed." }],
    },
  },
};
