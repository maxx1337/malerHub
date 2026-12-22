import type { Nodes } from "mdast";
import { Fragment, type ReactNode } from "react";
import { focusRing } from "@/lib/card";
import { MAX_DEPTH, parseMarkdown, safeHref } from "@/lib/markdown";
import { cn } from "@/lib/utils";

const link = `font-semibold text-accent underline underline-offset-4 ${focusRing}`;

function anchor(href: string, children: ReactNode) {
  const safe = safeHref(href);
  if (!safe) return children;
  const web = safe.startsWith("http");
  return (
    <a
      href={safe}
      target={web ? "_blank" : undefined}
      rel={web ? "noopener noreferrer" : undefined}
      className={link}
    >
      {children}
    </a>
  );
}

/** Nur diese Elemente gibt es. Alles andere erscheint als Text, nie als HTML. */
function render(node: Nodes, depth: number): ReactNode {
  if (depth > MAX_DEPTH) return null;
  const inner = () =>
    "children" in node
      ? node.children.map((child, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Baum ohne eigene Kennungen, Teile ohne Zustand
          <Fragment key={i}>{render(child, depth + 1)}</Fragment>
        ))
      : null;
  switch (node.type) {
    case "paragraph":
      return <p className="whitespace-pre-line">{inner()}</p>;
    case "heading":
      // h1 gehört der Seite, h2 dem Eintrag.
      return node.depth <= 2 ? (
        <h3 className="mt-2 text-lg font-bold first:mt-0">{inner()}</h3>
      ) : (
        <h4 className="mt-2 text-lg font-semibold first:mt-0">{inner()}</h4>
      );
    case "strong":
      return <strong className="font-bold">{inner()}</strong>;
    case "emphasis":
      return <em>{inner()}</em>;
    case "list":
      return node.ordered ? (
        <ol
          start={node.start === 1 ? undefined : (node.start ?? undefined)}
          className="flex list-decimal flex-col gap-1 pl-7"
        >
          {inner()}
        </ol>
      ) : (
        <ul className="flex list-disc flex-col gap-1 pl-7">{inner()}</ul>
      );
    case "listItem": {
      // Einfache Punkte ohne Absatz darin (kompakte Liste).
      const [only, ...rest] = node.children;
      return (
        <li className="whitespace-pre-line">
          {only?.type === "paragraph" && rest.length === 0
            ? only.children.map((child, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: wie oben
                <Fragment key={i}>{render(child, depth + 2)}</Fragment>
              ))
            : inner()}
        </li>
      );
    }
    case "blockquote":
      return <blockquote className="flex flex-col gap-3 border-l-4 border-line pl-4">{inner()}</blockquote>;
    case "thematicBreak":
      return <hr className="border-line" />;
    case "link":
      return anchor(node.url, inner());
    case "image":
      // Nie laden (Datenschutz, CSP): nur als Link.
      return anchor(node.url, node.alt || node.url);
    case "break":
      return "\n";
    default:
      return "value" in node ? node.value : inner();
  }
}

/** Zeigt formatierten Text (lib/markdown.ts). Zeilenumbrüche bleiben wie eingegeben. */
export function FormattedText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn("flex max-w-prose flex-col gap-3 break-words text-lg leading-relaxed", className)}>
      {render(parseMarkdown(text), 0)}
    </div>
  );
}
