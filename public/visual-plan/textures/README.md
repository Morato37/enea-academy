# Texturen für «Visuellen Plan erstellen»

Hier können die Enea-Standardtexturen abgelegt werden. Ist eine Datei vorhanden,
verwendet der visuelle Plan sie anstelle der generierten Platzhalter-Textur.

Dateiname = Material, als `.jpg` oder `.png` (nahtlos kachelbar):

| Datei            | Material                    |
|------------------|-----------------------------|
| `lawn.jpg`       | Rasen (Grundfläche)         |
| `meadow.jpg`     | Blumenwiese                 |
| `perennials.jpg` | Stauden & Gräser            |
| `reeds.jpg`      | Schilf                      |
| `hedge.jpg`      | Hecken                      |
| `trees.jpg`      | Bäume & Sträucher (Krone)   |
| `paving.jpg`     | Pflästerung                 |
| `slabs.jpg`      | Plattenbelag                |
| `stones.jpg`     | Trittplatten / Naturstein   |
| `wood.jpg`       | Holzdeck                    |
| `water.jpg`      | Wasser / See                |
| `building.jpg`   | Gebäude                     |

Die Texturen werden in Originalgrösse gekachelt (bei Auflösung «Standard»).
Welche CAD-Layer welches Material bekommen, steht in
`src/lib/visualPlan/materials.ts` und kann im Fenster unter «Layer-Zuordnung»
angepasst werden.
