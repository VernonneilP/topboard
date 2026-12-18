import type { CSSProperties, ReactNode } from "react";

interface Props {
  code: string;
  title: string;
  right?: ReactNode;
  children: ReactNode;
  style?: CSSProperties;
  className?: string;
  bodyClass?: string;
}

export function Panel({ code, title, right, children, style, className = "", bodyClass = "" }: Props) {
  return (
    <section className={`glass flex flex-col ${className}`} style={style}>
      <header className="panel-head">
        <span className="label panel-code">{code}</span>
        <span className="label" style={{ color: "var(--ink)" }}>{title}</span>
        <span className="flex-1" />
        {right}
      </header>
      <div className={`panel-body ${bodyClass}`}>{children}</div>
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="label" style={{ padding: "1.2rem 0.9rem", lineHeight: 1.7 }}>{children}</div>;
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      style={{
        width: "2.4rem", height: "1.3rem", borderRadius: "0.65rem", flex: "none", cursor: "pointer",
        border: "1px solid var(--hair)", position: "relative", padding: 0,
        background: on ? "var(--accent)" : "rgb(0 0 0 / 0.3)",
      }}
    >
      <i style={{
        position: "absolute", top: "2px", left: on ? "calc(100% - 1rem - 2px)" : "2px", width: "1rem", height: "1rem",
        borderRadius: "50%", background: on ? "#04101f" : "var(--ink2)", transition: "left .12s",
      }} />
    </button>
  );
}
