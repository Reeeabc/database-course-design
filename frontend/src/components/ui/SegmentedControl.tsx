import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  icon?: ReactNode;
  dotColor?: string;
  badge?: number;
};

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  mode = "filter",
  size = "md",
  className = "",
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  mode?: "nav" | "filter";
  size?: "sm" | "md";
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{
    left: number;
    width: number;
    ready: boolean;
  }>({ left: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const container = containerRef.current;
    const active = itemRefs.current[value];
    if (!container || !active) return;

    const measure = () => {
      const current = itemRefs.current[value];
      if (!current) return;
      setIndicator({
        left: current.offsetLeft,
        width: current.offsetWidth,
        ready: true,
      });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(active);
    return () => observer.disconnect();
  }, [value, options]);

  const role = mode === "nav" ? undefined : "group";

  return (
    <div
      ref={containerRef}
      className={`segmented segmented-${size} ${className}`}
      role={role}
      aria-label={ariaLabel}
    >
      <span
        className={`segmented-thumb ${indicator.ready ? "segmented-thumb-ready" : ""}`}
        aria-hidden="true"
        style={{
          transform: `translate3d(${indicator.left}px, 0, 0)`,
          width: `${indicator.width}px`,
        }}
      />
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            ref={(node) => {
              itemRefs.current[option.value] = node;
            }}
            type="button"
            className={`segmented-item ${active ? "segmented-item-active" : ""}`}
            aria-current={mode === "nav" && active ? "page" : undefined}
            aria-pressed={mode === "filter" ? active : undefined}
            onClick={() => onChange(option.value)}
          >
            {option.icon}
            {option.dotColor && (
              <span
                className="segmented-dot"
                style={{ backgroundColor: option.dotColor }}
                aria-hidden="true"
              />
            )}
            <span>{option.label}</span>
            {typeof option.badge === "number" && option.badge > 0 && (
              <span className="segmented-badge" aria-label={`${option.badge} 项待处理`}>
                {option.badge > 99 ? "99+" : option.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
