# 0042: Spracheingabe bei Meldungen über ein Speech-to-Text-Modell

Status: angenommen (30.12.2026)

## Kontext

Auf der Baustelle ist Tippen mühsam. Die Spracherkennung des Browsers (Web Speech API) schickt die Stimme an Google oder Apple, ohne Vertrag mit uns, und ist in der iPhone-App vom Startbildschirm unzuverlässig.

## Entscheidung

- Das Handy nimmt auf (`MediaRecorder`), der eigene Server schickt die Aufnahme an ein Speech-to-Text-Modell und gibt nur den Text zurück.
- Anbieter: IONOS AI Model Hub, `openai/whisper-large-v3`, Verarbeitung in Deutschland. OpenAI-kompatible Schnittstelle, daher über `TRANSCRIPTION_URL` und `TRANSCRIPTION_MODEL` austauschbar.
- Ohne `TRANSCRIPTION_API_KEY` gibt es die Funktion nicht. Kosten: je Audiominute (Preisliste IONOS, Stand 12/2026: 0,0025 €).
- Nichts wird gespeichert oder geloggt, keine Aufnahme in der Outbox. Ohne Netz bleibt Tippen oder das Mikrofon der Tastatur.

## Folgen

- Neuer Unterauftragsverarbeiter ([privacy.md](../privacy.md)).
- Ein Schalter für die ganze Instanz, nicht je Betrieb.
- Erkennungsqualität bei Lärm und Dialekt ist auf echten Geräten noch zu prüfen.
