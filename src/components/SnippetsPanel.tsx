import { useState } from "react";
import { Check, Clipboard, Pencil, Pin, Plus, Trash2, X } from "lucide-react";
import { useApp } from "../state/app";
import { useLive } from "../state/live";
import { Empty, Panel } from "./Panel";
import { copyText } from "../lib/tauri";

export function SnippetsPanel() {
  const snippets = useApp((s) => s.snippets);
  const clipOn = useApp((s) => s.settings.data.clipboardHistory);
  const clips = useLive((s) => s.clips);
  const say = useLive((s) => s.say);
  const { addSnippet, updateSnippet, removeSnippet } = useApp.getState();
  const [tab, setTab] = useState<"pinned" | "recent">("pinned");
  const [edit, setEdit] = useState(false);
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [body, setBody] = useState("");

  const copy = async (t: string) => {
    await copyText(t);
    say("COPIED");
  };
  const add = () => {
    if (!body.trim()) return;
    addSnippet(label.trim() || body.trim().slice(0, 18), body);
    setLabel(""); setBody(""); setAdding(false);
  };

  return (
    <Panel
      code="07"
      title="QUICK-COPY"
      right={
        <>
          <button className={`tab ${tab === "pinned" ? "on" : ""}`} onClick={() => setTab("pinned")}>PINNED</button>
          {clipOn && <button className={`tab ${tab === "recent" ? "on" : ""}`} onClick={() => setTab("recent")}>RECENT {clips.length || ""}</button>}
          {tab === "pinned" && (
            <>
              <button className={`iconbtn ${edit ? "on" : ""}`} title="Edit snippets" onClick={() => setEdit(!edit)}><Pencil size={13} /></button>
              <button className="iconbtn" title="Add snippet" onClick={() => setAdding(!adding)}><Plus size={15} /></button>
            </>
          )}
        </>
      }
    >
      {tab === "pinned" ? (
        <>
          {adding && (
            <div style={{ padding: "0.6rem 0.75rem", display: "grid", gap: "0.4rem", borderBottom: "1px solid var(--hair-soft)" }}>
              <input className="input" placeholder="Label" value={label} onChange={(e) => setLabel(e.target.value)} />
              <textarea className="input mono" rows={3} placeholder="Text to copy…" value={body} onChange={(e) => setBody(e.target.value)} />
              <div style={{ display: "flex", gap: "0.4rem" }}>
                <button className="btn btn-accent" onClick={add}><Check size={13} /> PIN</button>
                <button className="btn btn-ghost" onClick={() => setAdding(false)}>CANCEL</button>
              </div>
            </div>
          )}
          {snippets.length === 0 && !adding && <Empty>NO SNIPPETS<br />Pin messages, templates and formats you paste often.</Empty>}
          {snippets.map((s) =>
            edit ? (
              <div key={s.id} style={{ padding: "0.5rem 0.75rem", display: "grid", gap: "0.35rem", borderBottom: "1px solid var(--hair-soft)" }}>
                <div style={{ display: "flex", gap: "0.4rem" }}>
                  <input className="input" value={s.label} onChange={(e) => updateSnippet(s.id, { label: e.target.value })} />
                  <button className="iconbtn" onClick={() => removeSnippet(s.id)}><Trash2 size={14} /></button>
                </div>
                <textarea className="input mono" rows={2} value={s.text} onChange={(e) => updateSnippet(s.id, { text: e.target.value })} />
              </div>
            ) : (
              <button key={s.id} className="row" onClick={() => void copy(s.text)} style={{ width: "100%", textAlign: "left", background: "none", border: 0, borderBottom: "1px solid var(--hair-soft)", cursor: "pointer", color: "inherit" }} title="Click to copy">
                <Clipboard size={14} style={{ color: "var(--accent-hi)", flex: "none" }} />
                <span style={{ fontWeight: 600, flex: "none", maxWidth: "9rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.label}</span>
                <span className="dim-text" style={{ flex: 1, minWidth: 0, fontSize: "0.85rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.text.replace(/\s+/g, " ")}</span>
              </button>
            ),
          )}
        </>
      ) : (
        <>
          {clips.length === 0 && <Empty>CLIPBOARD HISTORY IS EMPTY<br />Copy something. Text only, last 20, kept in memory only.</Empty>}
          {clips.map((c) => (
            <div key={c.id} className="row">
              <button onClick={() => void copy(c.text)} title="Copy again" style={{ flex: 1, minWidth: 0, textAlign: "left", background: "none", border: 0, cursor: "pointer", color: "inherit", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontSize: "0.88rem" }}>
                {c.text.replace(/\s+/g, " ")}
              </button>
              <button className="iconbtn rowact" title="Pin to Quick-Copy" onClick={() => { addSnippet(c.text.slice(0, 18).replace(/\s+/g, " "), c.text); say("PINNED"); }}><Pin size={13} /></button>
            </div>
          ))}
          {clips.length > 0 && <div style={{ padding: "0.5rem 0.75rem" }}><button className="btn btn-ghost" onClick={() => useLive.getState().clearClips()}><X size={12} /> CLEAR</button></div>}
        </>
      )}
    </Panel>
  );
}
