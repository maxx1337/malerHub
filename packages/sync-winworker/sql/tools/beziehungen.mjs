// Logische Verknüpfungen zwischen WinWorker-Tabellen (die DBs haben keine Fremdschlüssel).
// Gepflegt von Hand, geprüft von datenmodell.mjs: für jede Quelle wird gezählt, wie viele gesetzte Werte
// im Ziel gefunden werden (Trefferquote). Ergebnis steht in docs/winworker-datenmodell.md.
//
// Eintrag: { spalten, ziel, nur?, ausser?, notiz? }
//   spalten  Spaltennamen; gilt für jede Tabelle (aller WinWorker-DBs), die eine dieser Spalten hat
//   ziel     "Modul.Tabelle.Spalte" (Modul = DB ohne WinWorker_ und Mandant)
//   nur      optional: nur diese Tabellen ("Modul.Tabelle")
//   ausser   optional: diese Tabellen auslassen
//   notiz    optional: Hinweis für die Doku
//
// Neue Beziehung gefunden? Hier eintragen, `node datenmodell.mjs` laufen lassen, Ergebnis committen.
// Trefferquote unter ~90 %: Zuordnung zweifelhaft, mit Notiz versehen oder anderes Ziel prüfen.

const PROJEKT = "Projekte.Projekte.ProjektIndex";
const ADRESSE = "Adressen.Kunden.StammIndex";
const PERSON = "Personal.LohnEmpfaenger.StammIndex";
const MATERIAL = "Stammdaten.Material.StammIndex";

export const BEZIEHUNGEN = [
  // Projekte
  {
    spalten: [
      "lProjektIndex",
      "lProjektindex",
      "ProjektIndex",
      "PrjIndex",
      "lVorgabeProjektIndex",
      "lWinWorkerProjektIndex",
      "lProjektzweigVonProjekt",
    ],
    ziel: PROJEKT,
    ausser: ["Projekte.Projekte"],
  },
  { spalten: ["lProjektzweigVonProjekt"], ziel: PROJEKT, nur: ["Projekte.Projekte"], notiz: "Projektzweig" },

  // Adressen (Kunden, Objekte, Planer, Lieferanten liegen alle in Adressen.Kunden)
  {
    spalten: [
      "KundenIndex",
      "lKundenIndex",
      "lAdrIndex",
      "lAdrStammIndex",
      "lObjektIndex",
      "lPlanungIndex",
      "lLeistungsempfaengerIndex",
      "lEndkunde",
      "lVonAdrIndex",
      "lAbsenderIndex",
      "lLieferAdrIndex",
      "lHerstellerAdressIndex",
      "lRAdr",
      "lOAdr",
      "lPAdr",
      "lLAdr",
      "lWinWorkerStammIndex",
    ],
    ziel: ADRESSE,
  },
  {
    spalten: ["LieferantenIndex", "lLieferantenIndex"],
    ziel: ADRESSE,
    notiz: "Lieferant",
  },
  {
    spalten: ["lLieferantIndex"],
    ziel: ADRESSE,
    notiz: "Ziel unklar: in Bücher kaum Treffer, auch nicht in Adressen.Lieferanten",
  },
  {
    spalten: ["lKundeASP", "lObjektASP", "lPlanungASP", "lLeistungsempfaengerASP", "lAspIndex"],
    ziel: "Adressen.Ansprechpartner.StammIndex",
    notiz: "Ansprechpartner (lAdrIndex → Kunden); Lücken vermutlich gelöschte Ansprechpartner",
  },

  // Personen
  {
    spalten: [
      "lMitarbeiterIndex",
      "lMAIndex",
      "MAIndex",
      "nMAIndex",
      "lMABaustelle",
      "lMABetrieb",
      "lMASachbearbeiter",
      "lFahrerMitarbeiterIndex",
      "lVorgabeMAIndex",
      "lLohnempfaengerIndex",
      "PersonIndex",
      "lAusgegebenAnIndex",
      "lRueckgabeDurchIndex",
    ],
    ziel: PERSON,
  },
  {
    spalten: ["gFeiertagsgruppeID"],
    ziel: "Betriebsdaten.Feiertagsgruppen.gID",
    nur: ["Personal.LohnEmpfaenger"],
  },

  // Material
  {
    spalten: ["lMaterialIndex", "MaterialIndex", "lMaterialStammIndex", "StammIndexMaterial"],
    ziel: MATERIAL,
  },
  {
    spalten: ["StammIndex"],
    ziel: MATERIAL,
    nur: ["Positionen.AngPos_Material"],
    notiz: "Materialposition → Artikel; 0 = freier Text ohne Artikel",
  },

  // Positionen und Belege
  {
    spalten: ["uUniquePosId", "lPositionUniquePosID"],
    ziel: "Positionen.AngPos.uUniquePosId",
    ausser: ["Positionen.AngPos", "Positionen.AufPos", "Arbeitspakete.APAufPos"],
    notiz: "Angebotsposition (LV)",
  },
  {
    spalten: ["uUniquePosId"],
    ziel: "Positionen.AufPos.uUniquePosId",
    nur: ["Arbeitspakete.APAufPos"],
    notiz: "Aufmaßposition",
  },
  {
    spalten: ["gBuchID"],
    ziel: "Projekte.Bücher.gID",
    ausser: ["Projekte.Bücher", "Statistik.Leistung", "Statistik.Material"],
    notiz: "Beleg (Angebot, Rechnung …)",
  },
  {
    spalten: ["gBuchID"],
    ziel: "Projekte.Bücher.gID",
    nur: ["Statistik.Leistung", "Statistik.Material"],
    notiz: "Statistik behält auch gelöschte Belege (Vermutung)",
  },

  // Ressourcen, Termine
  {
    spalten: ["gRessourceID"],
    ziel: "Ressourcen.Ressourcen.gID",
    ausser: ["Ressourcen.Ressourcen"],
    notiz: "Lücken in Aktionen vermutlich gelöschte Ressourcen",
  },
  { spalten: ["gTerminID"], ziel: "Adressen.Termine.gID" },
  {
    spalten: ["gMobileUnitGuid"],
    ziel: "Personal.MobileUnits.gMobileUnitGuid",
    ausser: ["Personal.MobileUnits"],
    notiz: "Mobilgerät; Zuteilungen bleiben nach dem Löschen eines Geräts stehen (Vermutung)",
  },
  { spalten: ["gPlanID"], ziel: "Projekte.Plaene.gID" },
];
