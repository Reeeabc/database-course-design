import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { ChevronDown, ClipboardList } from "lucide-react";
import { auditLabel, type AuditStatus } from "../../api";

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
}) {
  return <button className={`button button-${variant} ${className}`} {...props} />;
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} />;
}

export function Select({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="select-wrap">
      <select {...props}>{children}</select>
      <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
    </span>
  );
}

export function Field({ label, children, hint, wide }: {
  label: string;
  children: ReactNode;
  hint?: string;
  wide?: boolean;
}) {
  return (
    <label className={`field${wide ? " field-wide" : ""}`}>
      <span>{label}</span>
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

export function Status({ status }: { status: AuditStatus }) {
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
        <ClipboardList size={19} strokeWidth={1.75} />
      </div>
      <strong>{title}</strong>
      <p>{description}</p>
    </div>
  );
}
