import type { ReactNode } from "react";
import { CheckIcon, ErrorIcon, InfoIcon, WarningIcon } from "./icons";

type Tone = "success" | "warning" | "error" | "info";
const toneIcon = { success: CheckIcon, warning: WarningIcon, error: ErrorIcon, info: InfoIcon } as const;

/** Inline message: icon and title in the status colour, body in text-primary, on the subtle ground. */
export function Alert({ tone, title, children }: { tone: Tone; title: string; children?: ReactNode }) {
  const Icon = toneIcon[tone];
  return (
    <div className={`pw-alert pw-alert--${tone}`} role={tone === "error" ? "alert" : "status"}>
      <Icon />
      <div>
        <h5>{title}</h5>
        {children && <div className="body-sm text-ink [&_p]:m-0">{children}</div>}
      </div>
    </div>
  );
}

/** Field-level error with an icon: says how to fix it. */
export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p className="pw-error-text" role="alert">
      <ErrorIcon className="size-4" />
      {children}
    </p>
  );
}

/** The moving tacking stitch that replaces a spinner inside buttons. */
export const Loader = () => <span className="pw-loader" aria-hidden="true" />;

/** Adire-dot circle with a stitched square: the pattern piece waiting to be cut. */
export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <section className="mx-auto flex max-w-md flex-col items-center gap-3.5 py-4 text-center">
      <div aria-hidden="true" className="relative size-33 overflow-hidden rounded-full">
        <div className="pw-adire absolute inset-0 opacity-50" />
        <div className="absolute inset-[34px] rounded-md border-2 border-dashed border-accent bg-page" />
      </div>
      <h2 className="h2">{title}</h2>
      <p className="body text-muted">{body}</p>
      {action}
    </section>
  );
}

