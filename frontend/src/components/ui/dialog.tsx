import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { createPortal } from "react-dom";

// Project-local shadcn-style primitives, based on Radix Dialog.
export const Root = DialogPrimitive.Root;
export const Trigger = DialogPrimitive.Trigger;
export const Close = DialogPrimitive.Close;

export function Portal({ children }: { children: React.ReactNode }) {
  return createPortal(children, document.body);
}

export const Overlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className = "", ...props }, ref) => (
  <DialogPrimitive.Overlay ref={ref} className={className} {...props} />
));
Overlay.displayName = DialogPrimitive.Overlay.displayName;

export const Content = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className = "", ...props }, ref) => (
  <DialogPrimitive.Content ref={ref} className={className} {...props} />
));
Content.displayName = DialogPrimitive.Content.displayName;

export const Title = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>((props, ref) => <DialogPrimitive.Title ref={ref} {...props} />);
Title.displayName = DialogPrimitive.Title.displayName;

export const Description = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>((props, ref) => <DialogPrimitive.Description ref={ref} {...props} />);
Description.displayName = DialogPrimitive.Description.displayName;
