import { useState, type ReactNode } from "react";
import { X } from "lucide-react";
import * as Dialog from "./dialog";
import { Skeleton } from "./primitives";

export function DialogFrame({
  title,
  subtitle,
  onClose,
  children,
  drawer = false,
  drawerSummary,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  drawer?: boolean;
  drawerSummary?: ReactNode;
  wide?: boolean;
}) {
  const [open, setOpen] = useState(true);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className={drawer ? "drawer-overlay" : "overlay"} />
        <Dialog.Content
          className={drawer ? "drawer" : `modal ${wide ? "modal-wide" : ""}`}
          onCloseAutoFocus={() => {
            if (!open) onClose();
          }}
          {...(!subtitle ? { "aria-describedby": undefined } : {})}
        >
          <header className={drawer ? "drawer-header" : undefined}>
            <div className={drawer ? "drawer-top" : "modal-head"}>
              <div>
                <Dialog.Title asChild>
                  <h2>{title}</h2>
                </Dialog.Title>
                {subtitle && (
                  <Dialog.Description asChild>
                    <p>{subtitle}</p>
                  </Dialog.Description>
                )}
              </div>
              <Dialog.Close asChild>
                <button
                  className="icon-button dialog-close"
                  aria-label={drawer ? "关闭详情" : "关闭"}
                >
                  <X size={18} strokeWidth={1.75} />
                </button>
              </Dialog.Close>
            </div>
            {drawerSummary}
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Modal({
  title,
  subtitle,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <DialogFrame
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      wide={wide}
    >
      {children}
    </DialogFrame>
  );
}

export function DialogLoading({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="正在加载…" onClose={onClose}>
      <div className="form-body"><Skeleton width="100%" height={36} /></div>
    </Modal>
  );
}
