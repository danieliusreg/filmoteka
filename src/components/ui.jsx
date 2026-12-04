import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { useApp } from "../state/AppContext.jsx";

export function Button({ variant = "secondary", size, icon: Icon, children, className = "", ...rest }) {
  return (
    <button type="button" className={`btn btn--${variant} ${size ? `btn--${size}` : ""} ${className}`} {...rest}>
      {Icon ? <Icon size={16} strokeWidth={1.75} aria-hidden="true" /> : null}
      {children ? <span>{children}</span> : null}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className = "", ...rest }) {
  return (
    <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>
      <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

/** Native <dialog>: focus trap, Escape and backdrop come from the browser. */
export function Dialog({ title, onClose, children, footer, size = "md", labelledBy }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) {
      d.showModal();
      // Move focus to the first field marked with data-autofocus (if any).
      d.querySelector("[data-autofocus]")?.focus();
    }
    const onCancel = (e) => {
      e.preventDefault();
      onClose();
    };
    d?.addEventListener("cancel", onCancel);
    return () => d?.removeEventListener("cancel", onCancel);
  }, [onClose]);
  const { t } = useApp();
  return (
    <dialog
      ref={ref}
      className={`dialog dialog--${size}`}
      aria-labelledby={labelledBy || "dialog-title"}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="dialog__inner">
        <header className="dialog__header">
          <h2 id={labelledBy || "dialog-title"} className="dialog__title">
            {title}
          </h2>
          <IconButton icon={X} label={t("common.close")} onClick={onClose} />
        </header>
        <div className="dialog__body">{children}</div>
        {footer ? <footer className="dialog__footer">{footer}</footer> : null}
      </div>
    </dialog>
  );
}

export function ConfirmDialog({ title, message, confirmLabel, danger = true, onConfirm, onCancel, children, confirmDisabled }) {
  const { t } = useApp();
  return (
    <Dialog
      title={title}
      onClose={onCancel}
      size="sm"
      labelledBy="confirm-title"
      footer={
        <>
          <Button onClick={onCancel}>{t("common.cancel")}</Button>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} disabled={confirmDisabled} data-testid="confirm">
            {confirmLabel}
          </Button>
        </>
      }
    >
      {message ? <p className="muted">{message}</p> : null}
      {children}
    </Dialog>
  );
}

export function Segmented({ value, options, onChange, label }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={`segmented__item ${value === o.value ? "is-active" : ""}`}
          onClick={() => onChange(o.value)}
        >
          {o.icon ? <o.icon size={15} strokeWidth={1.75} aria-hidden="true" /> : null}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, text, actions }) {
  return (
    <div className="empty">
      {Icon ? (
        <div className="empty__icon">
          <Icon size={28} strokeWidth={1.5} aria-hidden="true" />
        </div>
      ) : null}
      <h2 className="empty__title">{title}</h2>
      {text ? <p className="empty__text">{text}</p> : null}
      {actions ? <div className="empty__actions">{actions}</div> : null}
    </div>
  );
}

export function ProgressBar({ value, max, label }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <div className="progress__fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <header className="page-header">
      <div>
        <h1 className="page-title">{title}</h1>
        {subtitle ? <p className="page-subtitle">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-header__actions">{actions}</div> : null}
    </header>
  );
}

export function Toasts() {
  const { toasts, dismissToast, t } = useApp();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((x) => (
        <div key={x.id} className={`toast toast--${x.tone}`}>
          <span>{x.message}</span>
          <IconButton icon={X} label={t("common.close")} onClick={() => dismissToast(x.id)} />
        </div>
      ))}
    </div>
  );
}

/** Triggers a browser download of a text file. */
export function downloadText(filename, text, type = "text/csv;charset=utf-8") {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const today = () => new Date().toISOString().slice(0, 10);
