import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { AppWindow, File, Folder, Globe, Pencil, Plus, Trash2 } from "lucide-react";
import { useApp } from "../state/app";
import { useLive } from "../state/live";
import { Empty, Panel } from "./Panel";
import { inv, isTauri } from "../lib/tauri";

function kindOf(t: string) {
  if (/^https?:\/\//i.test(t) || /^mailto:/i.test(t)) return "url";
  if (/\.(exe|lnk|bat|cmd|msi)$/i.test(t)) return "app";
  if (/\.[a-z0-9]{1,6}$/i.test(t.split(/[\\/]/).pop() ?? "")) return "file";
  return "folder";
}
const ICON = { url: Globe, app: AppWindow, file: File, folder: Folder };

function guessLabel(t: string) {
  if (/^https?:\/\//i.test(t)) return t.replace(/^https?:\/\/(www\.)?/i, "").split("/")[0];
  const base = t.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? t;
  return base.replace(/\.(exe|lnk)$/i, "");
}

export function LauncherPanel() {
  const items = useApp((s) => s.launch);
  const { addLaunch, updateLaunch, removeLaunch } = useApp.getState();
  const say = useLive((s) => s.say);
  const [edit, setEdit] = useState(false);
  const [adding, setAdding] = useState(false);
  const [target, setTarget] = useState("");
  const [label, setLabel] = useState("");

  const go = async (t: string) => {
    try {
      await inv("open_target", { target: t });
    } catch (e) {
      say("COULD NOT OPEN");
      console.warn(e);
    }
  };
  const browse = async (directory: boolean) => {
    if (!isTauri) return;
    const p = await open({ directory, multiple: false });
    if (typeof p === "string") { setTarget(p); if (!label) setLabel(guessLabel(p)); }
  };
  const add = () => {
    const t = target.trim();
    if (!t) return;
    addLaunch(label.trim() || guessLabel(t), t);
    setTarget(""); setLabel(""); setAdding(false);
  };

  return (
    <Panel
      code="08"
      title="LAUNCHER"
      right={
        <>
          <button className={`iconbtn ${edit ? "on" : ""}`} title="Edit launcher" onClick={() => setEdit(!edit)}><Pencil size={13} /></button>
          <button className="iconbtn" title="Add item" onClick={() => setAdding(!adding)}><Plus size={15} /></button>
        </>
      }
    >
      {adding && (
        <div style={{ padding: "0.6rem 0.75rem", display: "grid", gap: "0.4rem", borderBottom: "1px solid var(--hair-soft)" }}>
          <input className="input mono" placeholder="Path, app or https:// link" value={target} onChange={(e) => setTarget(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <div style={{ display: "flex", gap: "0.4rem" }}>
            <input className="input" placeholder="Label" value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
            <button className="btn" onClick={() => void browse(true)} title="Pick a folder"><Folder size={13} /></button>
            <button className="btn" onClick={() => void browse(false)} title="Pick a file or app"><File size={13} /></button>
            <button className="btn btn-accent" onClick={add}>ADD</button>
          </div>
        </div>
      )}
      {items.length === 0 && !adding && <Empty>NOTHING PINNED<br />Folders, files, apps and links open in one click.</Empty>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(8.4rem, 1fr))", gap: "1px", padding: "0.5rem" }}>
        {items.map((it) => {
          const Icon = ICON[kindOf(it.target)];
          return (
            <div key={it.id} style={{ position: "relative" }}>
              {edit ? (
                <div style={{ display: "grid", gap: "0.3rem", padding: "0.4rem", border: "1px solid var(--hair-soft)", borderRadius: "calc(var(--radius) * 0.6)" }}>
                  <input className="input" value={it.label} onChange={(e) => updateLaunch(it.id, { label: e.target.value })} style={{ minHeight: "1.6rem" }} />
                  <button className="btn btn-ghost" onClick={() => removeLaunch(it.id)}><Trash2 size={12} /> REMOVE</button>
                </div>
              ) : (
                <button onClick={() => void go(it.target)} title={it.target} className="btn btn-ghost" style={{ width: "100%", height: "3.2rem", justifyContent: "flex-start", padding: "0 0.6rem", gap: "0.6rem", fontFamily: "var(--sans)", fontSize: "0.92rem", letterSpacing: 0 }}>
                  <Icon size={19} strokeWidth={1.4} style={{ color: "var(--accent-hi)", flex: "none" }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.label}</span>
                </button>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
