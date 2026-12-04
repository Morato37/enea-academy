# Textures for "Create visual plan"

The textures come from the Enea Adobe library **Textures 1**. They were made
seamlessly tileable and downsized for the browser. Replace a file and the
visual plan uses the new version automatically. If a file is missing, the plan
paints a placeholder texture instead (each material names a `fallback`).

File name = material key, as `.jpg` or `.png` (seamlessly tileable, about
384–1024 px). The tile size applies to the width; non-square images keep their
aspect ratio. `thumbs/<key>.jpg` (80 × 80 px) are the previews in the area
picker; regenerate them when you replace a texture.

| File | Material | Catalogue section | Tile ≈ |
|------|----------|-------------------|--------|
| `lawn.jpg` | Lawn | Lawn & meadow | 12 m |
| `lawnLush.jpg` | Lawn, lush | Lawn & meadow | 12 m |
| `meadow.jpg` | Wildflower meadow | Lawn & meadow | 7 m |
| `moss.jpg` | Moss / shade lawn | Lawn & meadow | 6 m |
| `water.jpg` | Water / lake | Water | 15 m |
| `pool.jpg` | Pool | Water | 5 m |
| `paving.jpg` | Gravel, light grey | Paving & gravel | 3 m |
| `gravelWhite.jpg` | Gravel, white | Paving & gravel | 2 m |
| `gravelGrey.jpg` | Gravel, grey | Paving & gravel | 3 m |
| `asphalt.jpg` | Asphalt | Paving & gravel | 4 m |
| `concrete.jpg` | Concrete, smooth | Paving & gravel | 4 m |
| `slabs.jpg` | Stone slabs | Paving & gravel | 3 m |
| `slabsLight.jpg` | Concrete slabs, light | Paving & gravel | 4 m |
| `concretePavers.jpg` | Concrete pavers, grey | Paving & gravel | 4 m |
| `sandstone.jpg` | Sandstone slabs | Paving & gravel | 4 m |
| `tiles.jpg` | Tiles, light | Paving & gravel | 5 m |
| `pavers.jpg` | Stone pavers, stretcher bond | Paving & gravel | 3.56 m |
| `wildStone.jpg` | Natural stone setts | Paving & gravel | 3 m |
| `stonePaving.jpg` | Stone paving | Paving & gravel | 3 m |
| `cobbles.jpg` | Cobblestones | Paving & gravel | 3 m |
| `granite.jpg` | Granite setts | Paving & gravel | 1.3 m |
| `pebbles.jpg` | Pebble paving | Paving & gravel | 2 m |
| `quarryStone.jpg` | Quarry stone, grey | Paving & gravel | 3 m |
| `dryStone.jpg` | Dry stone, rustic | Paving & gravel | 3 m |
| `polygonal.jpg` | Crazy paving, grey | Paving & gravel | 4 m |
| `crazyPaving.jpg` | Crazy paving, concrete | Paving & gravel | 1.05 m |
| `limestone.jpg` | Limestone slabs | Paving & gravel | 2.58 m |
| `stones.jpg` | Stepping stones / natural stone | Paving & gravel | 3 m |
| `wood.jpg` | Wood deck | Decking | 2.5 m |
| `woodGrey.jpg` | Wood deck, grey | Decking | 3 m |
| `woodLight.jpg` | Wood deck, light | Decking | 3 m |
| `douglas.jpg` | Douglas fir boards | Decking | 0.84 m |
| `soil.jpg` | Soil | Soil & mulch | 4 m |
| `bark.jpg` | Bark mulch | Soil & mulch | 3 m |
| `marl.jpg` | Marl / hoggin | Soil & mulch | 4 m |
| `sand.jpg` | Sand | Soil & mulch | 4 m |
| `gravelLawn.jpg` | Stabilised gravel, light | Soil & mulch | 3 m |
| `perennials.jpg` | Perennials & grasses | Planting | 4 m |
| `flowers.jpg` | Flowering perennials | Planting | 10 m |
| `hydrangeaGreen.jpg` | Hydrangea (foliage) | Planting | 4 m |
| `hydrangeaPink.jpg` | Hydrangea, pink | Planting | 4 m |
| `hydrangeaRed.jpg` | Hydrangea, red | Planting | 4 m |
| `hydrangeaMixed.jpg` | Hydrangea, mixed | Planting | 4 m |
| `hydrangeaLilac.jpg` | Hydrangea, lilac | Planting | 4 m |
| `roses.jpg` | Roses, white | Planting | 4 m |
| `rhododendron.jpg` | Rhododendron | Planting | 4 m |
| `oleander.jpg` | Oleander | Planting | 4 m |
| `ferns.jpg` | Ferns | Planting | 3 m |
| `thymeBloom.jpg` | Thyme, flowering | Planting | 3 m |
| `thyme.jpg` | Thyme | Planting | 3 m |
| `groundcover.jpg` | Ground cover, mixed | Planting | 4 m |
| `ivy.jpg` | Ivy / dark ground cover | Planting | 4 m |
| `greenRoof.jpg` | Green roof / sedum | Planting | 4 m |
| `lavender.jpg` | Lavender | Planting | 2 m |
| `catmint.jpg` | Catmint (Nepeta) | Planting | 4 m |
| `pennisetum.jpg` | Pennisetum | Grasses | 4 m |
| `hakonechloa.jpg` | Hakonechloa | Grasses | 4 m |
| `miscanthus.jpg` | Miscanthus / Stipa | Grasses | 4 m |
| `calamagrostis.jpg` | Calamagrostis | Grasses | 4 m |
| `carex.jpg` | Carex / fine grass | Grasses | 3 m |
| `hedge.jpg` | Hedge | Hedges | 3 m |
| `taxus.jpg` | Yew hedge (Taxus) | Hedges | 3 m |
| `beech.jpg` | Beech hedge (Fagus) | Hedges | 3 m |

Reeds and buildings have no file: reeds use a painted placeholder, buildings
are drawn plain white.

The tile size in metres is `tileM` in `src/lib/visualPlan/materials.ts`. The
plan scale is read from the title block (e.g. "1:200") and can be changed in
the window.

Trees and shrubs are top views from **Trees Plan 1** and
**Perennials & Grasses Plan 1**, see `public/visual-plan/trees/` and
`src/lib/visualPlan/sprites.ts`. Every tree circle in the CAD plan gets a crown
of matching size.

Which CAD layers get which material is set in
`src/lib/visualPlan/materials.ts` and can be changed in the window under
"Layer mapping".

Single areas can be clicked in the window and set to another material
("Edit areas"). These changes apply to that one plan only and are saved in the
browser.

If a `…_EHL_…Stone_pavers` layer draws its hatch in two sizes (small bond
around the pool, large slabs on the path), the coarse part automatically
becomes "Stone slabs".
