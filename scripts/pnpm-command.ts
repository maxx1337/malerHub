/**
 * Wie pnpm aus einem Skript gestartet wird – ohne Shell, auch unter Windows.
 * Unter Windows ist `pnpm` eine `.cmd`-Datei: `spawn("pnpm")` findet sie nicht (ENOENT), und seit
 * Node 20.12 dürfen `.cmd`-Dateien ohne Shell gar nicht gestartet werden. pnpm setzt beim Ausführen
 * eines Skripts `npm_execpath` auf sich selbst; ist das eine JS-Datei, starten wir sie mit Node.
 */
export function pnpmCommand(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  nodePath: string = process.execPath,
): { command: string; args: string[]; shell: boolean } {
  const execPath = env.npm_execpath;
  if (execPath && /pnpm/i.test(execPath)) {
    if (/\.[cm]?js$/i.test(execPath)) return { command: nodePath, args: [execPath, ...args], shell: false };
    // Eigenständiges pnpm (z. B. pnpm.exe): direkt starten.
    if (!/\.(cmd|bat|ps1)$/i.test(execPath)) return { command: execPath, args, shell: false };
  }
  // Nicht über pnpm gestartet: unter Windows über die Shell (Argumente sind feste Werte aus dem Skript).
  return { command: "pnpm", args, shell: platform === "win32" };
}
