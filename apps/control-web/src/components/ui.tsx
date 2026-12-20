import { useEffect, useRef, useState, type ReactNode } from "react";

interface IconProps {
  size?: number;
  className?: string;
}

const baseProps = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  className,
  "aria-hidden": true as const,
});

export function IconInfo({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 16v-4.5" />
      <path d="M12 8h.01" />
    </svg>
  );
}

export function IconCheck({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 12.5l4.2 4.2L19 7" />
    </svg>
  );
}

export function IconAlert({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 8v5" />
      <path d="M12 16.5h.01" />
    </svg>
  );
}

export function IconCircle({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="5" />
    </svg>
  );
}

export function IconSpark({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2L12 3z" />
    </svg>
  );
}

export function IconChevron({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function IconArrowLeft({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M19 12H5" />
      <path d="M11 18l-6-6 6-6" />
    </svg>
  );
}

export function IconArrowRight({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </svg>
  );
}

export function IconPlus({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}

export function IconCopy({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

export function IconGlobe({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M2.5 12h19" />
      <path d="M12 2.5a15 15 0 0 1 0 19" />
      <path d="M12 2.5a15 15 0 0 0 0 19" />
    </svg>
  );
}

export function IconRss({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 11a9 9 0 0 1 9 9" />
      <path d="M4 4a16 16 0 0 1 16 16" />
      <circle cx="5.5" cy="18.5" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconFileText({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M14 2.5H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8.5z" />
      <path d="M14 2.5v6h6" />
      <path d="M8 13h8" />
      <path d="M8 17h5" />
    </svg>
  );
}

export function IconSliders({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 7h9" />
      <path d="M17 7h3" />
      <circle cx="15" cy="7" r="2" />
      <path d="M4 17h3" />
      <path d="M11 17h9" />
      <circle cx="9" cy="17" r="2" />
    </svg>
  );
}

export function IconPuzzle({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M19.4 13a1.6 1.6 0 0 0 0-2 1.6 1.6 0 0 1 .4-1.8V6a1 1 0 0 0-1-1h-3.2a1.6 1.6 0 0 1-1.8-.4 1.6 1.6 0 0 0-2.6 0 1.6 1.6 0 0 1-1.8.4H6a1 1 0 0 0-1 1v3.2a1.6 1.6 0 0 1-.4 1.8 1.6 1.6 0 0 0 0 2.6 1.6 1.6 0 0 1 .4 1.8V19a1 1 0 0 0 1 1h3.2a1.6 1.6 0 0 0 1.8-1.4 1.6 1.6 0 0 1 2 0A1.6 1.6 0 0 0 14.8 20H18a1 1 0 0 0 1-1v-3.2a1.6 1.6 0 0 1 .4-1.8z" />
    </svg>
  );
}

export function IconRocket({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 13c-1.5 1.5-2 4.5-2 6 1.5 0 4.5-.5 6-2" />
      <path d="M14 4c3.5-.5 6.5 2.5 6 6-1 3.5-4.5 7-8.5 8.5l-4-4C9 10.5 12.5 7 14 4z" />
      <circle cx="15" cy="9" r="1.4" />
    </svg>
  );
}

export function IconServer({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="4" width="18" height="6.5" rx="2" />
      <rect x="3" y="13.5" width="18" height="6.5" rx="2" />
      <path d="M7 7.25h.01" />
      <path d="M7 16.75h.01" />
    </svg>
  );
}

export function IconGrid({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.8" />
    </svg>
  );
}

export function IconGauge({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 14l4-4" />
      <path d="M3.34 19a10 10 0 1 1 17.32 0" />
      <circle cx="12" cy="14" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function BrandMarkSvg({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="aihot-seal-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#14717d" />
          <stop offset="55%" stopColor="#0f5c66" />
          <stop offset="100%" stopColor="#093d44" />
        </linearGradient>
        <linearGradient id="aihot-spark-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ec6b47" />
          <stop offset="100%" stopColor="#c84b31" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="31" height="31" rx="8" fill="url(#aihot-seal-grad)" />
      <rect
        x="2.75"
        y="2.75"
        width="26.5"
        height="26.5"
        rx="6"
        stroke="#f6f3ed"
        strokeOpacity="0.24"
        strokeWidth="1"
      />
      <rect x="7" y="7.5" width="7.2" height="7.2" rx="2" fill="#f6f3ed" fillOpacity="0.95" />
      <rect x="7" y="17.3" width="7.2" height="7.2" rx="2" fill="#f6f3ed" fillOpacity="0.62" />
      <rect x="16.8" y="17.3" width="7.2" height="7.2" rx="2" fill="#f6f3ed" fillOpacity="0.88" />
      <path
        d="M20.9 5.6L22.25 9.6L26.25 10.95L22.25 12.3L20.9 16.3L19.55 12.3L15.55 10.95L19.55 9.6Z"
        fill="url(#aihot-spark-grad)"
      />
    </svg>
  );
}

export interface InfoTipProps {
  content: ReactNode;
  title?: string;
  align?: "left" | "right" | "center";
  label?: string;
}

export function InfoTip({ content, title, align = "left", label = "查看说明" }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span
      ref={wrapRef}
      className={`info-tip ${open ? "is-open" : ""}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="info-tip-btn"
        aria-label={label}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <IconInfo size={13} />
      </button>
      {open && (
        <span className={`info-tip-popover align-${align}`} role="tooltip" onClick={(e) => e.stopPropagation()}>
          {title && <span className="info-tip-title">{title}</span>}
          <span className="info-tip-body">{content}</span>
        </span>
      )}
    </span>
  );
}

export interface OptionalSectionProps {
  title: string;
  summary: string;
  items: Array<{ name: string; desc: string }>;
  badge?: string;
  tone?: "neutral" | "warn";
  defaultOpen?: boolean;
  children?: ReactNode;
}

export function OptionalSection({
  title,
  summary,
  items,
  badge = "无需配置 · 默认就绪",
  tone = "neutral",
  defaultOpen = false,
  children,
}: OptionalSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const hasContent = Boolean(children);

  return (
    <section className={`optional-box ${tone === "warn" ? "tone-warn" : ""} ${open ? "is-open" : ""}`}>
      <div className="optional-box-head">
        <div className="optional-box-meta">
          <div className="optional-box-title-row">
            <span className={`badge ${tone === "warn" ? "badge-L2" : "badge-neutral"}`}>
              <span className="dot" />
              {badge}
            </span>
            <h3>{title}</h3>
          </div>
          <p className="optional-box-summary">{summary}</p>
        </div>
        {hasContent && (
          <button
            type="button"
            className="btn btn-sm optional-toggle-btn"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            <span>{open ? "收起详情" : "按需展开"}</span>
            <IconChevron size={13} className={`optional-chevron ${open ? "rotated" : ""}`} />
          </button>
        )}
      </div>

      {items.length > 0 && (
        <div className="optional-items-grid">
          {items.map((item) => (
            <div key={item.name} className="optional-item-chip">
              <span className="optional-item-name">
                <IconCheck size={12} />
                {item.name}
              </span>
              <span className="optional-item-desc">{item.desc}</span>
            </div>
          ))}
        </div>
      )}

      {hasContent && open && <div className="optional-box-body">{children}</div>}
    </section>
  );
}
