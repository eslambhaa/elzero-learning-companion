import { createElement, useId, type ReactNode } from 'react';
import { readPicture, type PictureNode } from './picture';

const element = (node: PictureNode, key: number): ReactNode =>
  createElement(
    node.tag,
    { key, ...node.attrs },
    node.text ?? node.children?.map(element),
  );

/** A picture in a question or a choice (picture.ts). It shows how a page looks
 *  in a browser, so it keeps its own light background and left-to-right order
 *  in the dark theme and in Arabic. Its words are its name for a screen
 *  reader, and stand in for it when it cannot be drawn. */
export function PlacementPicture({
  words,
  spec,
}: {
  words: string;
  spec: string;
}) {
  // Letters and digits only, since the id is used inside url(#…).
  const id = `picture-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const picture = readPicture(spec, id);
  if (picture === null) return <>{words}</>;
  return (
    <svg
      className="placement-picture"
      viewBox={`0 0 ${picture.width} ${picture.height}`}
      width={picture.width}
      height={picture.height}
      role="img"
      aria-label={words}
      direction="ltr"
      fontFamily="Arial, 'Liberation Sans', Helvetica, sans-serif"
    >
      <rect width="100%" height="100%" fill="#ffffff" />
      {picture.nodes.map(element)}
    </svg>
  );
}
