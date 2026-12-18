import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, Pencil } from "lucide-react";
import { Panel } from "./Panel";
import { Markdown, toggleLine } from "./Markdown";
import { readPad, writePad, type PadId } from "../lib/notes";

export function NotesPanel() {
  const [pad, setPad] = useState<PadId>("scratch");
  const [text, setText] = useState("");
  const [view, setView] = useState(false);
  const [status, setStatus] = useState<"saved" | "saving">("saved");
  const loaded = useRef<PadId | null>(null);
  const timer = useRef<number>(undefined);
  const latest = useRef({ pad, text });
  latest.current = { pad, text };

  const load = useCallback(async (p: PadId) => {
    const t = await readPad(p);
    loaded.current = p;
    setText(t);
    setStatus("saved");
  }, []);

  useEffect(() => { void load(pad); }, [pad, load]);

  // inbox is appended to by the quick-capture window; also backup restore
  useEffect(() => {
    const h = (e: Event) => {
      const which = (e as CustomEvent).detail;
      if (which === "all" || which === latest.current.pad) void load(latest.current.pad);
    };
    window.addEventListener("pad-updated", h);
    return () => window.removeEventListener("pad-updated", h);
  }, [load]);

  const save = useCallback((p: PadId, t: string) => {
    setStatus("saving");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      await writePad(p, t);
      setStatus("saved");
    }, 600);
  }, []);

  useEffect(() => () => {
    window.clearTimeout(timer.current);
    if (loaded.current) void writePad(latest.current.pad, latest.current.text);
  }, []);

  const change = (t: string) => { setText(t); save(pad, t); };
  const toggle = (line: number) => change(toggleLine(text, line));
  const hasInbox = pad === "inbox";

  return (
    <Panel
      code="06"
      title="SCRATCHPAD"
      right={
        <>
          <button className={`tab ${pad === "scratch" ? "on" : ""}`} onClick={() => setPad("scratch")}>NOTES</button>
          <button className={`tab ${hasInbox ? "on" : ""}`} onClick={() => setPad("inbox")}>INBOX</button>
          <span className="label" style={{ minWidth: "4.6rem", textAlign: "right", color: status === "saving" ? "var(--warn)" : undefined }}>{status === "saving" ? "SAVING…" : "SAVED"}</span>
          <button className="iconbtn" title={view ? "Edit" : "Preview (click checkboxes)"} onClick={() => setView(!view)}>{view ? <Pencil size={14} /> : <Eye size={14} />}</button>
        </>
      }
      bodyClass="flex flex-col"
    >
      {view ? (
        <div style={{ padding: "0.5rem 0.9rem", flex: 1, userSelect: "text" }}>
          {text.trim() ? <Markdown source={text} onToggle={toggle} /> : <div className="label">EMPTY</div>}
        </div>
      ) : (
        <textarea
          className="mono"
          value={text}
          onChange={(e) => change(e.target.value)}
          spellCheck={false}
          placeholder={"# Notes\n- [ ] checklist item\nPaste anything. Auto-saved locally."}
          style={{ flex: 1, width: "100%", resize: "none", background: "transparent", border: 0, outline: 0, padding: "0.7rem 0.9rem", fontSize: "0.9rem", lineHeight: 1.55, userSelect: "text", color: "var(--ink)" }}
        />
      )}
    </Panel>
  );
}
