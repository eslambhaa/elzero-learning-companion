import { PromptText } from '../_placement-practical/practical-blocks';
import { readBrief } from './project-files';

/** The project's text: what the client needs, then its numbered steps, part
 *  by part. Everything stays text, never markup. */
export function ProjectBrief({
  text,
  lang,
  dir,
}: {
  text: string;
  lang?: string;
  dir: 'ltr' | 'rtl' | 'auto';
}) {
  return (
    <div className="project-brief" lang={lang} dir={dir}>
      {readBrief(text).map((block, i) =>
        block.kind === 'text' ? (
          <p key={i} className={i === 0 ? 'project-brief-title' : undefined}>
            <PromptText text={block.text} />
          </p>
        ) : (
          <details key={i} open>
            <summary>
              <bdi>{block.title}</bdi>
            </summary>
            <ol start={block.first}>
              {block.steps.map((step, k) => (
                <li key={k}>
                  <PromptText text={step} />
                </li>
              ))}
            </ol>
          </details>
        ),
      )}
    </div>
  );
}
