import type { QuizQuestion } from "./domain";
import type { FreePackageId } from "./free-packages";

/**
 * Standardthemen: selbst geschriebene Startinhalte, die ein Betrieb als Entwurf übernimmt, prüft und
 * veröffentlicht (ADR 0035). Allgemein gehalten, nichts Betriebsspezifisches. Grundlage der Fakten sind die
 * Regeln der BG BAU, die Texte sind nicht von dort übernommen.
 */
export interface TopicTemplate {
  id: string;
  title: string;
  /** Gefahrstoffe und Biostoffe: Gespräch und Unterschrift sind Pflicht. */
  hazardous: boolean;
  body: string;
  questions: QuizQuestion[];
  /** Passende kostenlose Lernpakete zum Selbst-Herunterladen. */
  packages: FreePackageId[];
}

const list = (items: string[]) => items.map((item) => `- ${item}`).join("\n");

/** Alle Texte sind gleich aufgebaut: warum, so geht es, verboten, im Gespräch klären. */
const text = (t: { why: string; rules: string[]; never: string[]; talk: string[] }): string =>
  [
    "## Darum geht es",
    t.why,
    "## So arbeiten Sie sicher",
    list(t.rules),
    "## Das ist verboten",
    list(t.never),
    "## Im Gespräch klären",
    list(t.talk),
  ].join("\n\n");

const question = (
  text: string,
  options: string[],
  correct: number | number[],
  hint: string,
): QuizQuestion => ({ text, options, correct: [correct].flat(), hint });

export const TOPIC_TEMPLATES: readonly TopicTemplate[] = [
  {
    id: "grundregeln",
    title: "Grundregeln auf der Baustelle",
    hazardous: false,
    packages: ["verhalten", "verantwortung", "massnahmen"],
    body: text({
      why: "Die meisten Unfälle passieren durch Stolpern, Eile und fehlende Absprachen. Ihr Betrieb sorgt für sichere Arbeitsplätze. Sie halten sich an die Regeln und melden, was nicht sicher ist.",
      rules: [
        "Vor Beginn kurz umsehen: Kanten, Öffnungen, Strom, andere Gewerke.",
        "Schutzausrüstung tragen, die für die Arbeit vorgeschrieben ist. Sicherheitsschuhe gehören auf der Baustelle immer dazu.",
        "Wege und Treppen frei halten. Kabel so legen, dass niemand stolpert.",
        "Mängel sofort der Bauleitung oder dem Büro melden. Defekte Geräte nicht mehr benutzen.",
        "Bei unmittelbarer, erheblicher Gefahr: Arbeit stoppen, Bereich verlassen, andere warnen.",
        "Wer eine Aufgabe nicht kennt, fragt vorher nach.",
      ],
      never: [
        "Unter Alkohol, Drogen oder müde machenden Medikamenten arbeiten, wenn Sie dadurch sich oder andere gefährden.",
        "Schutzeinrichtungen entfernen oder überbrücken.",
        "Gesperrte Bereiche betreten.",
      ],
      talk: [
        "Wer ist auf der Baustelle verantwortlich und wie erreichen Sie diese Person?",
        "Welche besonderen Gefahren gibt es auf der aktuellen Baustelle?",
        "Wo liegen Betriebsanweisungen und Schutzausrüstung?",
      ],
    }),
    questions: [
      question(
        "Sie sehen auf der Baustelle ein loses Geländer. Was tun Sie?",
        [
          "Vorsichtig daran vorbeigehen.",
          "Nichts, das Geländer gehört einem anderen Gewerk.",
          "Andere warnen und den Mangel sofort melden.",
        ],
        2,
        "Mängel gefährden alle. Melden müssen Sie auch, was nicht zu Ihrer Arbeit gehört.",
      ),
      question(
        "Es besteht unmittelbare, erhebliche Gefahr. Dürfen Sie die Arbeit abbrechen?",
        ["Ja, Sie dürfen den Arbeitsplatz sofort verlassen.", "Nein, erst muss der Chef zustimmen."],
        0,
        "Bei unmittelbarer, erheblicher Gefahr dürfen Sie sich sofort in Sicherheit bringen. Danach melden Sie es.",
      ),
      question(
        "Eine Schutzabdeckung stört bei der Arbeit. Was gilt?",
        [
          "Kurz abnehmen ist erlaubt.",
          "Sie bleibt dran. Wenn es so nicht geht, fragen Sie nach.",
          "Erfahrene Kollegen dürfen sie abnehmen.",
        ],
        1,
        "Schutzeinrichtungen dürfen nicht entfernt oder überbrückt werden, auch nicht kurz.",
      ),
      question(
        "Was hilft gegen Stolpern? Mehrere Antworten sind richtig.",
        ["Kabel an der Wand entlang legen.", "Material im Treppenhaus lagern.", "Abfall gleich wegräumen."],
        [0, 2],
        "Wege und Treppen müssen frei bleiben. Kabel und Abfall gehören nicht in den Laufweg.",
      ),
    ],
  },
  {
    id: "leitern",
    title: "Leitern und Tritte",
    hazardous: false,
    packages: ["leitern"],
    body: text({
      why: "Stürze von Leitern enden oft mit schweren Verletzungen, auch aus geringer Höhe. Eine Leiter ist nur für kurze, leichte Arbeiten gedacht. Prüfen Sie zuerst: Geht es mit Gerüst, Podest oder Arbeitsbühne sicherer?",
      rules: [
        "Leiter vor jeder Benutzung ansehen: Holme, Stufen, Füße, Gelenke, Spreizsicherung.",
        "Auf festen, ebenen Boden stellen. Im Verkehrsweg absperren, Türen sichern.",
        "Anlegeleiter im richtigen Winkel anlegen: Stufenleiter 60 bis 70 Grad, Sprossenleiter 65 bis 75 Grad.",
        "Wer oben aussteigt, braucht mindestens 1 m Leiter über der Austrittskante.",
        "Beim Arbeiten mit beiden Füßen auf einer Stufe oder Plattform stehen, nicht auf einer Sprosse.",
        "Bei mehr als 2 m Standhöhe höchstens 2 Stunden je Schicht von der Leiter arbeiten. Mehr als 5 m Standhöhe ist nicht erlaubt.",
        "Höchstens 10 kg Werkzeug und Material mitnehmen.",
      ],
      never: [
        "Beschädigte Leitern benutzen oder selbst flicken. Aussondern und melden.",
        "Eine Stehleiter wie eine Anlegeleiter anlehnen oder von ihr auf andere Flächen übersteigen.",
        "Auf den obersten Stufen stehen: bei der Stehleiter die obersten 2, bei der Anlegeleiter die obersten 3.",
        "Mit der Leiter „laufen“ oder sich weit zur Seite hinauslehnen.",
      ],
      talk: [
        "Welche Leitern hat der Betrieb und woran erkennt man die letzte Prüfung?",
        "Für welche Arbeiten nehmen wir statt der Leiter ein Gerüst oder Podest?",
        "Wohin kommen beschädigte Leitern?",
      ],
    }),
    questions: [
      question(
        "Eine Stufe der Leiter hat einen Riss. Was tun Sie?",
        [
          "Mit Klebeband umwickeln und weiterarbeiten.",
          "Leiter nicht mehr benutzen, kennzeichnen und melden.",
          "Diese Stufe einfach auslassen.",
        ],
        1,
        "Beschädigte Leitern werden aussortiert und nicht geflickt.",
      ),
      question(
        "Wie weit muss die Anlegeleiter über die Austrittskante ragen, wenn Sie oben aussteigen?",
        ["Gar nicht", "Etwa 30 cm", "Mindestens 1 m"],
        2,
        "Nur mit mindestens 1 m Überstand können Sie sich beim Aussteigen sicher festhalten.",
      ),
      question(
        "Sie streichen eine Wand auf der Stehleiter. Worauf achten Sie? Mehrere Antworten sind richtig.",
        [
          "Mit beiden Füßen auf einer Stufe oder Plattform stehen.",
          "Die obersten 2 Stufen nicht betreten.",
          "Weit zur Seite lehnen, um Zeit zu sparen.",
        ],
        [0, 1],
        "Leiter lieber einmal mehr umstellen. Wer sich hinauslehnt, kippt mit der Leiter um.",
      ),
      question(
        "Sie wollen die Leiter ein Stück versetzen. Was ist richtig?",
        ["Absteigen und die Leiter umstellen.", "Oben bleiben und die Leiter „laufen“ lassen."],
        0,
        "Beim „Laufen“ kann die Leiter wegrutschen oder kippen. Immer erst absteigen.",
      ),
    ],
  },
  {
    id: "geruest",
    title: "Gerüste sicher benutzen",
    hazardous: false,
    packages: [],
    body: text({
      why: "Auf dem Gerüst arbeiten Sie sicher, solange es vollständig ist. Fehlt ein Teil des Geländers, ein Belag oder ein Anker, kann jemand abstürzen oder das ganze Gerüst versagen.",
      rules: [
        "Nur freigegebene Gerüste betreten. Die Kennzeichnung am Aufstieg zeigt Lastklasse und Verwendung.",
        "Vor der Benutzung ansehen: Beläge, Seitenschutz auf allen Seiten, Aufstieg, Verankerung, Standfläche.",
        "Nur die vorgesehenen Aufstiege benutzen. Klappen nach dem Durchsteigen schließen.",
        "Last begrenzen: Personen, Werkzeug und Material zusammen dürfen die Lastklasse nicht überschreiten.",
        "Neben gelagertem Material mindestens 20 cm Durchgang frei halten.",
        "Mängel und Änderungen sofort melden. Bis zur Klärung nicht betreten.",
        "Nach Sturm oder starkem Regen erst prüfen lassen.",
      ],
      never: [
        "Gerüst selbst umbauen: Geländer, Beläge oder Anker ausbauen, Planen oder Aufzüge anbringen. Das macht nur der Gerüstbauer.",
        "Außen am Gerüst klettern oder auf Beläge springen.",
        "Material auf Schutzdächern und Fanglagen lagern.",
      ],
      talk: [
        "Wer prüft das Gerüst vor der ersten Benutzung und nach Änderungen?",
        "Wen rufen Sie an, wenn ein Teil fehlt oder stört?",
        "Welche Lastklasse hat das Gerüst auf der aktuellen Baustelle?",
      ],
    }),
    questions: [
      question(
        "Ein Gerüstanker stört beim Streichen. Was tun Sie?",
        [
          "Anker kurz lösen und danach wieder befestigen.",
          "Nicht anfassen, sondern der Bauleitung melden.",
          "Nur jeden zweiten Anker lösen.",
        ],
        1,
        "Ohne Anker kann das Gerüst umstürzen. Änderungen macht nur der Gerüstbauer.",
      ),
      question(
        "Was gehört zur kurzen Prüfung vor der Benutzung? Mehrere Antworten sind richtig.",
        ["Ist das Geländer vollständig?", "Liegen alle Beläge?", "Welche Farbe hat das Gerüst?"],
        [0, 1],
        "Seitenschutz, Beläge, Aufstieg und Kennzeichnung müssen stimmen.",
      ),
      question(
        "Sie sind durch die Klappe im Belag gestiegen. Und jetzt?",
        ["Offen lassen, andere kommen auch noch.", "Klappe schließen."],
        1,
        "Eine offene Klappe ist ein Loch im Boden. Nach jedem Durchsteigen schließen.",
      ),
      question(
        "Woran erkennen Sie, wie viel Last erlaubt ist?",
        ["An der Lastklasse auf der Kennzeichnung.", "Am Alter des Gerüsts.", "Gerüste tragen alles."],
        0,
        "Die Kennzeichnung nennt die Lastklasse. Personen und Material zählen zusammen.",
      ),
    ],
  },
  {
    id: "rollgeruest",
    title: "Fahrbare Arbeitsbühnen (Rollgerüste)",
    hazardous: false,
    packages: [],
    body: text({
      why: "Rollgerüste sind schnell aufgebaut und kippen schnell um, wenn Ausleger, Ballast oder Bremsen fehlen. Beim Verfahren passieren die meisten Unfälle.",
      rules: [
        "Nur nach der Aufbauanleitung des Herstellers und unter fachkundiger Aufsicht aufbauen. Die Anleitung ist auf der Baustelle.",
        "Alle Teile einbauen: Diagonalen, Ausleger, Ballast, dreiteiliger Seitenschutz, Belag mit Klappe.",
        "Vor der Benutzung prüfen: steht senkrecht, Rollen gebremst, nichts fehlt.",
        "Nur innen aufsteigen und die Klappe schließen.",
        "Langsam und nur längs oder über Eck verfahren, auf ebenem, freiem Boden.",
        "Bei Sturm und nach Feierabend gegen Umkippen sichern.",
        "Höhe nach Anleitung einhalten: üblich sind höchstens 8 m im Freien und 12 m in Räumen.",
      ],
      never: [
        "Verfahren, solange jemand oben ist.",
        "Außen hochklettern.",
        "Leitern oder Kisten auf die Plattform stellen, um höher zu kommen.",
        "Teile verschiedener Hersteller mischen.",
      ],
      talk: [
        "Wer im Betrieb darf Rollgerüste aufbauen und prüfen?",
        "Wo liegt die Aufbauanleitung?",
        "Wie sichern wir das Gerüst über Nacht?",
      ],
    }),
    questions: [
      question(
        "Das Rollgerüst soll 2 m weiter. Oben steht ein Kollege. Was gilt?",
        [
          "Langsam schieben, er hält sich fest.",
          "Er steigt zuerst ab, dann wird verfahren.",
          "Er kniet sich hin, dann geht es.",
        ],
        1,
        "Beim Verfahren darf niemand auf dem Gerüst sein.",
      ),
      question(
        "Wie steigen Sie auf?",
        ["Innen über den vorgesehenen Aufstieg.", "Außen an den Rahmen."],
        0,
        "Außen kann das Gerüst durch Ihr Gewicht kippen.",
      ),
      question(
        "Was muss vor der Benutzung stimmen? Mehrere Antworten sind richtig.",
        [
          "Alle Rollen sind gebremst.",
          "Ballast und Ausleger sind wie in der Anleitung.",
          "Der Ballast ist lose aufgelegt.",
        ],
        [0, 1],
        "Ballast muss fest angebracht sein. Bremsen und Ausleger verhindern Wegrollen und Kippen.",
      ),
      question(
        "Sie kommen nicht hoch genug. Was ist richtig?",
        [
          "Eine kleine Leiter auf die Plattform stellen.",
          "Gerüst nach Anleitung höher bauen oder anderes Gerät nehmen.",
          "Auf das Geländer steigen.",
        ],
        1,
        "Auf Leiter, Kiste oder Geländer schützt der Seitenschutz nicht mehr.",
      ),
    ],
  },
  {
    id: "hubarbeitsbuehne",
    title: "Hubarbeitsbühnen",
    hazardous: false,
    packages: [],
    body: text({
      why: "Hubarbeitsbühnen kippen auf weichem Boden oder bei Überlast. Personen werden herausgeschleudert oder zwischen Geländer und Decke eingeklemmt.",
      rules: [
        "Bedienen darf nur, wer mindestens 18 Jahre alt ist, unterwiesen wurde und schriftlich beauftragt ist.",
        "Jeden Tag vor Beginn Funktion, Notablass und Zustand prüfen. Prüfplakette ansehen.",
        "Standfläche prüfen: tragfähig, eben, keine Schächte. Stützen nach Anleitung ausfahren.",
        "Bereich unter der Bühne absperren.",
        "Zulässige Last beachten: Personen, Werkzeug und Material zusammen.",
        "Auffanggurt mit kurzem Verbindungsmittel am vorgesehenen Punkt einhängen, wenn es Hersteller oder Betriebsanweisung verlangen.",
        "Abstand zu Freileitungen halten. Eine Person am Boden kennt den Notablass.",
      ],
      never: [
        "Im angehobenen Zustand aussteigen oder auf das Geländer steigen.",
        "Die Bühne als Kran benutzen.",
        "Bei zu starkem Wind arbeiten. Der Grenzwert steht in der Anleitung.",
      ],
      talk: [
        "Wer ist schriftlich beauftragt?",
        "Wer kann den Notablass bedienen?",
        "Einweisung am Gerät: Jede gemietete Bühne ist anders.",
      ],
    }),
    questions: [
      question(
        "Wer darf eine Hubarbeitsbühne bedienen?",
        [
          "Jeder mit Führerschein.",
          "Wer mindestens 18 ist, unterwiesen wurde und schriftlich beauftragt ist.",
          "Wer die Bühne gemietet hat.",
        ],
        1,
        "Alter, Unterweisung und schriftlicher Auftrag gehören zusammen.",
      ),
      question(
        "Sie wollen von der angehobenen Bühne auf ein Dach steigen. Ist das erlaubt?",
        ["Ja, mit Helm.", "Ja, wenn es nur kurz ist.", "Nein."],
        2,
        "Die Bühne kann sich beim Aussteigen bewegen. Aussteigen nur unten.",
      ),
      question(
        "Was prüfen Sie vor dem Hochfahren? Mehrere Antworten sind richtig.",
        ["Boden ist eben und tragfähig.", "Bereich darunter ist abgesperrt.", "Notablass funktioniert."],
        [0, 1, 2],
        "Alles drei gehört vor jeden Einsatz.",
      ),
      question(
        "Wo wird der Auffanggurt eingehängt?",
        ["Am Geländer, wo es gerade passt.", "Am vorgesehenen Anschlagpunkt.", "An der Fassade."],
        1,
        "Nur die gekennzeichneten Punkte halten einen Sturz aus.",
      ),
    ],
  },
  {
    id: "absturz",
    title: "Schutz vor Absturz",
    hazardous: false,
    packages: [],
    body: text({
      why: "Abstürze sind die häufigste Ursache für tödliche Unfälle auf dem Bau. Gefährlich sind offene Kanten, Treppen ohne Geländer, Deckenöffnungen und Dächer.",
      rules: [
        "Kanten ab 2 m Absturzhöhe brauchen eine Sicherung. An Treppen und Wandöffnungen gilt das schon ab 1 m.",
        "Reihenfolge: zuerst Geländer oder Gerüst, dann Auffangnetz oder Fanggerüst, erst zuletzt der Auffanggurt.",
        "Öffnungen im Boden tragfähig abdecken und gegen Verschieben sichern.",
        "Dachplatten aus Faserzement, Lichtplatten und Lichtkuppeln gelten als nicht begehbar. Nur mit Laufstegen und Sicherung arbeiten.",
        "Auffanggurt vor der Benutzung prüfen, richtig anlegen und nur an geprüften Punkten einhängen.",
        "Mit Gurt nie allein arbeiten. Die Rettung muss vorher geklärt sein.",
      ],
      never: [
        "Geländer oder Abdeckungen entfernen und den Bereich ungesichert verlassen.",
        "Rückwärts an ungesicherte Kanten herangehen, etwa beim Streichen von Böden.",
        "Einen Gurt nach einem Sturz weiter benutzen.",
      ],
      talk: [
        "Wo gibt es auf der aktuellen Baustelle Kanten und Öffnungen?",
        "Üben: Auffanggurt anlegen und einhängen, wenn wir ihn benutzen.",
        "Wie wird eine Person gerettet, die im Gurt hängt?",
      ],
    }),
    questions: [
      question(
        "Welche Sicherung kommt zuerst infrage?",
        ["Auffanggurt", "Geländer oder Gerüst", "Warnschild"],
        1,
        "Geländer schützen alle, ohne dass jemand etwas tun muss. Der Gurt ist die letzte Wahl.",
      ),
      question(
        "Im Boden ist eine Öffnung. Wie muss sie gesichert sein?",
        [
          "Mit einer Pappe abgedeckt.",
          "Mit einem Eimer davor.",
          "Tragfähig abgedeckt und gegen Verschieben gesichert.",
        ],
        2,
        "Die Abdeckung muss Personen tragen und darf nicht verrutschen.",
      ),
      question(
        "Dürfen Sie eine Lichtplatte auf dem Dach betreten?",
        ["Nein, sie kann brechen.", "Ja, in der Mitte.", "Ja, bei trockenem Wetter."],
        0,
        "Lichtplatten und Faserzement können ohne Vorwarnung brechen.",
      ),
      question(
        "Ein Auffanggurt hat einen Sturz aufgefangen. Und dann?",
        ["Weiter benutzen, er hat ja gehalten.", "Nicht mehr benutzen und abgeben."],
        1,
        "Nach einem Sturz ist der Gurt überlastet und muss aus dem Verkehr.",
      ),
    ],
  },
  {
    id: "farben-lacke",
    title: "Farben, Lacke und Lösemittel",
    hazardous: true,
    packages: ["haut", "psa"],
    body: text({
      why: "Dämpfe von Lösemitteln machen müde, schädigen auf Dauer Nerven und Organe und können explodieren. Viele Produkte reizen die Haut oder lösen Allergien aus. Maßgeblich ist immer die Betriebsanweisung zum Produkt.",
      rules: [
        "Vor der Arbeit Etikett und Betriebsanweisung lesen: Gefahr, Schutz, Erste Hilfe.",
        "Wenn möglich wasserverdünnbare, lösemittelarme Produkte nehmen.",
        "Gut lüften, am besten quer. Pausen an der frischen Luft machen.",
        "Handschuhe, Schutzbrille und Atemschutz benutzen, wie es die Betriebsanweisung vorgibt.",
        "Behälter sofort wieder schließen. Nur die Menge für den Tag mitnehmen.",
        "Zündquellen fernhalten: nicht rauchen, keine Flamme, keine Funken.",
        "Getränkte Lappen in dicht schließende, nicht brennbare Behälter geben. Manche Öle entzünden sich in Lappen von selbst.",
        "Reste und Pinselwasser nach Vorgabe entsorgen, nie in den Abfluss oder ins Erdreich.",
      ],
      never: [
        "Produkte in Getränkeflaschen oder andere Lebensmittelbehälter umfüllen.",
        "Am Arbeitsplatz essen, trinken oder rauchen.",
        "Hände mit Verdünnung reinigen.",
      ],
      talk: [
        "Betriebsanweisungen der Produkte durchgehen, die wir wirklich benutzen.",
        "Welche Handschuhe und welcher Filter gehören zu welchem Produkt?",
        "Welche Arbeiten sind für Jugendliche, Schwangere und Stillende verboten?",
      ],
    }),
    questions: [
      question(
        "Wo steht, welche Handschuhe Sie für einen Lack brauchen?",
        ["In der Betriebsanweisung.", "Es gehen alle Handschuhe.", "Auf der Farbkarte."],
        0,
        "Nicht jeder Handschuh hält jedes Lösemittel ab. Die Betriebsanweisung nennt den richtigen.",
      ),
      question(
        "Sie lackieren in einem kleinen Raum mit Lösemitteln. Was ist wichtig? Mehrere Antworten sind richtig.",
        [
          "Gut lüften.",
          "Fenster schließen, damit kein Staub kommt.",
          "Nicht rauchen und keine offene Flamme.",
        ],
        [0, 2],
        "Dämpfe können sich sammeln und explodieren. Lüften und Zündquellen fernhalten.",
      ),
      question(
        "Ein Rest Verdünnung bleibt übrig. Wohin damit?",
        [
          "In eine leere Wasserflasche.",
          "In den Abfluss.",
          "Im Originalbehälter lassen oder nach Vorgabe entsorgen.",
        ],
        2,
        "Aus Getränkeflaschen trinkt früher oder später jemand. Im Abfluss schadet es der Umwelt.",
      ),
      question(
        "Wie reinigen Sie Ihre Hände von Lack?",
        ["Mit Verdünnung.", "Mit dem Hautreiniger aus dem Hautschutzplan.", "Mit Schleifpapier."],
        1,
        "Verdünnung entfettet die Haut und gelangt durch sie in den Körper.",
      ),
    ],
  },
  {
    id: "diisocyanate",
    title: "2K-Produkte: Polyurethan und Epoxidharz",
    hazardous: true,
    packages: ["haut"],
    body: text({
      why: "Härter von Polyurethan-Produkten enthalten Isocyanate, zum Beispiel in 2K-Lacken, PU-Schaum und Klebern. Sie können Asthma auslösen. Epoxidharze führen oft zu Hautallergien. Eine Allergie bleibt ein Leben lang.",
      rules: [
        "Prüfen, ob ein Ersatzprodukt ohne diese Stoffe geht.",
        "Betriebsanweisung lesen. Für viele Produkte mit Isocyanaten ist vor der ersten Verwendung eine besondere Schulung mit Nachweis Pflicht, sie wird spätestens nach 5 Jahren wiederholt. Hinweis auf dem Etikett beachten.",
        "Passende Chemikalienschutzhandschuhe tragen, meist aus Nitril oder Butyl, und nach Vorgabe wechseln.",
        "Schutzbrille und langärmlige Kleidung tragen. Beim Spritzen Atemschutz nach Betriebsanweisung.",
        "Harz und Härter genau nach Anleitung mischen, bei guter Lüftung.",
        "Spritzer auf der Haut sofort abwaschen. Verschmutzte Kleidung wechseln.",
        "Bei Husten, Atemnot oder Hautausschlag: Arbeit beenden, melden und zum Arzt.",
      ],
      never: [
        "Mit ungeschulten Personen Produkte verarbeiten, die eine Schulung verlangen.",
        "Mit bloßen Händen mischen oder Reste anfassen, die noch nicht ausgehärtet sind.",
        "Lederhandschuhe oder dünne Einmalhandschuhe benutzen, wenn sie nicht ausdrücklich freigegeben sind.",
      ],
      talk: [
        "Welche 2K-Produkte, Schäume und Kleber benutzen wir?",
        "Wer hat die Schulung für Isocyanate und bis wann gilt sie?",
        "Diese Unterweisung ersetzt die Schulung nicht.",
      ],
    }),
    questions: [
      question(
        "Welche Folge können Isocyanate haben?",
        ["Sie sind harmlos.", "Asthma und Allergien.", "Nur schlechten Geruch."],
        1,
        "Wer einmal allergisch ist, reagiert schon auf kleinste Mengen.",
      ),
      question(
        "Auf dem Etikett steht, dass vor der Verwendung eine Schulung nötig ist. Was gilt?",
        [
          "Nur wer die Schulung hat, darf das Produkt verarbeiten.",
          "Erfahrene Personen brauchen sie nicht.",
          "Die Schulung kann später folgen.",
        ],
        0,
        "Die Schulung muss vor der ersten Verwendung liegen und spätestens nach 5 Jahren wiederholt werden.",
      ),
      question(
        "Epoxidharz spritzt auf den Unterarm. Was tun Sie?",
        ["Trocknen lassen und abziehen.", "Mit Verdünnung abreiben.", "Sofort abwaschen, Kleidung wechseln."],
        2,
        "Je länger der Kontakt, desto höher das Risiko. Verdünnung bringt den Stoff tiefer in die Haut.",
      ),
      question(
        "Seit der Arbeit mit 2K-Lack husten Sie. Was ist richtig?",
        ["Abwarten.", "Arbeit damit beenden, melden, zum Arzt gehen."],
        1,
        "Husten kann der Beginn von Asthma sein. Früh reagieren schützt die Lunge.",
      ),
    ],
  },
  {
    id: "asbest",
    title: "Asbest in älteren Gebäuden",
    hazardous: true,
    packages: [],
    body: text({
      why: "In Gebäuden, die vor dem 31. Oktober 1993 begonnen wurden, kann Asbest stecken: in Putz, Spachtelmasse, Fliesenkleber, Fensterkitt, Bodenbelägen und Fassadenplatten. Die Fasern sind unsichtbar und können noch Jahrzehnte später Krebs auslösen.",
      rules: [
        "Vor dem Schleifen, Bohren, Fräsen oder Abschlagen klären: Wie alt ist das Gebäude? Gibt es Angaben oder eine Untersuchung?",
        "Ohne Klärung bei älteren Gebäuden so handeln, als wäre Asbest enthalten.",
        "Arbeiten an Material mit Asbest machen nur Personen mit der vorgeschriebenen Qualifikation, mit festgelegten Verfahren und Schutzmaßnahmen.",
        "Bei Verdacht während der Arbeit: sofort stoppen, nichts aufwirbeln, Raum verlassen und sperren, Bauleitung anrufen.",
        "Staubige Kleidung nicht ausschütteln und nicht mit nach Hause nehmen.",
      ],
      never: [
        "Verdächtiges Material trocken schleifen, abkratzen, brechen oder bohren.",
        "Staub kehren, abblasen oder mit einem normalen Staubsauger aufsaugen.",
        "Faserzement mit dem Hochdruckreiniger reinigen.",
      ],
      talk: [
        "Wer klärt vor dem Auftrag Baujahr und Asbestverdacht?",
        "Wer im Betrieb hat die Qualifikation nach TRGS 519?",
        "Wen rufen Sie bei Verdacht an?",
      ],
    }),
    questions: [
      question(
        "Bei welchen Gebäuden müssen Sie mit Asbest rechnen?",
        [
          "Nur bei Gebäuden mit Wellplatten.",
          "Bei Gebäuden, die vor dem 31. Oktober 1993 begonnen wurden.",
          "Nur bei Gebäuden vor 1950.",
        ],
        1,
        "Asbest wurde in Deutschland Ende Oktober 1993 verboten. Er kann auch in Putz und Spachtelmasse stecken.",
      ),
      question(
        "Kann man Asbestfasern in der Luft sehen oder riechen?",
        ["Ja", "Nein"],
        1,
        "Die Fasern sind zu klein. Nur eine Untersuchung im Labor gibt Klarheit.",
      ),
      question(
        "Beim Schleifen haben Sie plötzlich Asbestverdacht. Was tun Sie?",
        [
          "Weiterarbeiten mit offenem Fenster.",
          "Schnell fertig werden und fegen.",
          "Stoppen, Raum verlassen und sperren, Bauleitung anrufen.",
        ],
        2,
        "Jede weitere Minute setzt Fasern frei. Fegen wirbelt sie wieder auf.",
      ),
      question(
        "Wer darf an Material mit Asbest arbeiten?",
        [
          "Nur Personen mit vorgeschriebener Qualifikation und festgelegten Schutzmaßnahmen.",
          "Jeder mit einer Staubmaske.",
        ],
        0,
        "Eine Maske allein reicht nicht. Verfahren, Qualifikation und Schutz sind vorgeschrieben.",
      ),
    ],
  },
  {
    id: "schimmel",
    title: "Schimmel in Gebäuden",
    hazardous: true,
    packages: ["psa"],
    body: text({
      why: "Schimmelsporen reizen die Atemwege und können Allergien auslösen, auch abgestorbener Schimmel. Nach Wasser- und Abwasserschäden kommen Bakterien dazu.",
      rules: [
        "Umfang und Schutzmaßnahmen vor Beginn festlegen lassen. Dauer und Staubmenge entscheiden über den Schutz.",
        "Befallene Flächen vor dem Entfernen absaugen (Industriestaubsauger Klasse H) oder feucht abwischen.",
        "Beim Abziehen von Tapeten vorher Kleister oder Tiefengrund aufrollen, damit Sporen gebunden sind.",
        "Atemschutz mindestens FFP2, flüssigkeitsdichte Handschuhe, bei Arbeiten über Kopf Schutzbrille, bei viel Staub Einweganzug.",
        "Bereich abtrennen und Türen schließen. Material im Raum in dichte Säcke packen.",
        "Vor der Pause Hände und Gesicht waschen. Mit der Schutzkleidung nicht in den Pausenraum.",
      ],
      never: [
        "Schimmel trocken abbürsten oder abschleifen.",
        "Befall einfach überstreichen. Die Ursache der Feuchtigkeit muss gefunden werden.",
        "Mit einem Haushaltsstaubsauger saugen.",
      ],
      talk: [
        "Ab welcher Größe des Befalls holen wir eine Fachfirma oder Fachkraft?",
        "Wo sind H-Sauger, Masken und Anzüge?",
        "Wer Asthma, eine Allergie oder ein geschwächtes Immunsystem hat, spricht vorher mit dem Betriebsarzt.",
      ],
    }),
    questions: [
      question(
        "Ist abgestorbener Schimmel harmlos?",
        ["Ja", "Nein, er kann weiter Allergien auslösen."],
        1,
        "Auch tote Sporen reizen die Atemwege. Der Befall muss entfernt werden.",
      ),
      question(
        "Wie bereiten Sie eine schimmlige Tapete vor dem Abziehen vor?",
        [
          "Trocken abbürsten.",
          "Kleister oder Tiefengrund aufrollen, damit Sporen gebunden sind.",
          "Mit dem Föhn trocknen.",
        ],
        1,
        "Gebundene Sporen gelangen nicht in die Luft. Rollen wirbelt weniger auf als Sprühen.",
      ),
      question(
        "Welcher Atemschutz ist beim Entfernen mindestens nötig?",
        ["Gar keiner", "Ein Tuch vor dem Mund", "FFP2"],
        2,
        "Tücher halten Sporen nicht zurück. Bei großem Befall ist mehr Schutz nötig.",
      ),
      question(
        "Was gilt in der Pause? Mehrere Antworten sind richtig.",
        [
          "Vorher Hände und Gesicht waschen.",
          "Schutzkleidung vor dem Pausenraum ausziehen.",
          "Im befallenen Raum essen ist erlaubt.",
        ],
        [0, 1],
        "So kommen Sporen nicht in Mund, Pausenraum und Auto.",
      ),
    ],
  },
  {
    id: "staub",
    title: "Staub beim Schleifen und Spachteln",
    hazardous: true,
    packages: ["staub"],
    body: text({
      why: "Feiner Staub gelangt tief in die Lunge. Quarzstaub aus Putz, Beton und Fliesenkleber kann Krebs auslösen, Holzstaub von Eiche und Buche ebenfalls. In alten Anstrichen kann Blei stecken.",
      rules: [
        "Staub vermeiden: staubarme Produkte, feucht arbeiten, wo es geht.",
        "Nur mit Absaugung schleifen: Gerät und Entstauber mindestens Staubklasse M, passend verbunden.",
        "Luftreiniger aufstellen, wenn die Absaugung allein nicht reicht. Türen zu anderen Räumen abkleben.",
        "Atemschutz mindestens FFP2, wenn trotz Absaugung Staub in der Luft ist.",
        "Saugen oder feucht wischen. Staubbeutel vorsichtig wechseln.",
        "Bei alten Anstrichen und Gebäuden von vor November 1993 vorher Blei und Asbest klären.",
      ],
      never: [
        "Trocken kehren oder mit Druckluft abblasen.",
        "Ohne Absaugung maschinell schleifen.",
        "Mit einem Haushaltsstaubsauger absaugen.",
      ],
      talk: [
        "Welche Schleifer und Sauger gehören zusammen?",
        "Wer reinigt Filter und wechselt Beutel?",
        "Welche Masken gibt es und wo liegen sie?",
      ],
    }),
    questions: [
      question(
        "Wie entfernen Sie Schleifstaub vom Boden?",
        ["Kehren", "Mit Druckluft abblasen", "Mit Entstauber saugen oder feucht wischen"],
        2,
        "Kehren und Abblasen bringen den feinen Staub wieder in die Luft.",
      ),
      question(
        "Welche Staubklasse braucht der Entstauber beim Schleifen von Spachtelmasse mindestens?",
        ["Klasse M", "Klasse L", "Egal"],
        0,
        "Mineralischer Staub enthält oft Quarz. Dafür ist mindestens Klasse M nötig.",
      ),
      question(
        "Sie sollen alten Putz in einem Haus von 1975 abschleifen. Was klären Sie zuerst?",
        ["Die Farbe der neuen Wand.", "Ob Asbest enthalten sein kann."],
        1,
        "In Putz und Spachtelmasse aus dieser Zeit kann Asbest stecken.",
      ),
      question(
        "Warum ist feiner Staub gefährlich?",
        [
          "Er gelangt tief in die Lunge und kann dort bleiben.",
          "Er macht nur die Kleidung schmutzig.",
          "Er ist nur für Personen mit Asthma gefährlich.",
        ],
        0,
        "Schäden zeigen sich oft erst nach Jahren.",
      ),
    ],
  },
  {
    id: "airless",
    title: "Spritzarbeiten mit Airless-Geräten",
    hazardous: true,
    packages: ["psa"],
    body: text({
      why: "Airless-Geräte arbeiten mit sehr hohem Druck. Der Strahl kann Farbe durch die Haut tief in den Körper schießen. Die Stelle sieht klein aus, ist aber ein Notfall. Der Farbnebel schädigt die Lunge.",
      rules: [
        "Vor dem Start Schläuche, Anschlüsse und Pistole prüfen. Alle Teile müssen für den Druck zugelassen sein.",
        "In jeder Pause den Abzug sichern.",
        "Vor Düsenwechsel und Reinigung: Abzug sichern, Gerät aus, Stecker ziehen, Druck ablassen.",
        "Zum Druckablassen in einen Metallbehälter spritzen, Pistole mit Kontakt zum Metall halten.",
        "Atemschutz nach Betriebsanweisung: bei Wasserlacken Partikelfilter P2, bei lösemittelhaltigen Lacken Kombifilter A2-P2.",
        "Schutzbrille, Handschuhe und Schutzanzug tragen. Gut lüften, Bereich absperren.",
        "Bei einem Treffer unter die Haut: sofort in die Klinik, auch ohne Schmerzen. Datenblatt der Farbe mitnehmen.",
      ],
      never: [
        "Pistole auf Personen richten oder Finger vor die Düse halten.",
        "Schläuche selbst flicken.",
        "Leicht entzündbare Produkte ohne Prüfung von Gerät, Erdung und Lüftung spritzen.",
      ],
      talk: [
        "Am Gerät zeigen: Druck ablassen und Abzug sichern.",
        "Welcher Filter gehört zu unseren Produkten?",
        "Welche Klinik ist für Hochdruck-Verletzungen erreichbar?",
      ],
    }),
    questions: [
      question(
        "Ein Kollege trifft sich mit dem Strahl am Finger. Man sieht nur einen kleinen Punkt. Was tun?",
        ["Pflaster drauf und beobachten.", "Sofort in die Klinik.", "Nach Feierabend zum Hausarzt."],
        1,
        "Farbe unter der Haut zerstört Gewebe. Ohne schnelle Operation droht der Verlust des Fingers.",
      ),
      question(
        "Was machen Sie vor dem Düsenwechsel? Mehrere Antworten sind richtig.",
        ["Abzug sichern und Gerät ausschalten.", "Druck ablassen.", "Finger vor die Düse halten."],
        [0, 1],
        "Auch ein ausgeschaltetes Gerät steht noch unter Druck, bis er abgelassen ist.",
      ),
      question(
        "Welcher Filter passt zu lösemittelhaltigen Lacken beim Spritzen?",
        ["P2 allein", "Eine einfache Staubmaske", "Kombifilter A2-P2"],
        2,
        "P2 hält nur Partikel auf. Gegen Dämpfe braucht es zusätzlich einen Gasfilter der Klasse A2.",
      ),
      question(
        "Sie machen 5 Minuten Pause. Was gilt für die Pistole?",
        ["Abzug sichern.", "Einfach hinlegen."],
        0,
        "Ein versehentlicher Druck auf den Abzug genügt für eine schwere Verletzung.",
      ),
    ],
  },
  {
    id: "psa",
    title: "Schutzausrüstung und Atemschutz",
    hazardous: false,
    packages: ["psa"],
    body: text({
      why: "Schutzausrüstung wirkt nur, wenn sie passt und benutzt wird. Der Betrieb stellt sie kostenlos. Sie müssen sie tragen und pfleglich behandeln.",
      rules: [
        "Vor jeder Benutzung ansehen. Beschädigtes sofort tauschen.",
        "Sicherheitsschuhe auf jeder Baustelle, Helm bei Gefahr von oben und wo es angeordnet ist.",
        "Schutzbrille bei Spritzern, Staub, Schleifen und Arbeiten über Kopf.",
        "Handschuhe nach Aufgabe wählen: Montage, Chemikalien und Schnittschutz sind verschiedene Handschuhe.",
        "Halbmaske: Bügel anpassen, Dichtsitz prüfen. Bei Bart im Dichtbereich schließt sie nicht. Dann hilft eine Haube mit Gebläse.",
        "Masken mit „NR“ höchstens eine Schicht benutzen. Filter nach Vorgabe wechseln.",
        "Erholungspausen beim Tragen von Atemschutz einhalten.",
      ],
      never: [
        "An drehenden Maschinen wie Bohrmaschine oder Rührwerk Handschuhe tragen, die erfasst werden können.",
        "Partikelmasken gegen Dämpfe von Lösemitteln benutzen.",
        "Helm oder Gurt bemalen, bekleben oder verändern, wenn der Hersteller es nicht erlaubt.",
      ],
      talk: [
        "Wer bekommt welche Ausrüstung und wo gibt es Ersatz?",
        "Üben: Maske aufsetzen und Dichtsitz prüfen.",
        "Was drückt oder passt nicht? Dann wird anderes Material beschafft.",
      ],
    }),
    questions: [
      question(
        "Wer bezahlt die vorgeschriebene Schutzausrüstung?",
        ["Der Betrieb", "Sie selbst", "Der Kunde"],
        0,
        "Der Arbeitgeber stellt sie kostenlos. Sie sind verpflichtet, sie zu benutzen.",
      ),
      question(
        "Sie tragen Vollbart. Schützt eine FFP2-Maske?",
        ["Ja, ganz normal.", "Nein, sie dichtet nicht ab.", "Ja, wenn man sie fester zieht."],
        1,
        "Barthaare im Dichtbereich lassen Staub durch. Alternative ist eine Haube mit Gebläse.",
      ),
      question(
        "Hilft eine FFP2-Maske gegen Dämpfe von Lösemitteln?",
        ["Ja", "Nein, dafür ist ein Gasfilter nötig."],
        1,
        "Partikelfilter halten nur Staub und Tröpfchen auf, keine Dämpfe.",
      ),
      question(
        "Welche Handschuhe nehmen Sie zum Anmischen von 2K-Harz?",
        [
          "Montagehandschuhe aus Stoff",
          "Lederhandschuhe",
          "Chemikalienschutzhandschuhe laut Betriebsanweisung",
        ],
        2,
        "Stoff und Leder saugen sich voll. Der Stoff bleibt dann lange auf der Haut.",
      ),
    ],
  },
  {
    id: "hautschutz",
    title: "Haut schützen",
    hazardous: false,
    packages: ["haut"],
    body: text({
      why: "Hauterkrankungen gehören zu den häufigsten Berufskrankheiten. Nässe, Reinigungsmittel, Kleister, Kalk und Lösemittel greifen die Haut an. Rissige Haut lässt Schadstoffe leichter durch.",
      rules: [
        "Hautkontakt vermeiden: Werkzeug statt Finger, passende Handschuhe.",
        "Hautschutzplan beachten. Er nennt Schutz, Reinigung und Pflege.",
        "Schutzcreme vor der Arbeit auf saubere, trockene Haut auftragen. Sie ersetzt keine Handschuhe.",
        "Hände schonend reinigen und gut abtrocknen.",
        "Nach der Arbeit pflegen, auch zwischen den Fingern.",
        "Unter flüssigkeitsdichten Handschuhen Baumwollhandschuhe tragen und regelmäßig wechseln.",
        "Rötung, Jucken oder Risse früh melden.",
      ],
      never: [
        "Hände mit Verdünnung oder Benzin reinigen.",
        "Mit Ringen, Uhr oder feuchten Händen in Handschuhe schlüpfen.",
        "Frischen Kalk- oder Zementmörtel mit bloßen Händen anfassen.",
      ],
      talk: [
        "Hautschutzplan ansehen: Welche Mittel gibt es bei uns?",
        "Wer hat empfindliche Haut oder Allergien und braucht andere Handschuhe?",
        "Beratung beim Betriebsarzt anbieten.",
      ],
    }),
    questions: [
      question(
        "Ersetzt Schutzcreme die Handschuhe?",
        ["Ja", "Nein"],
        1,
        "Creme schützt nur begrenzt. Zuerst kommen Handschuhe.",
      ),
      question(
        "Wann tragen Sie Schutzcreme auf?",
        ["Vor der Arbeit auf saubere, trockene Haut.", "Erst wenn die Haut brennt.", "Auf schmutzige Hände."],
        0,
        "Auf schmutziger Haut reibt die Creme den Schmutz ein.",
      ),
      question(
        "Ihre Hände jucken seit einer Woche und haben Risse. Was tun Sie?",
        ["Abwarten, das ist normal.", "Mit Verdünnung reinigen.", "Melden und zum Arzt gehen."],
        2,
        "Früh behandelt heilt es meist. Später droht eine dauerhafte Allergie.",
      ),
    ],
  },
  {
    id: "laerm",
    title: "Lärm",
    hazardous: false,
    packages: ["laerm"],
    body: text({
      why: "Lärm zerstört das Gehör langsam und ohne Schmerzen. Der Schaden heilt nicht. Schleifer, Stemmgeräte und Kompressoren sind schnell zu laut, auch die der Kollegen nebenan.",
      rules: [
        "Ab 80 dB(A) stellt der Betrieb Gehörschutz bereit. Ab 85 dB(A) müssen Sie ihn tragen.",
        "Faustregel: Müssen Sie auf 1 m Abstand laut rufen, ist Gehörschutz nötig.",
        "Leisere Geräte und Verfahren wählen, laute Arbeiten zeitlich legen und Abstand halten.",
        "Gehörschutz die ganze Zeit tragen. Schon kurze Pausen ohne Schutz verschlechtern die Wirkung stark.",
        "Stöpsel mit sauberen Händen rollen, Ohr nach oben ziehen, einsetzen und kurz festhalten.",
        "Warnsignale müssen hörbar bleiben. Im Zweifel anderen Gehörschutz wählen.",
      ],
      never: [
        "Musikkopfhörer als Gehörschutz benutzen, wenn sie nicht dafür zugelassen sind.",
        "Schmutzige Stöpsel benutzen.",
        "Pfeifen im Ohr nach der Arbeit ignorieren.",
      ],
      talk: [
        "Welche unserer Geräte sind lauter als 85 dB(A)?",
        "Üben: Stöpsel richtig einsetzen.",
        "Vorsorge beim Betriebsarzt: Wann ist sie Pflicht?",
      ],
    }),
    questions: [
      question(
        "Ab welchem Lärm müssen Sie Gehörschutz tragen?",
        ["Ab 85 dB(A)", "Ab 100 dB(A)", "Nur wenn es weh tut"],
        0,
        "Ab 85 dB(A) ist das Tragen Pflicht. Schmerzen kommen erst viel später.",
      ),
      question(
        "Heilt ein Gehör, das durch Lärm geschädigt ist?",
        ["Ja, nach einigen Wochen.", "Nein, der Schaden bleibt."],
        1,
        "Zerstörte Hörzellen wachsen nicht nach.",
      ),
      question(
        "Neben Ihnen stemmt eine andere Firma. Sie selbst arbeiten leise. Was gilt?",
        ["Auch Sie brauchen Gehörschutz.", "Nur wer das Gerät bedient, braucht Schutz."],
        0,
        "Entscheidend ist, was an Ihrem Ohr ankommt.",
      ),
    ],
  },
  {
    id: "elektro",
    title: "Strom, elektrische Geräte und Handmaschinen",
    hazardous: false,
    packages: ["handmaschinen", "instandhaltung", "schutzeinrichtung"],
    body: text({
      why: "Ein Stromschlag kann tödlich sein, besonders bei Nässe und auf der Leiter. Handmaschinen schneiden, erfassen Kleidung und schleudern Teile.",
      rules: [
        "Vor jeder Benutzung ansehen: Kabel, Stecker, Gehäuse, Schutzhaube, Prüfplakette.",
        "Strom auf der Baustelle nur aus dem Baustromverteiler oder über einen tragbaren Personenschutzschalter (30 mA).",
        "Kabel ganz abwickeln und vor Scherkanten, Nässe und Fahrzeugen schützen.",
        "Vor dem Streichen, Bohren und Ablösen nach Leitungen suchen. Schalter und Dosen nur von einer Elektrofachkraft lösen und freischalten lassen.",
        "Vor Werkzeugwechsel und Reinigung: Stecker ziehen oder Akku entnehmen.",
        "Maschine mit beiden Händen führen, Werkstück sichern, enge Kleidung tragen, lange Haare schützen.",
        "Bei einem Stromunfall: zuerst Strom abschalten, dann helfen und 112 rufen. Auch ohne Beschwerden zum Arzt.",
      ],
      never: [
        "Beschädigte Geräte oder Kabel benutzen oder mit Klebeband flicken.",
        "Schutzhauben abbauen oder Schalter feststellen.",
        "Eine Person berühren, die noch unter Strom steht.",
      ],
      talk: [
        "Wer prüft unsere Geräte und wie oft?",
        "Wohin mit defekten Geräten?",
        "Wo ist auf der aktuellen Baustelle der Verteiler?",
      ],
    }),
    questions: [
      question(
        "Am Kabel des Schleifers sieht man eine blanke Stelle. Was tun Sie?",
        [
          "Isolierband drum.",
          "Nur mit trockenen Händen benutzen.",
          "Nicht benutzen, kennzeichnen und melden.",
        ],
        2,
        "Reparieren darf nur eine Fachkraft. Blanke Stellen können tödlich sein.",
      ),
      question(
        "Ein Kollege hängt am Strom. Was machen Sie zuerst?",
        ["Ihn wegziehen.", "Strom abschalten."],
        1,
        "Wer ihn berührt, bekommt selbst einen Schlag. Erst Strom aus, dann helfen und 112 rufen.",
      ),
      question(
        "Sie wechseln das Schleifpapier. Was machen Sie vorher?",
        ["Stecker ziehen oder Akku entnehmen.", "Gerät nur ausschalten.", "Nichts Besonderes."],
        0,
        "So kann das Gerät nicht versehentlich anlaufen.",
      ),
      question(
        "Woher kommt der Strom auf der Baustelle? Mehrere Antworten sind richtig.",
        [
          "Aus dem Baustromverteiler.",
          "Aus jeder Steckdose ohne weiteren Schutz.",
          "Über einen tragbaren Personenschutzschalter.",
        ],
        [0, 2],
        "Ob eine Steckdose im Gebäude richtig abgesichert ist, wissen Sie nicht. Der Schutzschalter schaltet bei Fehlern sofort ab.",
      ),
    ],
  },
  {
    id: "heben-tragen",
    title: "Heben, Tragen und Knien",
    hazardous: false,
    packages: ["ruecken"],
    body: text({
      why: "Eimer, Säcke und Gerüstteile belasten Rücken und Gelenke. Lange Arbeit über Kopf oder auf Knien schadet auf Dauer genauso.",
      rules: [
        "Zuerst Hilfsmittel nutzen: Sackkarre, Rollwagen, Treppenkarre, Aufzug.",
        "Last aufteilen, kleinere Gebinde nehmen oder zu zweit tragen.",
        "Nah an die Last gehen, Rücken gerade, aus den Beinen heben, Last dicht am Körper halten.",
        "Mit den Füßen drehen, nicht mit dem Oberkörper.",
        "Weg vorher frei räumen, freie Sicht behalten.",
        "Material auf Arbeitshöhe abstellen, etwa auf einem Eimerträger.",
        "Haltung wechseln, kurze Pausen machen. Beim Knien Knieschoner tragen, Teleskopstiele statt Arbeit über Kopf.",
      ],
      never: [
        "Lasten ruckartig oder mit verdrehtem Rücken heben.",
        "Schwere Lasten allein tragen, wenn Hilfe da ist.",
        "Mit verdeckter Sicht Treppen steigen.",
      ],
      talk: [
        "Welche Hilfsmittel haben wir und was fehlt?",
        "Heben mit einem vollen Eimer üben.",
        "Wer hat schon Beschwerden? Beratung beim Betriebsarzt anbieten.",
      ],
    }),
    questions: [
      question(
        "Wie heben Sie einen vollen Farbeimer?",
        [
          "Mit rundem Rücken und gestreckten Beinen.",
          "Nah am Körper, Rücken gerade, aus den Beinen.",
          "Mit Schwung zur Seite.",
        ],
        1,
        "Je weiter die Last vom Körper weg ist, desto stärker drückt sie auf die Bandscheiben.",
      ),
      question(
        "Zehn Säcke sollen in den dritten Stock. Was ist die beste Lösung?",
        [
          "Alle allein tragen, das geht schneller.",
          "Aufzug, Treppenkarre oder zu zweit.",
          "Zwei Säcke auf einmal.",
        ],
        1,
        "Erst Hilfsmittel, dann aufteilen. Tragen ist die letzte Wahl.",
      ),
      question(
        "Sie müssen sich mit der Last umdrehen. Wie?",
        ["Mit kleinen Schritten der Füße.", "Nur den Oberkörper drehen."],
        0,
        "Drehen unter Last schadet den Bandscheiben besonders.",
      ),
    ],
  },
  {
    id: "erste-hilfe",
    title: "Erste Hilfe und Notfall",
    hazardous: false,
    packages: ["erste-hilfe"],
    body: text({
      why: "Bei einem Unfall zählen die ersten Minuten. Jeder muss helfen, so gut er kann. Falsch ist nur, nichts zu tun.",
      rules: [
        "Zuerst Unfallstelle sichern und an die eigene Sicherheit denken.",
        "Notruf 112: Wo ist es? Was ist passiert? Wie viele Verletzte? Welche Verletzungen? Auf Rückfragen warten, nicht auflegen.",
        "Ersthelfer rufen. Verletzte nicht allein lassen, jemanden zum Einweisen an die Straße schicken.",
        "Starke Blutung: fest auf die Wunde drücken, Druckverband.",
        "Bewusstlos, atmet normal: stabile Seitenlage. Atmet nicht normal: Herzdruckmassage, bis Hilfe kommt.",
        "Farbe oder Chemikalie im Auge: sofort mindestens 10 Minuten mit Wasser spülen, dann zum Arzt.",
        "Jede Verletzung melden und eintragen lassen, auch kleine.",
      ],
      never: [
        "Bei Gefahr durch Strom, Gas oder Absturz ungesichert zu Verletzten gehen.",
        "Jemanden mit schweren Verletzungen im Privatauto ins Krankenhaus fahren.",
        "Nach dem Verschlucken von Chemikalien Erbrechen auslösen.",
      ],
      talk: [
        "Wer sind unsere Ersthelfer?",
        "Wo ist der Verbandkasten im Auto und auf der Baustelle?",
        "Wie lautet die genaue Adresse der aktuellen Baustelle?",
      ],
    }),
    questions: [
      question(
        "Welche Nummer rufen Sie bei einem schweren Unfall?",
        ["110", "112", "115"],
        1,
        "112 gilt für Rettungsdienst und Feuerwehr, in ganz Europa und kostenlos.",
      ),
      question(
        "Welche Angabe ist beim Notruf am wichtigsten?",
        ["Der genaue Ort", "Der Name der Firma", "Wer schuld ist"],
        0,
        "Ohne Ort findet niemand hin. Deshalb zuerst die Adresse nennen.",
      ),
      question(
        "Lack ist ins Auge gespritzt. Was tun Sie?",
        ["Reiben, bis es weg ist.", "Abwarten.", "Mindestens 10 Minuten mit Wasser spülen, dann zum Arzt."],
        2,
        "Sofort spülen ist entscheidend. Reiben verletzt das Auge zusätzlich.",
      ),
      question(
        "Sie haben sich leicht geschnitten. Muss das eingetragen werden?",
        ["Ja, auch kleine Verletzungen.", "Nein, nur bei Krankschreibung."],
        0,
        "Wenn sich die Wunde später entzündet, ist der Eintrag Ihr Nachweis für die Versicherung.",
      ),
    ],
  },
  {
    id: "brandschutz",
    title: "Brandschutz",
    hazardous: false,
    packages: [],
    body: text({
      why: "Lösemittel, Lappen, Folien und Dämmstoffe brennen schnell. Im Gebäude ist der Rauch gefährlicher als die Flamme.",
      rules: [
        "Fluchtwege und Feuerlöscher kennen, bevor Sie anfangen. Beides frei halten.",
        "Heißluftgerät, Brenner und Schleiffunken nur mit Abstand zu Brennbarem. Löschmittel bereitstellen.",
        "Für Arbeiten mit offener Flamme oder Funken in brandgefährdeten Bereichen vorher schriftliche Erlaubnis holen und danach kontrollieren.",
        "Leicht entzündbare Produkte kühl, belüftet und in kleinen Mengen lagern.",
        "Getränkte Lappen in dicht schließende, nicht brennbare Behälter geben.",
        "Im Brandfall: Ruhe bewahren, 112 rufen, andere warnen, Türen schließen, über die Treppe nach draußen zum Sammelplatz.",
        "Nur kleine Brände selbst löschen und nur, wenn der Fluchtweg hinter Ihnen frei ist.",
      ],
      never: [
        "Rauchen oder offene Flammen in der Nähe von Lösemitteln.",
        "Im Brandfall den Aufzug benutzen.",
        "Brennende Flüssigkeiten oder Fett mit Wasser löschen.",
      ],
      talk: [
        "Wo sind auf der aktuellen Baustelle Löscher, Fluchtweg und Sammelplatz?",
        "Wer ist Brandschutzhelfer?",
        "Für welche Arbeiten brauchen wir einen Erlaubnisschein?",
      ],
    }),
    questions: [
      question(
        "Es brennt im Treppenhaus und Sie sind draußen in Sicherheit. Was machen Sie zuerst?",
        ["Zurücklaufen und Werkzeug holen.", "112 rufen.", "Ein Foto machen."],
        1,
        "Schon wenige Atemzüge Rauch können tödlich sein. Nie zurückgehen.",
      ),
      question(
        "Wohin mit Lappen, die mit Öl oder Lösemittel getränkt sind?",
        [
          "In einen dicht schließenden, nicht brennbaren Behälter.",
          "Offen in den Eimer.",
          "In die Hosentasche.",
        ],
        0,
        "Lappen mit trocknenden Ölen können sich von selbst entzünden.",
      ),
      question(
        "Wann dürfen Sie selbst löschen?",
        [
          "Immer.",
          "Nur bei kleinen Bränden und freiem Fluchtweg.",
          "Nie, auch nicht mit einem Feuerlöscher.",
        ],
        1,
        "Ihre Sicherheit geht vor. Wird es größer oder rauchig: raus.",
      ),
      question(
        "Verdünnung brennt. Womit löschen Sie nicht?",
        ["Mit Wasser", "Mit einem passenden Feuerlöscher", "Mit einer Löschdecke"],
        0,
        "Wasser verteilt die brennende Flüssigkeit.",
      ),
    ],
  },
  {
    id: "fahrzeug-ladung",
    title: "Fahrzeug und Ladung sichern",
    hazardous: false,
    packages: [],
    body: text({
      why: "Schon bei einer Vollbremsung fliegt ungesicherte Ladung nach vorn. Ein Farbeimer wird zum Geschoss. Wer fährt, ist für das Fahrzeug und die Ladung verantwortlich.",
      rules: [
        "Vor der Fahrt kurz prüfen: Reifen, Licht, Sicht, Ladung, Warnweste, Warndreieck, Verbandkasten.",
        "Schweres nach unten und an die Trennwand. Lücken füllen, Antirutschmatten nutzen.",
        "Mit Zurrgurten oder Netzen an den Zurrpunkten sichern. Beschädigte Gurte aussondern.",
        "Leitern auf dem Dach fest verzurren und nach kurzer Strecke nachspannen.",
        "Zulässiges Gesamtgewicht nicht überschreiten.",
        "Farben und Lösemittel dicht verschlossen und aufrecht transportieren, Laderaum lüften.",
        "Beim Rückwärtsfahren einweisen lassen, wenn die Sicht fehlt.",
        "Immer anschnallen. Fahrzeug beim Verlassen gegen Wegrollen sichern.",
      ],
      never: [
        "Handy während der Fahrt in die Hand nehmen.",
        "Unter Alkohol, Drogen oder übermüdet fahren.",
        "Personen im Laderaum mitnehmen.",
        "Gasflaschen und Lösemittel über Nacht im geschlossenen Fahrzeug lassen.",
      ],
      talk: [
        "Welche Zurrpunkte, Netze und Gurte hat unser Fahrzeug?",
        "Welche Mengen Lacke und Verdünnung dürfen wir mitnehmen?",
        "Was tun bei Panne oder Unfall?",
      ],
    }),
    questions: [
      question(
        "Wer ist für die gesicherte Ladung verantwortlich, bevor es losgeht?",
        ["Nur wer beladen hat.", "Auch wer fährt.", "Niemand auf kurzen Strecken."],
        1,
        "Wer fährt, muss die Ladung prüfen. Das gilt auch für kurze Wege.",
      ),
      question(
        "Wohin kommt der schwere Farbeimer?",
        ["Oben auf die Leitern.", "Nach unten an die Trennwand, gesichert.", "Lose hinter die Hecktür."],
        1,
        "Unten an der Trennwand kann er bei einer Bremsung nicht nach vorn fliegen.",
      ),
      question(
        "Ihr Handy klingelt während der Fahrt. Was ist erlaubt?",
        [
          "Kurz in die Hand nehmen.",
          "An der Ampel bei laufendem Motor tippen.",
          "Klingeln lassen oder Freisprechanlage nutzen.",
        ],
        2,
        "In die Hand nehmen ist verboten, auch an der roten Ampel mit laufendem Motor.",
      ),
    ],
  },
  {
    id: "sonne-hitze",
    title: "Sonne, Hitze und Kälte",
    hazardous: false,
    packages: [],
    body: text({
      why: "UV-Strahlung verursacht Hautkrebs, eine anerkannte Berufskrankheit bei Arbeiten im Freien. Hitze führt zu Erschöpfung und im schlimmsten Fall zum Hitzschlag. Kälte macht unbeweglich und erhöht die Unfallgefahr.",
      rules: [
        "Arbeiten im Freien im Sommer möglichst aus der Zeit von 11 bis 16 Uhr heraus legen, mit dem Schatten um das Haus arbeiten.",
        "Lange, luftige Kleidung, Kopfschutz mit Nackenschutz und Sonnenbrille mit UV-Schutz tragen.",
        "Freie Haut mit Lichtschutzfaktor 50, mindestens 30, eincremen und alle 2 Stunden nachcremen.",
        "Viel trinken, am besten Wasser. Mehr Pausen im Schatten.",
        "Aufeinander achten: Kopfschmerz, Schwindel und Übelkeit sind Warnzeichen.",
        "Hitzschlag (heiß, verwirrt, benommen): 112 rufen, in den Schatten bringen, mit Wasser kühlen.",
        "Bei Kälte: mehrere Schichten, trockene Handschuhe, Pausen im Warmen, Eis auf Gerüst und Wegen entfernen.",
      ],
      never: [
        "Mit freiem Oberkörper in der Sonne arbeiten.",
        "Bei Schwindel auf Leiter oder Gerüst weiterarbeiten.",
        "Vereiste Gerüste und Leitern betreten.",
      ],
      talk: [
        "Wie verschieben wir bei Hitze Arbeitszeit und Pausen?",
        "Wo gibt es Schatten, Wasser und Sonnencreme?",
        "Vorsorge beim Betriebsarzt für Arbeiten im Freien anbieten.",
      ],
    }),
    questions: [
      question(
        "Wann ist die Sonne im Hochsommer am stärksten?",
        ["Von 7 bis 9 Uhr", "Von 11 bis 16 Uhr", "Von 18 bis 20 Uhr"],
        1,
        "In dieser Zeit möglichst im Schatten oder in Räumen arbeiten.",
      ),
      question(
        "Was schützt am besten vor UV-Strahlung?",
        ["Nur Sonnencreme", "Schatten und Kleidung, dazu Creme auf freie Haut", "Gebräunte Haut"],
        1,
        "Erst Schatten, dann Kleidung, dann Creme. Bräune schützt kaum.",
      ),
      question(
        "Ein Kollege ist heiß, verwirrt und redet wirr. Was tun Sie?",
        [
          "112 rufen, in den Schatten bringen, mit Wasser kühlen.",
          "Eine Zigarettenpause machen.",
          "Allein nach Hause schicken.",
        ],
        0,
        "Das können Zeichen eines Hitzschlags sein. Er ist lebensgefährlich.",
      ),
    ],
  },
  {
    id: "bildschirm",
    title: "Büro und Bildschirmarbeit",
    hazardous: false,
    packages: ["ruecken"],
    body: text({
      why: "Langes Sitzen und ein falsch eingestellter Arbeitsplatz führen zu Schmerzen in Rücken, Nacken und Augen. Auch im Büro stolpern Menschen über Kabel und offene Schubladen.",
      rules: [
        "Stuhl einstellen: Füße ganz auf dem Boden, Ober- und Unterschenkel etwa im rechten Winkel.",
        "Tischhöhe so wählen, dass die Unterarme locker aufliegen.",
        "Bildschirm 50 bis 80 cm entfernt, oberste Zeile etwas unter Augenhöhe, Fenster seitlich.",
        "Regelmäßig aufstehen, Haltung wechseln und in die Ferne schauen.",
        "Kabel bündeln, Schubladen schließen, Wege frei halten.",
        "Schweres in Regalen nach unten. Für oben einen Tritt nehmen.",
      ],
      never: [
        "Auf Drehstühle oder Kisten steigen.",
        "Mehrfachsteckdosen hintereinander stecken.",
        "Fluchtwege mit Akten oder Kartons zustellen.",
      ],
      talk: [
        "Arbeitsplatz gemeinsam einstellen.",
        "Untersuchung der Augen beim Betriebsarzt anbieten.",
        "Wo sind Feuerlöscher, Fluchtweg und Verbandkasten im Büro?",
      ],
    }),
    questions: [
      question(
        "Wie steht der Bildschirm richtig?",
        ["Mit dem Fenster im Rücken.", "So, dass das Fenster seitlich ist.", "Direkt vor dem Fenster."],
        1,
        "So spiegelt nichts und das Licht blendet nicht.",
      ),
      question(
        "Sie brauchen einen Ordner von ganz oben. Worauf steigen Sie?",
        ["Auf einen Tritt.", "Auf den Drehstuhl.", "Auf einen Karton."],
        0,
        "Der Drehstuhl rollt weg oder dreht sich. Das ist ein häufiger Unfall im Büro.",
      ),
      question(
        "Was hilft bei langem Sitzen?",
        ["Möglichst still sitzen.", "Regelmäßig aufstehen und die Haltung wechseln."],
        1,
        "Bewegung entlastet Rücken und Nacken, schon eine Minute hilft.",
      ),
    ],
  },
];

/** Gleiches Thema trotz anderer Groß- und Kleinschreibung oder Leerzeichen. */
const sameTitle = (title: string) => title.trim().replace(/\s+/g, " ").toLocaleLowerCase("de");

/** Vorlage zum Namen eines Themas; umbenannte Themen gelten als eigene. */
export const templateForTitle = (title: string): TopicTemplate | undefined =>
  TOPIC_TEMPLATES.find((t) => sameTitle(t.title) === sameTitle(title));
