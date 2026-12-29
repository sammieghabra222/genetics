# Unravel: design

**Idea.** Your DNA is thread. A chromosome is a skein of dyed yarn. You grab it, pull, and it unravels into
one long strand; genes are coloured sleeves knitted round the strand, variants are sewing pins stuck in it, and the
strand itself, up close, is two plies twisted together: the double helix, with A, C, G, T as beads between.
The metaphor is also roughly true, so it teaches. Audience: curious people, no biology. Say what a thing is in
plain words first, term second.

**Not** the dark neon sci-fi DNA look. Tactile, saturated, soft matte yarn under studio light, on flat colour.

**One continuous zoom.** The whole site is a single dive, no page changes. The ground colour changes with depth
(interpolate smoothly) so you always feel how deep you are:

| level | ground | what you see |
|---|---|---|
| all | `#C9D3F7` periwinkle | 24 skeins hung in rows, true relative size, hard flat drop shadow |
| chromosome | `#FFC9B8` peach | one skein, big, bands visible; drag or scroll pulls the thread |
| thread | `#F7E08A` butter | straight strand with gene sleeves |
| gene | `#A9E0CC` mint | one gene: exons fat, introns thin; pins |
| letters | `#2B1744` aubergine | double helix, letter beads |

Ink on light grounds `#2B1744`; on aubergine `#FFF6E9`. Pins `#E8325A`. Paper (panels) `#FFFDF8`.
Bases: A `#FF6B4A`, T `#FFC93C`, G `#3DBE8B`, C `#4C7DFF`, N `#B9B2C6`. Letters printed on beads in `#2B1744`.
Each chromosome has its own dye hue spread round the wheel (engine exports `chromColor(id)`); dark G-bands are a
deeper shade of the same dye, centromere is a pinch with a wrap of ink-coloured thread.

**Type.** `Bagel Fat One` for the wordmark, headings, chromosome numbers and base letters only.
`Figtree Variable` for everything else. Sentence case. No all-caps labels, no emoji, no monospaced decoration.

**UI.** Few, chunky, paper-like pieces with solid ink-tinted hard shadow, radius 18+. Search is the hero at the top.
One side panel (bottom sheet on phones) with the story, trait or gene. A depth ruler down one edge shows how many letters
fit on screen ("50 letters across") and jumps between levels. Touch targets 44px, visible focus, full keyboard use,
`prefers-reduced-motion` respected, WCAG AA text.

**Honesty.** Traits are mostly many small effects: show the count and strength, use "linked to", never "the gene for".
Not medical advice (short line where diseases are shown). Thickness is not to scale and a real chromosome's
packing is messier than a neat coil; say so in the About note. Every fact links to its source.
