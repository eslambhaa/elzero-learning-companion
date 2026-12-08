import type { ReactNode } from 'react';

export { AppIcon, hasFilledIcon, type AppIconName } from './app-icon.js';
export {
  Banner,
  Button,
  Card,
  CourseBadge,
  IconButton,
  ProgressBar,
  ProgressRing,
  StatusBadge,
  type ButtonVariant,
  type StatusTone,
} from './primitives.js';
export { Confetti } from './confetti.js';
export { Mascot } from './mascot.js';
export { ModalDialog, SegmentedTabs, Switch } from './interactive.js';

export function Heading({ children }: { children: ReactNode }) {
  return <h1>{children}</h1>;
}
