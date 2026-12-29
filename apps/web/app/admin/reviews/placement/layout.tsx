import type { ReactNode } from 'react';
// The code editor of the assignments and the look of a placement project,
// kept apart from the guarded shared stylesheet.
import '../../../assignments/[id]/assignment-platform.css';
import '../../../_placement-project/project.css';

export default function PlacementLayout({ children }: { children: ReactNode }) {
  return children;
}
