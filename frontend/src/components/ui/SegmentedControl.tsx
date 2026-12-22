import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  icon?: ReactNode;
  dotColor?: string;
  badge?: number;
};

type SegmentedControlProps<T extends string> = {
  options: SegmentedOption<T>[];
  value: T;
  ariaLabel: string;
  size?: "sm" | "md";
  className?: string;
} & (
  | { mode: "nav"; hrefFor: (value: T) => string }
  | { mode?: "filter"; onChange: (value: T) => void }
);

export function SegmentedControl<T extends string>(props: SegmentedControlProps<T>) {
  const { options, value, ariaLabel, size = "md", className = "" } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Record<string, HTMLElement | null>>({});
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

  return (
    <div
      ref={containerRef}
      className={`segmented segmented-${size} ${className}`}
      role={props.mode === "nav" ? undefined : "group"}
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
        const itemProps = {
          ref: (node: HTMLElement | null) => {
            itemRefs.current[option.value] = node;
          },
          className: `segmented-item ${active ? "segmented-item-active" : ""}`,
        };
        const content = (
          <>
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
          </>
        );
        if (props.mode === "nav") {
          return (
            <Link
              {...itemProps}
              key={option.value}
              to={props.hrefFor(option.value)}
              aria-current={active ? "page" : undefined}
            >
              {content}
            </Link>
          );
        }
        return (
          <button
            {...itemProps}
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => props.onChange(option.value)}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
