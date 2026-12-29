# Unravel

A playful way to explore the human genome. Every chromosome is a skein of yarn: pull the thread, meet the genes,
and zoom down to the real A, C, G and T letters. Search 27,000 genes and 30,000 traits and diseases.

    npm install
    npm run dev

- `src/types.ts` is the contract between the data store, the 3D engine and the interface
- `docs/DESIGN.md` is the look and the ideas behind it; `docs/DATA.md` covers sources, licenses and rebuilding `public/data`
- `node scripts/check_data.mjs` checks the data, the search and the story letters

Live at https://main.d2j48iwrwlngxp.amplifyapp.com. `npm run deploy` builds and uploads a new version.
