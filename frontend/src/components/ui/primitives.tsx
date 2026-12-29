import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { ChevronDown, ClipboardList } from "lucide-react";
import { auditLabel, type AuditStatus } from "../../api";

export function Button({
  variant = "primary",
  size = "default",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "default" | "sm";
}) {
  return (
    <button
      className={`button button-${variant} ${size === "sm" ? "button-sm" : ""} ${className}`}
      {...props}
    />
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} />;
}

export function Select({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="select-wrap">
      <select {...props}>{children}</select>
      <ChevronDown size={14} strokeWidth={1.85} aria-hidden="true" />
    </span>
  );
}

export function Field({ label, children, hint, wide, required }: {
  label: string;
  children: ReactNode;
  hint?: string;
  wide?: boolean;
  required?: boolean;
}) {
  return (
    <label className={`field${wide ? " field-wide" : ""}`}>
      <span>{label}{required && <span className="field-required"> *</span>}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <section className={`surface ${className}`}>{children}</section>;
}

export function Badge({ children }: { children: ReactNode }) {
  return <span className="level-pill">{children}</span>;
}

export function Status({
  status,
  emptyAsDash = false,
}: {
  status: AuditStatus;
  emptyAsDash?: boolean;
}) {
  if (status === "none" && emptyAsDash) {
    return <span className="empty-value" title="未申请经费审计">—</span>;
  }
  return (
    <span className={`status status-${status}`}>
      <span className="status-dot" aria-hidden="true" />
      {auditLabel[status]}
    </span>
  );
}

export function ErrorNotice({ children }: { children: ReactNode }) {
  return <div className="error-notice" role="alert">{children}</div>;
}

export function Empty({ title, description }: { title: string; description: string }) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden="true">
        <ClipboardList size={20} strokeWidth={1.75} />
      </div>
      <strong>{title}</strong>
      <p>{description}</p>
    </div>
  );
}

export function Skeleton({
  width,
  height = 14,
  radius = 8,
  className = "",
}: {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  className?: string;
}) {
  return (
    <span
      className={`skeleton ${className}`}
      aria-hidden="true"
      style={{
        width: typeof width === "number" ? `${width}px` : width,
        height: typeof height === "number" ? `${height}px` : height,
        borderRadius: typeof radius === "number" ? `${radius}px` : radius,
      }}
    />
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="skeleton-list" role="status" aria-label="正在加载数据">
      {Array.from({ length: rows }, (_, index) => (
        <div className="skeleton-row" key={index}>
          <div className="skeleton-row-main">
            <Skeleton width={index % 2 === 0 ? "58%" : "46%"} height={15} />
            <Skeleton width={112} height={11} />
          </div>
          <Skeleton width={88} height={14} className="skeleton-hide-sm" />
          <Skeleton width={68} height={22} radius={999} className="skeleton-hide-sm" />
          <Skeleton width={76} height={14} />
          <Skeleton width={64} height={24} radius={999} />
        </div>
      ))}
    </div>
  );
}

export const detailValue = (value: string | number | null | undefined) =>
  value === null || value === undefined || value === "" ? <span className="empty-value">—</span> : value;
