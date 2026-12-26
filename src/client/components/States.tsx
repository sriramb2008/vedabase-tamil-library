import type { ReactNode } from 'react';

export function LoadingState({ label = 'ஏற்றுகிறது…' }: { label?: string }) {
  return (
    <div className="state-block" role="status" aria-live="polite" aria-busy="true">
      <p className="state-block__title">{label}</p>
    </div>
  );
}

export function Notice({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'warning' | 'error' | 'success';
  children: ReactNode;
}) {
  const role = tone === 'error' ? 'alert' : 'status';
  return (
    <div className={`notice notice--${tone}`} role={role}>
      {children}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="state-block state-block--empty">
      <p className="state-block__title">{title}</p>
      {children ? <div className="state-block__body">{children}</div> : null}
    </div>
  );
}
