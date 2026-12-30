'use client';
import {
  useEffect,
  useId,
  useState,
  useTransition,
  type FormEvent,
} from 'react';
import { useRouter, unstable_rethrow } from 'next/navigation';
import { Button, Card } from '@elzero/ui';
import {
  PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH,
  type PlacementPracticalResponse,
} from '@elzero/shared';
import { browserStorage } from '../code-editor';
import type { Locale } from '../preferences';
import { ProjectBrief } from '../_placement-project/project-brief';
import { projectText } from '../_placement-project/project-copy';
import {
  projectFiles,
  projectReady,
} from '../_placement-project/project-files';
import { ProjectWorkbench } from '../_placement-project/project-workbench';
import { PracticalWaiting, PromptText } from './practical-blocks';
import {
  countNumber,
  inLanguage,
  practicalText,
  type PracticalSubmitState,
} from './practical-copy';
import {
  readPracticalDraft,
  removePracticalDraft,
  writePracticalDraft,
} from './practical-draft';

type Question = PlacementPracticalResponse['questions'][number];

/** The bound server action: the attempt id is already applied. */
export type PracticalSubmit = (
  answers: { questionKey: string; text: string }[],
) => Promise<PracticalSubmitState>;

/** The send outcome line, the content of the form's live region. */
export function PracticalOutcome({
  locale,
  state,
}: {
  locale: Locale;
  state: PracticalSubmitState;
}) {
  if (state.status !== 'error') return null;
  return <>{practicalText[locale].outcomes[state.error]}</>;
}

// The practical answers (issue 117, part 117b): one card per task, the prompt as text,
// a labelled plain-text box and one Send for all of them. Send stays
// disabled until every answer has text and while a send runs. Every error
// keeps what was typed (the boxes are controlled, and router.refresh()
// keeps client state), and the browser keeps it between visits until it is
// sent (practical-draft.ts); a sent form shows the waiting card and reloads the
// page, which then reads the stored state.
export function PracticalForm({
  locale,
  attemptId,
  questions,
  submit,
}: {
  locale: Locale;
  attemptId: string;
  questions: Question[];
  submit: PracticalSubmit;
}) {
  const t = practicalText[locale];
  const id = useId();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(questions.map((q) => [q.questionKey, ''])),
  );
  const [state, setState] = useState<PracticalSubmitState>({
    status: 'idle',
  });
  const [kept, setKept] = useState(true);
  // The server cannot read this browser, so the kept text comes after the
  // first render, into boxes nobody has typed in yet.
  useEffect(() => {
    const draft = readPracticalDraft(browserStorage(), attemptId, questions);
    setAnswers((current) =>
      Object.fromEntries(
        Object.entries(current).map(([key, text]) => [
          key,
          text || (draft[key] ?? ''),
        ]),
      ),
    );
    // Only on arrival: a later refresh must not bring old text back.
  }, [attemptId]);
  const type = (questionKey: string, text: string) => {
    const next = { ...answers, [questionKey]: text };
    setAnswers(next);
    setKept(writePracticalDraft(browserStorage(), attemptId, next));
  };
  const n = questions.length;
  const complete = questions.every((q) => {
    const names = projectFiles(q.prompt);
    const text = answers[q.questionKey] ?? '';
    return names ? projectReady(names, text) : text.trim() !== '';
  });
  const allProjects = questions.every((q) => projectFiles(q.prompt));
  const max = countNumber(locale, PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH);

  if (state.status === 'sent') return <PracticalWaiting locale={locale} />;

  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || !complete) return;
    const body = questions.map((q) => ({
      questionKey: q.questionKey,
      text: answers[q.questionKey] ?? '',
    }));
    startTransition(async () => {
      let result: PracticalSubmitState;
      try {
        result = await submit(body);
      } catch (error) {
        unstable_rethrow(error);
        result = { status: 'error', error: 'unavailable' };
      }
      setState(result);
      // Sent, or already sent or decided elsewhere: show the stored state.
      if (
        result.status === 'sent' ||
        (result.status === 'error' && result.error === 'notOpen')
      ) {
        removePracticalDraft(browserStorage(), attemptId);
        router.refresh();
      }
    });
  };

  const titleId = `${id}-title`;
  const hintId = `${id}-hint`;
  return (
    <section className="placement-practical-part" aria-labelledby={titleId}>
      <h2 id={titleId}>{t.title}</h2>
      <p>{allProjects ? projectText[locale].intro : t.intro}</p>
      <form className="placement-practical-form" onSubmit={send} noValidate>
        <ol className="placement-practical-tasks">
          {questions.map((question, i) => {
            const headingId = `${id}-h${i}`;
            const promptId = `${id}-p${i}`;
            const fieldId = `${id}-a${i}`;
            const countId = `${id}-c${i}`;
            const value = answers[question.questionKey] ?? '';
            const number = countNumber(locale, i + 1);
            const shown = inLanguage(
              locale,
              question.prompt,
              question.promptEn,
            );
            const names = projectFiles(question.prompt);
            if (names)
              return (
                <li key={question.questionKey}>
                  <Card
                    className="habits-card placement-practical-task placement-project"
                    aria-labelledby={headingId}
                  >
                    <h3 id={headingId}>{t.project}</h3>
                    <ProjectBrief
                      text={shown.text}
                      lang={shown.lang}
                      dir={shown.dir}
                    />
                    <ProjectWorkbench
                      locale={locale}
                      names={names}
                      answer={value}
                      onAnswer={(text) => type(question.questionKey, text)}
                    />
                  </Card>
                </li>
              );
            return (
              <li key={question.questionKey}>
                <Card
                  className="habits-card placement-practical-task"
                  aria-labelledby={headingId}
                >
                  <h3 id={headingId}>
                    {t.questionOf[0]}
                    <bdi>{number}</bdi>
                    {t.questionOf[1]}
                    <bdi>{countNumber(locale, n)}</bdi>
                  </h3>
                  <p
                    id={promptId}
                    className="placement-practical-prompt"
                    lang={shown.lang}
                    dir={shown.dir}
                  >
                    <PromptText text={shown.text} />
                  </p>
                  <label
                    className="placement-practical-label"
                    htmlFor={fieldId}
                  >
                    {t.answerLabel(number)}
                  </label>
                  <textarea
                    id={fieldId}
                    className="placement-practical-answer"
                    name={`practical.${question.questionKey}`}
                    dir="auto"
                    rows={10}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    maxLength={PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH}
                    value={value}
                    onChange={(event) =>
                      type(question.questionKey, event.target.value)
                    }
                    aria-describedby={`${promptId} ${countId}`}
                  />
                  <p
                    id={countId}
                    className="placement-muted placement-practical-count"
                    aria-live="polite"
                    aria-atomic="true"
                  >
                    <bdi>{t.count(countNumber(locale, value.length), max)}</bdi>
                  </p>
                </Card>
              </li>
            );
          })}
        </ol>
        <p
          className={
            state.status === 'error'
              ? 'placement-outcome placement-error'
              : 'placement-outcome'
          }
          role="status"
          aria-live="polite"
        >
          <PracticalOutcome locale={locale} state={state} />
        </p>
        <div className="placement-practical-actions">
          <Button
            type="submit"
            className="placement-practical-send"
            disabled={!complete || pending}
            aria-busy={pending || undefined}
            aria-describedby={hintId}
          >
            {pending ? t.sending : t.send}
          </Button>
          <p id={hintId} className="placement-muted">
            {t.sendHint}
          </p>
          <p className="placement-muted" aria-live="polite">
            {kept ? t.kept : t.notKept}
          </p>
        </div>
      </form>
    </section>
  );
}
