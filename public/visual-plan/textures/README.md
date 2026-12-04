# Texturen für «Visuellen Plan erstellen»

Die Texturen stammen aus der Enea Adobe-Bibliothek **Textures 1**. Sie wurden
nahtlos kachelbar gemacht und für den Browser verkleinert. Wird eine Datei
ersetzt, verwendet der visuelle Plan automatisch die neue Version. Fehlt eine
Datei, erzeugt der Plan eine Platzhalter-Textur.

Dateiname = Material, als `.jpg` oder `.png` (nahtlos kachelbar, ca. 384–1024 px).
Die Kachelgrösse gilt für die Breite; nicht quadratische Bilder behalten ihr
Seitenverhältnis:

| Datei            | Material                    | Quelle (Textures 1)          | Kachel ≈ |
|------------------|-----------------------------|------------------------------|----------|
| `lawn.jpg`       | Rasen (Grundfläche)         | Livello 1 (Rasen hell)       | 12 m     |
| `meadow.jpg`     | Blumenwiese                 | Livello 1 (Wildblumen)       | 7 m      |
| `perennials.jpg` | Stauden & Gräser            | Hydrangea_white              | 4 m      |
| `flowers.jpg`    | Blühstauden (Blumenhecke)   | Blumen Hecke lila Kopie 5    | 10 m     |
| `reeds.jpg`      | Schilf                      | – (Platzhalter)              | 4 m      |
| `hedge.jpg`      | Hecken                      | Mixed hedge                  | 3 m      |
| `taxus.jpg`      | Eibenhecke (Taxus)          | Taxus                        | 3 m      |
| `paving.jpg`     | Pflästerung / Kies          | Gravel_light gray            | 3 m      |
| `slabs.jpg`      | Plattenbelag                | Stone plates                 | 3 m      |
| `pavers.jpg`     | Steinplatten im Verband     | painted-cmu-block-stretcher (2 × 2, Fugen verstärkt) | 3.56 m breit |
| `stones.jpg`     | Trittplatten / Naturstein   | Polygonal Stone plates       | 3 m      |
| `wood.jpg`       | Holzdeck                    | Wood deck                    | 2.5 m    |
| `water.jpg`      | Wasser / See                | Water (2)                    | 15 m     |
| `pool.jpg`       | Pool                        | Pool (Ausschnitt ohne Rand)  | 5 m      |
| `building.jpg`   | Gebäude                     | – (weiss)                    | –        |

Die Kachelgrösse in Metern steht in `src/lib/visualPlan/textures.ts`
(`TILE_METERS`). Der Plan-Massstab wird aus dem Schriftfeld gelesen
(z. B. «1:200») und kann im Fenster angepasst werden.

Bäume und Sträucher sind Draufsichten aus **Trees Plan 1** und
**Perennials & Grasses Plan 1**, siehe `public/visual-plan/trees/` und
`src/lib/visualPlan/sprites.ts`. Jeder Baumkreis im CAD-Plan bekommt eine
Krone in passender Grösse.

Welche CAD-Layer welches Material bekommen, steht in
`src/lib/visualPlan/materials.ts` und kann im Fenster unter «Layer-Zuordnung»
angepasst werden.

Einzelne Flächen lassen sich im Fenster anklicken und auf ein anderes Material
setzen («Flächen bearbeiten»). Diese Änderungen gelten nur für den einen Plan
und werden im Browser gespeichert.

Zeichnet ein Layer `…_EHL_…Stone_pavers` die Schraffur in zwei Grössen (kleiner
Verband um den Pool, grosse Platten auf dem Weg), wird der grobe Teil
automatisch zu «Plattenbelag».
