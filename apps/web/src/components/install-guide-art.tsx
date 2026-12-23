/**
 * Bilder für die Installationsanleitung: einfache Handy-Ausschnitte als Inline-SVG.
 * Animationen sind reines CSS (globals.css, `guide-*`), damit sie ohne Skript, ohne Zusatzpaket und
 * mit der nonce-basierten CSP laufen. Bei „weniger Bewegung“ stehen sie still.
 */

const BRAND = "#075985";
const HIGHLIGHT = "#f59e0b";

/** Rahmen: Handy-Ausschnitt mit Inhalt, `label` ist die Bildbeschreibung für Screenreader. */
function Scene({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 240 150"
      role="img"
      aria-label={label}
      className="h-auto w-full max-w-xs rounded-xl border-2 border-line bg-surface-2"
    >
      <title>{label}</title>
      {children}
    </svg>
  );
}

/** Pulsierender Ring um die Stelle, auf die getippt werden soll. */
function Target({ cx, cy, r, rx = r }: { cx: number; cy: number; r: number; rx?: number }) {
  return (
    <g>
      <ellipse
        cx={cx}
        cy={cy}
        rx={rx}
        ry={r}
        fill="none"
        stroke={HIGHLIGHT}
        strokeWidth="3"
        className="guide-pulse"
      />
      <ellipse cx={cx} cy={cy} rx={rx} ry={r} fill="none" stroke={HIGHLIGHT} strokeWidth="3" />
    </g>
  );
}

function Lines({ y }: { y: number }) {
  return (
    <g fill="#d4d4d4">
      <rect x="20" y={y} width="150" height="8" rx="4" />
      <rect x="20" y={y + 16} width="200" height="8" rx="4" />
      <rect x="20" y={y + 32} width="120" height="8" rx="4" />
    </g>
  );
}

function ShareIcon({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} fill="none" stroke={BRAND} strokeWidth="2" strokeLinecap="round">
      <path d="M-6 -1v9h12v-9M0 5v-13M-4 -5l4 -4l4 4" />
    </g>
  );
}

export function IosShare() {
  return (
    <Scene label="Safari auf dem iPhone. Unten in der Leiste ist das Teilen-Symbol, ein Quadrat mit Pfeil nach oben.">
      <Lines y={20} />
      <rect x="0" y="104" width="240" height="46" fill="#fafafa" />
      <rect x="0" y="104" width="240" height="1" fill="#d4d4d4" />
      <g fill="none" stroke="#737373" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M32 120l-6 6l6 6" />
        <path d="M68 120l6 6l-6 6" />
        <path d="M150 122h14v10h-14zM156 122v-3h14v10h-3" />
        <rect x="198" y="120" width="14" height="12" rx="2" />
      </g>
      <ShareIcon x={120} y={126} />
      <Target cx={120} cy={126} r={17} />
    </Scene>
  );
}

/** iOS 26 (Kompakt): unten Zurück, Adressfeld und „•••“, kein Teilen-Symbol in der Leiste. */
export function IosMoreButton() {
  return (
    <Scene label="Safari ab iOS 26. Unten ist die Adressleiste, rechts daneben ein runder Knopf mit drei Punkten.">
      <Lines y={20} />
      <rect x="0" y="104" width="240" height="46" fill="#fafafa" />
      <rect x="0" y="104" width="240" height="1" fill="#d4d4d4" />
      <circle cx="24" cy="127" r="14" fill="#ffffff" stroke="#d4d4d4" />
      <path
        d="M27 121l-6 6l6 6"
        fill="none"
        stroke="#737373"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="44" y="113" width="146" height="28" rx="14" fill="#ffffff" stroke="#d4d4d4" />
      <rect x="84" y="123" width="66" height="8" rx="4" fill="#a3a3a3" />
      <circle cx="214" cy="127" r="14" fill="#ffffff" stroke="#d4d4d4" />
      <g fill={BRAND}>
        <circle cx="207" cy="127" r="2.2" />
        <circle cx="214" cy="127" r="2.2" />
        <circle cx="221" cy="127" r="2.2" />
      </g>
      <Target cx={214} cy={127} r={18} />
    </Scene>
  );
}

/** Ab iOS 27: unten die Adressleiste, links darin das Symbol „Seitenmenü“ (drei Striche). */
export function IosPageMenuButton() {
  return (
    <Scene label="Safari ab iOS 27. Unten ist die Adressleiste, links darin das Symbol mit drei Strichen.">
      <Lines y={20} />
      <rect x="0" y="104" width="240" height="46" fill="#fafafa" />
      <rect x="0" y="104" width="240" height="1" fill="#d4d4d4" />
      <rect x="14" y="113" width="212" height="28" rx="14" fill="#ffffff" stroke="#d4d4d4" />
      <g stroke={BRAND} strokeWidth="2.2" strokeLinecap="round">
        <path d="M28 121h15M28 127h15M28 133h9" />
      </g>
      <rect x="84" y="123" width="80" height="8" rx="4" fill="#a3a3a3" />
      <Target cx={35} cy={127} r={18} />
    </Scene>
  );
}

/** Ab iOS 26: Menü hinter „•••“ bzw. „Seitenmenü“, Eintrag „Teilen“. */
export function IosMenuShare() {
  return (
    <Scene label="Das Menü in Safari. Der Eintrag „Teilen“ mit dem Quadrat-Pfeil-Symbol ist markiert.">
      <Lines y={14} />
      <g className="guide-sheet">
        <rect x="70" y="8" width="160" height="132" rx="14" fill="#ffffff" stroke="#d4d4d4" />
        <rect
          x="78"
          y="16"
          width="144"
          height="28"
          rx="6"
          fill="#fef3c7"
          stroke={HIGHLIGHT}
          strokeWidth="2"
        />
        <ShareIcon x={92} y={31} />
        <text x="106" y="35" fontSize="12" fontWeight="700" fill="#1a1a1a">
          Teilen
        </text>
        <rect x="86" y="56" width="110" height="10" rx="5" fill="#e5e5e5" />
        <rect x="86" y="78" width="90" height="10" rx="5" fill="#e5e5e5" />
        <rect x="86" y="100" width="120" height="10" rx="5" fill="#e5e5e5" />
        <Target cx={150} cy={30} r={18} rx={76} />
      </g>
    </Scene>
  );
}

/** Teilen-Menü; der Eintrag heißt ab iOS 27 „Zu Home-Bildschirm hinzufügen“. */
export function IosAddToHome({ label = "Zum Home-Bildschirm" }: { label?: string }) {
  return (
    <Scene label={`Das Teilen-Menü auf dem iPhone. Die Zeile „${label}“ ist markiert.`}>
      <Lines y={14} />
      <g className="guide-sheet">
        <rect x="14" y="44" width="212" height="112" rx="14" fill="#ffffff" stroke="#d4d4d4" />
        <rect x="26" y="54" width="188" height="12" rx="6" fill="#e5e5e5" />
        <rect
          x="26"
          y="76"
          width="188"
          height="26"
          rx="6"
          fill="#fef3c7"
          stroke={HIGHLIGHT}
          strokeWidth="2"
        />
        <rect x="34" y="82" width="14" height="14" rx="3" fill="none" stroke={BRAND} strokeWidth="2" />
        <path d="M41 85v8M37 89h8" stroke={BRAND} strokeWidth="2" strokeLinecap="round" />
        <text x="58" y="94" fontSize="12" fontWeight="700" fill="#1a1a1a">
          {label}
        </text>
        <rect x="26" y="110" width="188" height="12" rx="6" fill="#e5e5e5" />
        <rect x="26" y="130" width="188" height="12" rx="6" fill="#e5e5e5" />
        <Target cx={120} cy={89} r={18} rx={96} />
      </g>
    </Scene>
  );
}

/** Name und Symbol, unter denen die App auf dem Handy liegt. */
export interface AppLabel {
  name: string;
  icon: string | null;
}

export function IosConfirm({ app, webAppSwitch = false }: { app: AppLabel; webAppSwitch?: boolean }) {
  return (
    <Scene
      label={
        webAppSwitch
          ? "Auf dem iPhone ist „Als Web-App öffnen“ eingeschaltet. Oben rechts „Hinzufügen“ antippen."
          : `Auf dem iPhone oben rechts „Hinzufügen“ antippen. Daneben steht das Symbol und der Name ${app.name}.`
      }
    >
      <rect x="14" y="10" width="212" height="130" rx="14" fill="#ffffff" stroke="#d4d4d4" />
      <text x="28" y="34" fontSize="11" fill="#525252">
        Abbrechen
      </text>
      <text x="206" y="34" fontSize="12" fontWeight="700" fill={BRAND} textAnchor="end">
        Hinzufügen
      </text>
      <Target cx={179} cy={30} r={17} rx={42} />
      <AppIcon app={app} x={30} y={60} size={44} />
      <text x="88" y="80" fontSize="13" fontWeight="700" fill="#1a1a1a">
        {app.name}
      </text>
      <rect x="88" y="90" width="110" height="8" rx="4" fill="#e5e5e5" />
      {webAppSwitch && (
        <g>
          <text x="30" y="128" fontSize="11" fill="#1a1a1a">
            Als Web-App öffnen
          </text>
          <rect x="170" y="116" width="32" height="18" rx="9" fill="#16a34a" />
          <circle cx="193" cy="125" r="7" fill="#ffffff" />
        </g>
      )}
    </Scene>
  );
}

function AppIcon({ app, x, y, size }: { app: AppLabel; x: number; y: number; size: number }) {
  if (app.icon) return <image href={app.icon} x={x} y={y} width={size} height={size} />;
  return (
    <g>
      <rect x={x} y={y} width={size} height={size} rx={size * 0.22} fill={BRAND} />
      <text
        x={x + size / 2}
        y={y + size * 0.68}
        fontSize={size * 0.55}
        fontWeight="700"
        fill="#ffffff"
        textAnchor="middle"
      >
        M
      </text>
    </g>
  );
}

/** Letzter Schritt (beide Systeme): die App über das neue Symbol öffnen. */
export function HomeScreen({ app }: { app: AppLabel }) {
  const grey = [14, 70, 126];
  return (
    <Scene
      label={`Der Startbildschirm des Handys. Neben den anderen Apps liegt jetzt das Symbol ${app.name}.`}
    >
      {grey.map((x) => (
        <rect key={`a${x}`} x={x + 8} y="18" width="38" height="38" rx="9" fill="#d4d4d4" />
      ))}
      <rect x="22" y="76" width="38" height="38" rx="9" fill="#d4d4d4" />
      <rect x="134" y="76" width="38" height="38" rx="9" fill="#d4d4d4" />
      <g className="guide-pop">
        <AppIcon app={app} x={78} y={76} size={38} />
        <text x="97" y="130" fontSize="10" fontWeight="700" textAnchor="middle" fill="#1a1a1a">
          {app.name}
        </text>
      </g>
      <Target cx={97} cy={95} r={26} />
    </Scene>
  );
}

export function AndroidMenu() {
  return (
    <Scene label="Chrome auf dem Android-Handy. Oben rechts sind die drei Punkte für das Menü.">
      <rect x="0" y="0" width="240" height="34" fill="#fafafa" />
      <rect x="0" y="34" width="240" height="1" fill="#d4d4d4" />
      <rect x="12" y="7" width="170" height="20" rx="10" fill="#e5e5e5" />
      <g fill="#525252">
        <circle cx="216" cy="11" r="2.5" />
        <circle cx="216" cy="18" r="2.5" />
        <circle cx="216" cy="25" r="2.5" />
      </g>
      <Target cx={216} cy={18} r={17} />
      <Lines y={56} />
    </Scene>
  );
}

export function AndroidInstallItem() {
  return (
    <Scene label="Das Chrome-Menü. Der Eintrag „App installieren“ oder „Zum Startbildschirm hinzufügen“ ist markiert.">
      <Lines y={56} />
      <g className="guide-sheet">
        <rect x="40" y="6" width="190" height="128" rx="10" fill="#ffffff" stroke="#d4d4d4" />
        <rect x="52" y="16" width="120" height="10" rx="5" fill="#e5e5e5" />
        <rect
          x="46"
          y="36"
          width="178"
          height="38"
          rx="6"
          fill="#fef3c7"
          stroke={HIGHLIGHT}
          strokeWidth="2"
        />
        <text x="56" y="52" fontSize="11" fontWeight="700" fill="#1a1a1a">
          App installieren
        </text>
        <text x="56" y="66" fontSize="9" fill="#525252">
          oder: Zum Startbildschirm …
        </text>
        <rect x="52" y="86" width="140" height="10" rx="5" fill="#e5e5e5" />
        <rect x="52" y="108" width="100" height="10" rx="5" fill="#e5e5e5" />
        <Target cx={135} cy={55} r={26} rx={94} />
      </g>
    </Scene>
  );
}

export function AndroidConfirm({ app }: { app: AppLabel }) {
  return (
    <Scene label="Auf dem Android-Handy erscheint eine Frage. Auf „Installieren“ oder „Hinzufügen“ tippen.">
      <Lines y={14} />
      <rect x="24" y="40" width="192" height="100" rx="14" fill="#ffffff" stroke="#d4d4d4" />
      <AppIcon app={app} x={36} y={52} size={34} />
      <text x="78" y="68" fontSize="12" fontWeight="700" fill="#1a1a1a">
        {app.name}
      </text>
      <text x="78" y="82" fontSize="9" fill="#525252">
        App installieren?
      </text>
      <text x="40" y="123" fontSize="11" fill="#525252">
        Abbrechen
      </text>
      <rect x="140" y="106" width="68" height="26" rx="13" fill={BRAND} />
      <text x="174" y="123" fontSize="10" fontWeight="700" fill="#ffffff" textAnchor="middle">
        Installieren
      </text>
      <Target cx={174} cy={119} r={20} rx={42} />
    </Scene>
  );
}
