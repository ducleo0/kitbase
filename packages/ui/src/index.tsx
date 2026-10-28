import {
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';

export function Button({
  className = '',
  tone = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: '' | 'primary' | 'danger' | 'ghost';
}) {
  return (
    <button type="button" className={`btn ${tone} ${className}`} {...props} />
  );
}
export function Input({
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`input ${className}`} {...props} />;
}
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth">
      <div className="brand">
        kitbase
        <span aria-hidden="true" />
      </div>
      <div className="auth-card">{children}</div>
    </main>
  );
}
export function Dialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id="dialog-title" className="sheet-title">
        {title}
      </h2>
      {children}
    </dialog>
  );
}

export function Menu({
  children,
  onClose,
  label,
}: {
  children: ReactNode;
  label: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const trigger =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const dialog = ref.current;
    dialog?.showModal();
    dialog
      ?.querySelector<HTMLButtonElement>(
        '[role="menuitem"], [role="menuitemradio"]',
      )
      ?.focus();
    return () => {
      dialog?.close();
      trigger?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="account-menu"
      aria-label={label}
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        const items = [
          ...(ref.current?.querySelectorAll<HTMLButtonElement>(
            '[role="menuitem"], [role="menuitemradio"]',
          ) ?? []),
        ];
        const index = items.findIndex(
          (item) => item === document.activeElement,
        );
        let next: number | undefined;
        if (event.key === 'ArrowDown') next = (index + 1) % items.length;
        if (event.key === 'ArrowUp')
          next = (index - 1 + items.length) % items.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = items.length - 1;
        if (event.key === 'Tab') onClose();
        if (next !== undefined) {
          event.preventDefault();
          items[next]?.focus();
        }
      }}
    >
      <div role="menu" aria-label={label}>
        {children}
      </div>
    </dialog>
  );
}

export function AccountIcon({ all = false }: { all?: boolean }) {
  return (
    <svg
      className="action-icon"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {all ? (
        <>
          <rect x="2" y="3" width="15" height="12" rx="2" />
          <path d="M4 19h8m-4-4v4" />
          <rect x="16" y="10" width="6" height="11" rx="1" />
        </>
      ) : (
        <>
          <path d="M9 4H4v16h5m5-12 4 4-4 4m-6-4h12" />
        </>
      )}
    </svg>
  );
}

export function StateIcon({
  kind = 'mail',
}: {
  kind?: 'mail' | 'link' | 'lock';
}) {
  return (
    <span className="state-icon" aria-hidden="true">
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {kind === 'mail' ? (
          <>
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="m3 6 9 7 9-7" />
          </>
        ) : kind === 'lock' ? (
          <>
            <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </>
        ) : (
          <>
            <path d="m10 13 4-4M8 16l-1 1a4 4 0 0 1-6-6l3-3m12 0 1-1a4 4 0 0 1 6 6l-3 3M3 3l18 18" />
          </>
        )}
      </svg>
    </span>
  );
}

// Icons from the approved C01 B2/B3 screens.
export function WorkspaceIcon({
  kind = 'apps',
}: {
  kind?: 'apps' | 'down' | 'check' | 'plus' | 'shield';
}) {
  return (
    <svg
      className="action-icon"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === 'apps' ? (
        <>
          <rect width="7" height="7" x="3" y="3" rx="1" />
          <rect width="7" height="7" x="14" y="3" rx="1" />
          <rect width="7" height="7" x="14" y="14" rx="1" />
          <rect width="7" height="7" x="3" y="14" rx="1" />
        </>
      ) : kind === 'down' ? (
        <path d="m6 9 6 6 6-6" />
      ) : kind === 'check' ? (
        <path d="M20 6 9 17l-5-5" />
      ) : kind === 'shield' ? (
        <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      ) : (
        <>
          <path d="M5 12h14" />
          <path d="M12 5v14" />
        </>
      )}
    </svg>
  );
}

// Icons from the approved C03 L1/L2 journal screens (C03-demo.html).
export function HistoryIcon({
  kind,
}: {
  kind: 'applied' | 'alert' | 'undo' | 'next';
}) {
  return (
    <svg
      className="history-icon-glyph"
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === 'applied' ? (
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="m9 12 2 2 4-4" />
        </>
      ) : kind === 'alert' ? (
        <>
          <circle cx="12" cy="12" r="10" />
          <line x1="12" x2="12" y1="8" y2="12" />
          <line x1="12" x2="12.01" y1="16" y2="16" />
        </>
      ) : kind === 'undo' ? (
        <>
          <path d="M8 3 4 7l4 4" />
          <path d="M4 7h16" />
          <path d="m16 21 4-4-4-4" />
          <path d="M20 17H4" />
        </>
      ) : (
        <path d="m9 18 6-6-6-6" />
      )}
    </svg>
  );
}
