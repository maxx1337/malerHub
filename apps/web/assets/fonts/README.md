# Schriften für den PDF-Nachweis

Noto Sans Regular und Bold (SIL Open Font License 1.1, siehe `OFL.txt`, ohne reservierten Namen).
Quelle: https://github.com/notofonts/latin-greek-cyrillic

Die Dateien sind auf lateinische Zeichen zugeschnitten (je ca. 30 kB statt 430 kB), weil sie
vollständig ins PDF eingebettet werden. Enthalten: Basic Latin, Latin-1, Latin Extended-A und
typografische Satzzeichen. Nicht enthalten sind z. B. Kyrillisch, Griechisch und Latin Extended-B
(rumänisch ș/ț mit Komma); solche Zeichen fehlen im PDF
ohne Fehlermeldung (aus „Ștefan“ wird „tefan“).

Neu erzeugen (fonttools, `pip install fonttools`), aus den Original-Dateien:

```bash
pyftsubset NotoSans-Regular.full.ttf --unicodes="U+0000-007F,U+00A0-00FF,U+0100-017F,U+2000-206F" --layout-features=kern --no-hinting --desubroutinize --name-IDs='*' --name-languages='*' --output-file=NotoSans-Regular.ttf
```

Für Bold ebenso. Danach `pnpm test apps/web/src/modules/license-check/pdf.test.ts`.
