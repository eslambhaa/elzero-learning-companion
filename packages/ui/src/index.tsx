import type { ComponentPropsWithRef, HTMLAttributes, ReactNode } from 'react';

export function Heading({ children }: { children: ReactNode }) {
  return <h1>{children}</h1>;
}

export function Button(props: ComponentPropsWithRef<'button'>) {
  return <button type="button" {...props} />;
}

export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={['ui-card', className].filter(Boolean).join(' ')}
      {...props}
    />
  );
}
