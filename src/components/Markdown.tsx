import { Fragment, type ReactNode } from "react";
import { Check } from "lucide-react";
import { inv } from "../lib/tauri";

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("**")) out.push(<strong key={`${key}b${i}`}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("`")) out.push(<code key={`${key}c${i}`}>{tok.slice(1, -1)}</code>);
    else
      out.push(
        <a key={`${key}a${i}`} href="#" onClick={(e) => { e.preventDefault(); void inv("open_target", { target: tok }); }}>
          {tok}
        </a>,
      );
    last = m.index + tok.length;
    i++;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Small, safe Markdown subset: headings, bullets, checklists (clickable), quotes, bold, code, links. */
export function Markdown({ source, onToggle }: { source: string; onToggle: (line: number) => void }) {
  const lines = source.split("\n");
  const nodes: ReactNode[] = [];
  let bullets: ReactNode[] = [];
  const flush = (k: number) => {
    if (bullets.length) nodes.push(<ul key={`u${k}`}>{bullets}</ul>);
    bullets = [];
  };
  lines.forEach((raw, i) => {
    let m: RegExpMatchArray | null;
    if ((m = raw.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/))) {
      flush(i);
      const done = m[1] !== " ";
      nodes.push(
        <div key={i} className={`task ${done ? "done" : ""}`} onClick={() => onToggle(i)}>
          <span className={`check ${done ? "on" : ""}`}>{done && <Check size={12} strokeWidth={3} />}</span>
          <span>{inline(m[2], `t${i}`)}</span>
        </div>,
      );
    } else if ((m = raw.match(/^\s*[-*]\s+(.*)$/))) {
      bullets.push(<li key={i}>{inline(m[1], `l${i}`)}</li>);
    } else {
      flush(i);
      if ((m = raw.match(/^(#{1,3})\s+(.*)$/))) {
        const L = m[1].length;
        const Tag = (`h${L}` as "h1" | "h2" | "h3");
        nodes.push(<Tag key={i}>{inline(m[2], `h${i}`)}</Tag>);
      } else if ((m = raw.match(/^>\s?(.*)$/))) {
        nodes.push(<blockquote key={i}>{inline(m[1], `q${i}`)}</blockquote>);
      } else if (raw.trim() === "") {
        nodes.push(<div key={i} style={{ height: "0.4rem" }} />);
      } else {
        nodes.push(<p key={i}>{inline(raw, `p${i}`)}</p>);
      }
    }
  });
  flush(lines.length);
  return <div className="md"><Fragment>{nodes}</Fragment></div>;
}

/** Flip `[ ]` / `[x]` on one source line. */
export function toggleLine(source: string, line: number): string {
  const lines = source.split("\n");
  const l = lines[line];
  if (l === undefined) return source;
  lines[line] = /\[ \]/.test(l) ? l.replace("[ ]", "[x]") : l.replace(/\[[xX]\]/, "[ ]");
  return lines.join("\n");
}
