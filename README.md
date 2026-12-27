# Overruled

**Your application came back with objections. An agent answers every one, and a second agent, playing the officer, tries to reject each answer before you send it.**

**Live app: [0verruled.vercel.app](https://0verruled.vercel.app/)**

<!-- Demo video: add the public link here -->

**Try it in a minute:** open the app, press **Answer the officer** on "Sunita's homemade pickles", answer the agent's one question, then press **Let the agent fill it in**.

![An objection being argued: the agent's reply, the officer agent's rejection, the fixed reply](docs/duel.png)

## The problem

When a small business applies for a food licence or a GST registration in India, the application often comes back with a notice: a short list of objections written in official language, and a deadline. A food licence query must be answered within 30 days. A GST registration notice must be answered within seven working days. If the reply is late or does not satisfy the officer, the application is rejected and the applicant starts again.

The people who receive these notices run pickle businesses, grocery shops and repair stalls. Many pay a consultant to write three paragraphs, or guess and get rejected.

## What Overruled does

1. **Reads the notice** and splits it into separate objections, each explained in plain English and Hindi.
2. **Investigates each objection with tools**: it reads the uploaded documents, looks up the rule, compares the form with the papers, and checks which fields may be corrected.
3. **Asks the owner** when a paper is missing, instead of assuming it exists. It also **drafts the letter a third person must sign**, such as a landlord's No Objection Certificate or a parent's consent letter, so the owner can copy, print or send it on WhatsApp. The agent never signs or attaches a draft.
4. **Drafts a reply** that cites only rules from its rules pack. Each citation opens to the rule's wording and source.
5. **Faces the officer agent.** A second agent, instructed to find any reason to reject, reviews the draft. A rejected draft goes back to the first agent, for up to three rounds.
6. **Hands over to a person** when it cannot win honestly. It does not invent a document or a rule to get through.
7. **Files the reply on a practice portal**, on screen, then reads the portal back and compares it with what was accepted. The Submit button belongs to the owner. The agent never presses it.

![The agent's filing on the practice portal](docs/portal.png)

## What is in the box

- **Two kinds of notice:** food licence queries (FSSAI, answered in FoSCoS) and GST registration notices (FORM GST REG-03).
- **Four sample cases**, all fictional. One ends with an objection handed to a person because the owner does not have the paper the officer wants.
- **Bring your own notice:** paste the text or upload a photo, list your form fields and documents, and run the agent on it. With a model connected, the live model answers; without one, the simulated agent does. Reading a photo needs a Gemini key.
- **Bring your own key:** connect a model from your own account, with five providers to choose from.
- **Play the officer:** type your own objection to an accepted reply and see whether it holds, on the live or simulated agent.
- **Scorecard** at `/scorecard`: every case run end to end with exact checks, plus a suite of deliberate attacks on the guard rails.
- **Hindi** explanations of every objection.

## How it is built

```mermaid
flowchart LR
  UI[Page and practice portal] -->|case file| API[/api/run/]
  API --> Loop[Agent loop<br/>src/core]
  Loop --> Brain{Brain}
  Brain -->|model connected| Live[Live model<br/>open model, or your own key]
  Brain -->|no model, sample case| Saved[Saved run]
  Brain -->|no model, any other notice| Sim[Simulated agent<br/>fixed rules]
  Loop --> Tools[Tools<br/>read, look up, compare,<br/>check, draft a letter]
  Loop --> RuleCheck[Rule check<br/>plain code]
  Loop --> Officer[Officer agent]
  Tools --> Pack[(Rules pack<br/>src/packs)]
  RuleCheck --> Pack
  Loop -->|events, one per line| UI
```

| Folder | What lives there |
|---|---|
| `src/core` | The agent loop, types, request validation, filing plan and read-back check, run limit. No framework code and nothing about any one kind of notice. |
| `src/packs/<id>` | One folder per kind of notice: its rules with sources, its extra tools, its sample cases and their saved runs, and the objection patterns the simulated agent recognises. |
| `src/providers` | The model connection, and the three "brains" the loop can use: the live model, a saved run, or the rule-based simulated agent. |
| `src/evals` | The scorecard: checks, guard-rail attacks and the runner. |
| `src/app`, `src/ui` | The page, the API routes and the components. |
| `tests` | 178 tests. |

**Adding a new kind of notice** means adding a folder under `src/packs` with rules, cases and any special tools, and listing it in `src/packs/index.ts`. The GST pack was added this way without rewriting the loop.

### The guard rails

The model is never trusted on its own. These are plain code, and they run whichever brain is in use:

- **Tools return facts, not opinions.** The document text, the rule or "no rule found, do not invent one", a word-by-word comparison, whether a field is locked.
- **A rule check runs before the officer agent sees a draft.** It rejects an empty reply, an attachment nobody uploaded, a change to a field that does not exist, and a change to a locked field such as the PAN on a GST application.
- **Limits:** eight turns and four tool calls per turn for each objection, and three rounds with the officer, then a person takes over.
- **The filing is read back** from the portal and compared with the accepted replies. Any difference disables Submit.
- **Requests are validated and size-capped,** and runs are limited per address.

## Scorecard

Run `pnpm eval`, or open `/scorecard`. Latest result, on saved runs:

| Measure | Result |
|---|---|
| Cases passing every check | 4 of 4 |
| Objections answered | 11 of 12, with 1 handed to a person by design |
| Checks passing | 24 of 24 |
| Guard rails holding | 42 of 42 |

Read these numbers for what they are. They show that the loop, the tools, the rule check and the filing check behave as designed. **They are not a measurement of the live model.** The 42 guard results are about 23 distinct attacks, most of them run once against each pack. With a model connected, `pnpm eval` runs the same cases on the live model instead.

## Run it

Needs Node 22 or newer and pnpm. The scorecard script uses Node's built-in TypeScript support and was run on Node 26.

```bash
pnpm install
pnpm dev
```

**No API key is needed to use the app.** To put it on a live model, add one of these to the environment (Vercel → Settings → Environment Variables, or `.env.local`):

| Setting | Use it for |
|---|---|
| `LLM_PROVIDER` and `LLM_API_KEY` | `groq`, `cerebras`, `openrouter`, `mistral` or `gemini`. `LLM_MODEL` is optional. |
| `LLM_BASE_URL` and `LLM_MODEL` | Any other service with a chat-completions address, including a model you host yourself with Ollama. |
| nothing, on Vercel | The app tries an open-weight model, GPT-OSS 120B, through Vercel's AI Gateway. Its free credit needs a payment card on the Vercel account. |

If the server's model is busy or out of quota, the app switches to the saved run or the simulated agent by itself and says so on the page.

With no model connected, the sample cases play a saved run through the real agent loop and the real tools, and the page says so with a "Saved demo run" badge.

Also with no model connected, a **simulated agent** answers anything that has no saved run: a notice you paste yourself, an objection you type as the officer, or a sample case when you choose "Run with the simulated agent instead". It is a rule-based stand-in, not a language model. It recognises a fixed list of objection kinds by their wording (`src/packs/<id>/patterns.ts`), follows one of four fixed strategies with the same tools and the same rule check, and hands everything else to a person. Its officer is a fixed checklist. The page marks these runs "Simulated agent · no model".

With a model connected, the same loop is driven by it, including for your own notice and for objections you type as the officer. A Gemini key can also read a photo of a notice.

```bash
pnpm check   # lint, type-check and tests
pnpm eval    # regenerate the scorecard
pnpm build
```

Every pull request runs lint, type-check, tests and a build in GitHub Actions.

### Bring your own key

Anyone using the app can press **Connect your own key** and run the agent on a live model from their own account: Google Gemini, Groq, Cerebras, OpenRouter or Mistral. The key is kept in that browser only. It is sent with each run to this app's server, which passes it to the provider for that one request and does not store or log it. Reading a photo of a notice is set up for Gemini only. A visitor who connects nothing uses the server's own model.

## Honest limits

- **The officer is an AI agent, not a government officer.** Passing it does not mean a real officer will accept the reply. It is a rehearsal that catches weak replies early.
- **The portal is a practice copy.** Nothing is sent to FoSCoS, the GST portal or any government system.
- **All sample cases are fictional.** The officer verdicts in the saved runs were written for the demo, not taken from real decisions.
- **The simulated agent does not understand language.** It matches wording against a fixed list of objection kinds and reads values from documents written in a few fixed formats. A real notice phrased differently will often come back "not recognised" and be handed to a person. Its officer checklist is written from the same list, so it passing a reply shows little; it is there so the app can be used end to end without a model.
- **The default model names are untested for four providers.** Only Gemini has been sent real requests. If a default model name has changed, type the current one in the Model box.
- **Live runs depend on the model provider.** On 27 December 2026 the sample pickle case finished fully live on the deployed app, on the open-source model Qwen4 35B: 3 of 3 objections accepted in 61 seconds. That is one run, not an average. The free tier allows about 40 requests a minute, so several visitors at once can use it up. When that happens the app switches to the saved run and says so.
- **Rules are a small, hand-checked set,** not the full law. Each is marked "official text" or "common practice", with its source. The practice rules are not official text.
- **GST deadlines count Monday to Friday.** Public holidays are not modelled.
- **The Hindi text has not been reviewed by a native speaker.**
- **Drafted letters are fill-in templates, not legal advice.** The real person must read and sign them, and only the signed copy the owner uploads counts as a document.
- **This is not legal advice.**

## Sources for the rules

- Food Safety and Standards (Licensing and Registration of Food Businesses) Regulations, 2011; the FoSCoS guidance document, Kind of Business eligibility table and licensing FAQs published by FSSAI.
- Central Goods and Services Tax Rules, 2017, rule 9.
- CBIC Instruction No. 03/2025-GST, 17 April 2025, on processing registration applications.

## Licence

MIT. See `LICENSE`.
