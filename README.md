# 0verruled

Your application came back with objections. An agent answers every one, and an officer agent tries to reject each answer first.

Hackathon prototype. A full README with setup, architecture and limits is coming; see `docs/` as it grows.

## Run it

```bash
pnpm install
cp .env.example .env.local   # optional: add a Gemini API key for the live model
pnpm dev
```

Without a key the app plays a saved run through the real agent loop.

## Check it

```bash
pnpm check   # lint, type-check and tests
```
