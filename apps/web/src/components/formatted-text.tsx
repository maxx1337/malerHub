import { gfmAutolinkLiteralFromMarkdown } from "mdast-util-gfm-autolink-literal";
import { gfmAutolinkLiteral } from "micromark-extension-gfm-autolink-literal";
import type { ComponentProps } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
// Nur Typen: `remark-parse` ergänzt `Data` um die Erweiterungen.
import type {} from "remark-parse";
import type { Processor } from "unified";
import { keepDimensions } from "@/lib/markdown-text";
import { cn } from "@/lib/utils";

/**
 * Nur, was das Büro braucht. Abgeschaltetes bleibt als Text stehen: HTML (Sicherheit), Bilder (würden
 * fremde Server mit der IP jeder lesenden Person laden) und Zeichen, die in normalem Text vorkommen
 * (Einrückung, `>`, Backticks, `---` unter einer Zeile).
 */
const DISABLED = [
  "blockQuote",
  "codeFenced",
  "codeIndented",
  "codeText",
  "definition",
  "htmlFlow",
  "htmlText",
  "labelStartImage",
  "setextUnderline",
];

function officeSyntax(this: Processor) {
  const data = this.data();
  data.micromarkExtensions = [
    ...(data.micromarkExtensions ?? []),
    gfmAutolinkLiteral(),
    { disable: { null: DISABLED } },
  ];
  data.fromMarkdownExtensions = [...(data.fromMarkdownExtensions ?? []), gfmAutolinkLiteralFromMarkdown()];
}

const safeUrl = (url: string) => (/^(?:https?:|mailto:|tel:)/i.test(url) ? url : undefined);

function Heading({ children }: ComponentProps<"h3">) {
  return <h3 className="text-xl leading-snug font-bold">{children}</h3>;
}

const components = (source: string): Components => ({
  // Die Überschrift des Eintrags ist h2, im Text geht es darunter weiter.
  h1: Heading,
  h2: Heading,
  h3: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
  ul: ({ children }) => <ul className="flex list-disc flex-col gap-1 pl-6">{children}</ul>,
  ol: ({ children }) => <ol className="flex list-decimal flex-col gap-1 pl-9">{children}</ol>,
  li: ({ node, children }) => {
    // Nummer wie geschrieben: „24. Dezember“ und „27. Dezember“ dürfen nicht 24 und 25 werden.
    const written = /^\d{1,9}(?=[.)])/.exec(source.slice(node?.position?.start.offset ?? source.length));
    return (
      <li value={written ? Number(written[0]) : undefined} className="pl-1">
        {children}
      </li>
    );
  },
  hr: () => <hr className="border-line" />,
  a: ({ href, children }) =>
    href ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="font-semibold text-accent underline underline-offset-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
});

/** Text mit einfachen Formatierungen (Markdown): Überschrift, fett, kursiv, Listen, Links. */
export function FormattedText({ text, className }: { text: string; className?: string }) {
  const source = keepDimensions(text);
  return (
    <div className={cn("flex max-w-prose flex-col gap-3 text-lg leading-relaxed break-words", className)}>
      <Markdown
        remarkPlugins={[officeSyntax, remarkBreaks]}
        urlTransform={safeUrl}
        components={components(source)}
      >
        {source}
      </Markdown>
    </div>
  );
}
