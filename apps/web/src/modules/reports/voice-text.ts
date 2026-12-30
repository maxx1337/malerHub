/** Spracheingabe: erkannten Text an das Vorhandene anhängen, nie überschreiben. */
export function appendTranscript(current: string, addition: string): string {
  return current === "" || /\s$/.test(current) ? current + addition : `${current} ${addition}`;
}

/** Wie viele Zeichen vorher weg müssen, damit der erkannte Text noch ins Feld passt (0 = passt). */
export function excessLength(current: string, addition: string, max: number): number {
  return Math.max(0, appendTranscript(current, addition).length - max);
}
