import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';

/** Link into the rule book that remembers this page, so the rule book's Back returns here. */
export function RulesLink({
  game,
  className,
  children,
}: {
  game?: string;
  className?: string;
  children: ReactNode;
}) {
  const here = useLocation();
  // Already in the rule book: keep the page we originally came from.
  const from = here.pathname.startsWith('/rules')
    ? ((here.state as { from?: string } | null)?.from ?? '/')
    : here.pathname + here.search;
  return (
    <Link to={game ? `/rules/${game}` : '/rules'} state={{ from }} className={className}>
      {children}
    </Link>
  );
}
