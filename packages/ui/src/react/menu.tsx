import { ContextMenu as ContextPrimitive, DropdownMenu as DropdownPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from './cn';

const contentClass =
  'z-50 min-w-44 overflow-hidden rounded-md border border-border bg-background p-1 text-sm text-foreground shadow-md';
const itemClass =
  'relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-muted data-[variant=danger]:text-danger [&_svg]:size-4 [&_svg]:text-muted-foreground';

type ItemExtra = { variant?: 'danger'; shortcut?: string };

// ---- Dropdown ----
export const DropdownMenu = DropdownPrimitive.Root;
export const DropdownMenuTrigger = DropdownPrimitive.Trigger;

export function DropdownMenuContent({
  className,
  sideOffset = 6,
  ...props
}: ComponentProps<typeof DropdownPrimitive.Content>) {
  return (
    <DropdownPrimitive.Portal>
      <DropdownPrimitive.Content
        sideOffset={sideOffset}
        className={cn(contentClass, className)}
        {...props}
      />
    </DropdownPrimitive.Portal>
  );
}

export function DropdownMenuItem({
  className,
  variant,
  shortcut,
  children,
  ...props
}: ComponentProps<typeof DropdownPrimitive.Item> & ItemExtra) {
  return (
    <DropdownPrimitive.Item data-variant={variant} className={cn(itemClass, className)} {...props}>
      {/* Tanpa shortcut, kirim children apa adanya: `asChild` butuh tepat satu elemen anak. */}
      {shortcut ? (
        <>
          {children}
          <Shortcut>{shortcut}</Shortcut>
        </>
      ) : (
        children
      )}
    </DropdownPrimitive.Item>
  );
}

export function DropdownMenuLabel({
  className,
  ...props
}: ComponentProps<typeof DropdownPrimitive.Label>) {
  return (
    <DropdownPrimitive.Label
      className={cn('px-2 py-1.5 text-xs text-muted-foreground', className)}
      {...props}
    />
  );
}

export function DropdownMenuSeparator(props: ComponentProps<typeof DropdownPrimitive.Separator>) {
  return <DropdownPrimitive.Separator className="my-1 h-px bg-border" {...props} />;
}

// ---- Context menu ----
export const ContextMenu = ContextPrimitive.Root;
export const ContextMenuTrigger = ContextPrimitive.Trigger;

export function ContextMenuContent({
  className,
  ...props
}: ComponentProps<typeof ContextPrimitive.Content>) {
  return (
    <ContextPrimitive.Portal>
      <ContextPrimitive.Content className={cn(contentClass, className)} {...props} />
    </ContextPrimitive.Portal>
  );
}

export function ContextMenuItem({
  className,
  variant,
  shortcut,
  children,
  ...props
}: ComponentProps<typeof ContextPrimitive.Item> & ItemExtra) {
  return (
    <ContextPrimitive.Item data-variant={variant} className={cn(itemClass, className)} {...props}>
      {/* Sama dengan DropdownMenuItem: `asChild` butuh tepat satu elemen anak. */}
      {shortcut ? (
        <>
          {children}
          <Shortcut>{shortcut}</Shortcut>
        </>
      ) : (
        children
      )}
    </ContextPrimitive.Item>
  );
}

export function ContextMenuSeparator(props: ComponentProps<typeof ContextPrimitive.Separator>) {
  return <ContextPrimitive.Separator className="my-1 h-px bg-border" {...props} />;
}

function Shortcut({ children }: { children: string }) {
  return <span className="ml-auto pl-4 font-mono text-xs text-muted-foreground">{children}</span>;
}
