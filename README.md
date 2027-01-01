# Unravel

A playful way to explore the human genome. Every chromosome is a skein of yarn: pull the thread, meet the genes,
and zoom down to the real A, C, G and T letters. Search 27,000 genes and 30,000 traits and diseases.

The Human atlas (`#/neighbours`) lets you explore 2,679 overlapping records by region, place and community.
377 DNA profiles link to 443 study samples and 41,081 comparisons in four datasets. The atlas finds shared studies
and keeps their rankings separate. See [sources and methods](docs/DATA.md) for coverage and rebuild steps.
The historical and community directories use noncommercial licenses.

    npm install
    npm run dev

- `src/types.ts` is the contract between the data store, the 3D engine and the interface
- `docs/DESIGN.md` is the look and the ideas behind it; `docs/DATA.md` covers sources, licenses and rebuilding `public/data`
- `node scripts/check_peoples.mjs` checks map coverage, comparisons and community search offline
- `node scripts/check_data.mjs` checks the data, the search and the story letters

Live at https://main.d2j48iwrwlngxp.amplifyapp.com. `npm run deploy` builds and uploads a new version.
