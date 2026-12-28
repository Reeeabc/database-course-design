import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, X } from "lucide-react";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

function parseYMD(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function formatYMD(year: number, month: number, day: number) {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function todayYMD() {
  const now = new Date();
  return formatYMD(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

type CalendarCell = {
  ymd: string;
  day: number;
  inMonth: boolean;
};

function buildCalendarGrid(year: number, month: number): CalendarCell[] {
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  // Monday = 0, ..., Sunday = 6
  const lead = (firstDay.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const prevMonthDays = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;

  const cells: CalendarCell[] = [];
  for (let i = lead - 1; i >= 0; i--) {
    const day = prevMonthDays - i;
    cells.push({ ymd: formatYMD(prevYear, prevMonth, day), day, inMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ ymd: formatYMD(year, month, day), day, inMonth: true });
  }
  let nextDay = 1;
  while (cells.length < 42) {
    cells.push({ ymd: formatYMD(nextYear, nextMonth, nextDay), day: nextDay, inMonth: false });
    nextDay++;
  }
  return cells;
}

export function DatePicker({
  value,
  onChange,
  required = false,
  disabled = false,
  placeholder = "选择日期",
  ariaLabel,
  min,
  max,
}: {
  value: string;
  onChange: (next: string) => void;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  min?: string;
  max?: string;
}) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const parsed = parseYMD(value);
  const now = new Date();
  const [view, setView] = useState(() => ({
    year: parsed?.year ?? now.getFullYear(),
    month: parsed?.month ?? now.getMonth() + 1,
  }));
  const { year: viewYear, month: viewMonth } = view;
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return;
    const next = parseYMD(value);
    if (next) {
      setView({ year: next.year, month: next.month });
    }
  }, [open, value]);

  useLayoutEffect(() => {
    if (!open) return;
    const popover = popoverRef.current;
    const anchor = anchorRef.current;
    if (!popover || !anchor) return;

    popover.showPopover();
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const popWidth = popover.offsetWidth;
      const popHeight = popover.offsetHeight;
      const spaceBelow = window.innerHeight - rect.bottom;
      const openBelow = spaceBelow >= popHeight + 14 || spaceBelow >= rect.top;
      const preferredTop = openBelow ? rect.bottom + 6 : rect.top - popHeight - 6;
      const top = Math.max(12, Math.min(preferredTop, window.innerHeight - popHeight - 12));
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - popWidth - 8));
      setPos({ top, left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      popover.hidePopover();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (anchorRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    // Let Escape close the calendar before the parent dialog handles it.
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const cells = useMemo(() => buildCalendarGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const today = todayYMD();
  const isOutOfRange = (ymd: string) =>
    Boolean((min && ymd < min) || (max && ymd > max));
  const todayDisabled = isOutOfRange(today);

  function shiftMonth(delta: number) {
    setView(({ year, month }) => {
      const total = year * 12 + (month - 1) + delta;
      return {
        year: Math.floor(total / 12),
        month: ((total % 12) + 12) % 12 + 1,
      };
    });
  }

  function shiftYear(delta: number) {
    setView(({ year, month }) => ({ year: year + delta, month }));
  }

  if (typeof HTMLElement.prototype.showPopover !== "function") {
    return (
      <input
        type="date"
        required={required}
        disabled={disabled}
        min={min}
        max={max}
        aria-label={ariaLabel}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  return (
    <div ref={anchorRef} className="datepicker-field">
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        required={required}
        disabled={disabled}
        pattern="\d{4}-\d{2}-\d{2}"
        title="请输入 YYYY-MM-DD 格式日期，或点击右侧图标选择"
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => {
          if (!disabled) setOpen(true);
        }}
      />
      <div className="datepicker-controls">
        {!required && !disabled && value && (
          <button
            type="button"
            className="datepicker-icon-btn"
            aria-label="清空日期"
            onClick={() => {
              onChange("");
              setOpen(false);
            }}
          >
            <X size={13} strokeWidth={2} />
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          className={`datepicker-icon-btn ${open ? "datepicker-icon-active" : ""}`}
          aria-label="打开日历选择日期"
          aria-expanded={open}
          onClick={() => {
            if (!disabled) setOpen((prev) => !prev);
          }}
        >
          <CalendarDays size={15} strokeWidth={1.85} />
        </button>
      </div>
      {open && (
        <div
          ref={popoverRef}
          popover="manual"
          className="datepicker-popover"
          style={pos ?? undefined}
          role="dialog"
          aria-label="选择日期"
          onMouseDown={(event) => event.preventDefault()}
        >
          <div className="datepicker-head">
            <div className="datepicker-nav">
              <button type="button" onClick={() => shiftYear(-1)} aria-label="上一年">
                <ChevronsLeft size={14} strokeWidth={2} />
              </button>
              <button type="button" onClick={() => shiftMonth(-1)} aria-label="上一月">
                <ChevronLeft size={14} strokeWidth={2} />
              </button>
            </div>
            <strong>{viewYear}年 {String(viewMonth).padStart(2, "0")}月</strong>
            <div className="datepicker-nav">
              <button type="button" onClick={() => shiftMonth(1)} aria-label="下一月">
                <ChevronRight size={14} strokeWidth={2} />
              </button>
              <button type="button" onClick={() => shiftYear(1)} aria-label="下一年">
                <ChevronsRight size={14} strokeWidth={2} />
              </button>
            </div>
          </div>
          <div className="datepicker-weekdays" aria-hidden="true">
            {WEEKDAYS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="datepicker-grid">
            {cells.map((cell) => {
              const selected = cell.ymd === value;
              const isToday = cell.ymd === today;
              const disabled = isOutOfRange(cell.ymd);
              return (
                <button
                  key={cell.ymd}
                  type="button"
                  disabled={disabled}
                  className={[
                    "datepicker-day",
                    !cell.inMonth ? "datepicker-day-outside" : "",
                    isToday ? "datepicker-day-today" : "",
                    selected ? "datepicker-day-selected" : "",
                    disabled ? "datepicker-day-disabled" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  aria-pressed={selected}
                  onClick={() => {
                    if (disabled) return;
                    onChange(cell.ymd);
                    setOpen(false);
                  }}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>
          <div className="datepicker-foot">
            <button
              type="button"
              className="datepicker-foot-btn"
              disabled={todayDisabled}
              onClick={() => {
                if (todayDisabled) return;
                onChange(today);
                setOpen(false);
              }}
            >
              今天
            </button>
            {!required && (
              <button
                type="button"
                className="datepicker-foot-btn datepicker-foot-muted"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
              >
                清空
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
