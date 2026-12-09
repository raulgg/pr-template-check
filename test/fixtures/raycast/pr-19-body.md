## Summary

Layer 5 of 6, on #18. Adds the **Build X Search Link** AI tool. An extension user mentions `@x-search` in AI Chat or Quick AI and describes the posts they want. The AI tool returns `{ searchQuery, searchLink }`. It does not read posts or open the link.

- `src/tools/build-x-search-link.ts`: convert the request, find search problems, write the search query, and build the search. Problems are thrown so Raycast AI can retry. With no results tab in the request, it uses the preferred tab.
- Manifest `tools` entry and an `ai` keyword. `ai.yaml` instructions, including a `mentionedAccounts` line added because of the evals in #20.
- ESLint: `tools: ["lib", "features"]`. `docs/architecture.md`: the AI tool entrypoint.
- README "Ask Raycast AI" section, and a CHANGELOG entry.

The built schema has all 17 field descriptions intact, and `ray lint` passes.

## Why

People can ask Raycast AI for an X search in plain words, and get a search link that opens it on x.com.

## Verification

- [ ] I ran the [manual checks](https://github.com/raulgg/raycast-extension-x-search/blob/main/docs/testing.md#manual-checks) that apply with `npm run dev`, in AI Chat on macOS:
  - accounts, a hashtag, likes, and dates return a Markdown search link to the expected search
  - with no results tab in the prompt, the link uses the preferred tab (Top, then Latest)
  - "the latest posts" sets `resultsTab: "latest"`
  - "@x-search help" asks what to search
  - an impossible date gets retried or explained
- [ ] I opened the search on x.com: AI Chat, the search query from the first check, the preferred tab
- [x] `extension/CHANGELOG.md` entry, when extension users would notice the change: `[Build X Search Link AI Tool]`
- [x] `extension/README.md` updated, when what extension users see changes
- [x] `npm run quality-check`

