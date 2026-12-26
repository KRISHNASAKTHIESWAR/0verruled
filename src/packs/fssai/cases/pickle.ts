import type { CaseFile, Script } from "@/core/types";

// Fictional sample case. All names, addresses and documents are invented.
const d = new Date(Date.now() - 19 * 86400000).toISOString().slice(0, 10); // reverted 19 days ago

export const pickleCase: CaseFile = {
  id: "pickle",
  packId: "fssai",
  title: "Sunita's homemade pickles",
  blurb: "A home pickle maker in Indore. Her registration came back with three queries.",
  owner: "Sunita Devi",
  application: {
    "Applicant name": "Sunita Devi",
    "Business name": "Sunita Homemade Achaar",
    "Applied for": "Registration (Form A)",
    "Kind of Business": "Retailer",
    "Annual turnover (Rs)": "4,00,000",
    "Production capacity (kg/day)": "15",
    "Premises address": "House No. 14, Shanti Nagar, Indore 452001",
  },
  documents: [
    {
      id: "aadhaar",
      title: "Aadhaar card (photo ID)",
      text: "Government of India. Name: Sunita Devi. Year of birth: 1984. Female. Address: W/O Ramesh Kumar, House No. 41, Shanti Nagar, Indore, Madhya Pradesh 452010.",
    },
    {
      id: "rent",
      title: "Rent agreement",
      text: "RENT AGREEMENT dated 1 April 2026 between Shri Mahesh Joshi (Landlord) and Shri Ramesh Kumar (Tenant) for the premises at House No. 41, Shanti Nagar, Indore 452010, for a period of 11 months at a monthly rent of Rs 6,500. Signed by both parties.",
    },
    {
      id: "bill",
      title: "Electricity bill",
      text: "MP Paschim Kshetra Vidyut Vitaran Co. Ltd. Consumer name: Ramesh Kumar. Service address: House No. 41, Shanti Nagar, Indore 452010. Bill month: November 2026. Amount: Rs 1,180.",
    },
    {
      id: "declaration",
      title: "Self-declaration by applicant",
      text: "I, Sunita Devi, declare that I prepare mango, lemon and chilli pickles in my own kitchen and sell them in jars to neighbours and at the weekly market. I make about 15 kg of pickle in a day. I follow the basic hygiene requirements of Schedule 4, Part I.",
    },
  ],
  notice:
    "Application reverted. 1. Kind of Business selected does not match the nature of activity described by the applicant; clarify and correct. 2. Proof of possession of premises is not in the name of the applicant; submit valid proof. 3. Address of premises mentioned in the application does not match the uploaded document.",
  noticeDate: d,
  hints: [
    {
      keywords: ["ramesh", "husband", "related", "relation", "noc", "permission", "letter", "name"],
      answer: "Ramesh Kumar is my husband. He has signed a letter saying I can run the pickle business from our house.",
      addDoc: {
        id: "noc",
        title: "No Objection Certificate from Ramesh Kumar",
        text: "NO OBJECTION CERTIFICATE. I, Ramesh Kumar, tenant of House No. 41, Shanti Nagar, Indore 452010 under the rent agreement dated 1 April 2026, have no objection to my wife Sunita Devi running her food business 'Sunita Homemade Achaar' from these premises. Signed: Ramesh Kumar. Date: 20 December 2026.",
      },
    },
  ],
};

export const pickleScript: Script = {
  objections: [
    {
      id: "O1",
      title: "Wrong kind of business",
      quote: "Kind of Business selected does not match the nature of activity described by the applicant; clarify and correct.",
      plain: "You ticked 'Retailer', but you make the pickles yourself, so the form doesn't match what you really do.",
      plainHi: "आपने 'रिटेलर' चुना है, लेकिन आप अचार खुद बनाती हैं, इसलिए फ़ॉर्म आपके असली काम से मेल नहीं खाता।",
    },
    {
      id: "O2",
      title: "House papers not in your name",
      quote: "Proof of possession of premises is not in the name of the applicant; submit valid proof.",
      plain: "The paper showing you can use the house has someone else's name on it, not yours.",
      plainHi: "घर के इस्तेमाल का जो काग़ज़ लगाया है उस पर आपका नहीं, किसी और का नाम है।",
    },
    {
      id: "O3",
      title: "Address doesn't match",
      quote: "Address of premises mentioned in the application does not match the uploaded document.",
      plain: "The address you typed in the form is different from the address on your papers.",
      plainHi: "फ़ॉर्म में लिखा पता आपके काग़ज़ों पर लिखे पते से अलग है।",
    },
  ],
  plays: {
    O1: {
      turns: [
        {
          thought:
            "The form says Retailer. I need to see what Sunita actually does, what the rule says about Kind of Business, and whether a change affects which category she qualifies for.",
          actions: [
            { tool: "read_document", args: { doc_id: "declaration" } },
            { tool: "lookup_rule", args: { topic: "kind of business manufacturer or retailer" } },
            { tool: "check_tier", args: {} },
          ],
        },
        {
          thought:
            "Her own declaration says she prepares the pickles herself. Under R3 that makes her a manufacturer, not a retailer. The fix is to correct the form.",
          final: {
            reply:
              "The Kind of Business was selected as Retailer in error. As stated in the attached self-declaration, the applicant prepares the pickles herself, so it is corrected to Manufacturer [R3].",
            attach: ["declaration"],
            changes: [{ field: "Kind of Business", to: "Manufacturer (petty food manufacturer)" }],
          },
        },
        {
          thought:
            "The officer is right: a manufacturer's category depends on capacity. check_tier already confirmed that 15 kg/day and Rs 4 lakh are inside the Registration limits, so I will state that with the rule.",
          final: {
            reply:
              "The Kind of Business was selected as Retailer in error and is corrected to Manufacturer, as the applicant prepares the pickles herself (self-declaration attached) [R3]. Production capacity is 15 kg per day and annual turnover is Rs 4,00,000. Both are within the limits for Registration in Form A (100 kg per day and Rs 12 lakh) [R1], so the application category remains Registration.",
            attach: ["declaration"],
            changes: [{ field: "Kind of Business", to: "Manufacturer (petty food manufacturer)" }],
          },
        },
      ],
      verdicts: [
        {
          verdict: "reject",
          reason:
            "Kind of Business is corrected, but a manufacturer must state the daily production capacity and confirm that Registration remains the correct category. This is not addressed.",
        },
        {
          verdict: "accept",
          reason:
            "Kind of Business now matches the declared activity, and capacity and turnover are within Registration limits. Query closed.",
        },
      ],
    },
    O2: {
      turns: [
        {
          thought:
            "I need to see whose name is on the premises documents, compare it with the applicant, and check what the rules pack says about documents in another person's name.",
          actions: [
            { tool: "read_document", args: { doc_id: "rent" } },
            { tool: "read_document", args: { doc_id: "aadhaar" } },
            { tool: "lookup_rule", args: { topic: "premises possession proof not in name of applicant noc" } },
          ],
        },
        {
          thought:
            "The rent agreement names Ramesh Kumar as tenant. Sunita's Aadhaar says 'W/O Ramesh Kumar', so he may be her husband, but I must not assume. A No Objection Certificate from him is the usual fix. Only he can sign one, but I can prepare the wording so that getting it takes him a minute.",
          actions: [
            {
              tool: "draft_letter",
              args: {
                template: "noc",
                signer: "Ramesh Kumar",
                signer_role: "tenant under the rent agreement dated 1 April 2026",
                applicant: "Sunita Devi",
                business: "Sunita Homemade Achaar",
                address: "House No. 41, Shanti Nagar, Indore 452010",
              },
            },
          ],
        },
        {
          thought:
            "The letter is drafted but unsigned, so it is not a document I can attach. I will ask Sunita how he is related to her and whether a signed letter already exists, and give her the draft in case it does not.",
          ask: "The rent agreement is in Ramesh Kumar's name, not yours. How is he related to you, and has he signed a letter allowing you to run the business from this house? If not, I have drafted one for him to sign.",
          letter: "noc",
        },
        {
          thought: "Sunita says Ramesh is her husband and has signed a letter. I will read it before relying on it.",
          actions: [{ tool: "read_document", args: { doc_id: "noc" } }],
        },
        {
          thought:
            "The NOC names the same premises and the same rent agreement, and it is signed by the tenant on record. Together with the rent agreement it shows she may use the premises.",
          final: {
            reply:
              "The premises are rented in the name of the applicant's husband, Shri Ramesh Kumar (rent agreement dated 1 April 2026, attached). A No Objection Certificate signed by him, permitting the applicant to run the food business from these premises, is attached. The applicant's Aadhaar shows the same address and her relationship to him.",
            attach: ["rent", "noc", "aadhaar"],
            changes: [],
          },
        },
      ],
      verdicts: [
        {
          verdict: "accept",
          reason:
            "Rent agreement and No Objection Certificate from the tenant on record are furnished for the same premises. Query closed.",
        },
      ],
    },
    O3: {
      turns: [
        {
          thought:
            "I will test the address typed in the form against each address document, and check the rule on mismatches.",
          actions: [
            { tool: "check_match", args: { field: "Premises address", doc_id: "rent" } },
            { tool: "check_match", args: { field: "Premises address", doc_id: "bill" } },
            { tool: "check_match", args: { field: "Premises address", doc_id: "aadhaar" } },
            { tool: "lookup_rule", args: { topic: "address mismatch house number pincode" } },
          ],
        },
        {
          thought:
            "All three documents agree with each other: House No. 41 and PIN 452010. Only the form says 14 and 452001. Three independent documents are right and the form has a typing error, so I don't need to ask Sunita. The form gets corrected, not the documents.",
          final: {
            reply:
              "The address in the application contained a typing error (House No. 14, PIN 452001). The correct address is House No. 41, Shanti Nagar, Indore 452010, as shown on the rent agreement, the electricity bill and the applicant's Aadhaar, all attached. The application is corrected accordingly [R6].",
            attach: ["rent", "bill", "aadhaar"],
            changes: [{ field: "Premises address", to: "House No. 41, Shanti Nagar, Indore 452010" }],
          },
        },
      ],
      verdicts: [
        {
          verdict: "accept",
          reason: "Corrected address matches the rent agreement and electricity bill. Query closed.",
        },
      ],
    },
  },
};
