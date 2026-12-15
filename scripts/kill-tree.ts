/**
 * Wie ein gestarteter Kindprozess samt seiner Nachfahren beendet wird.
 * Unter Windows beendet `child.kill()` nur genau diesen Prozess (TerminateProcess): pnpm stirbt,
 * aber `next dev` bzw. der PGlite-Server laufen verwaist weiter und halten Port 3000/54329 belegt.
 * Dort daher `taskkill /T /F` auf den ganzen Baum. Sonst genügt das Signal (null).
 */
export function killTreeCommand(
  pid: number,
  platform: NodeJS.Platform = process.platform,
): { command: string; args: string[] } | null {
  if (platform !== "win32") return null;
  return { command: "taskkill", args: ["/T", "/F", "/PID", String(pid)] };
}
