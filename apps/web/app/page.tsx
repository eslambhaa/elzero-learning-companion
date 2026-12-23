import Link from 'next/link';
import inventory from '../../../content/front-end-development.inventory.json';
import { pageMetadata } from './page-content';
import { CourseIcon } from './course-icon';
import {
  extraCourseNames,
  mainCourseNames,
  orderedCourses,
} from './public-courses';
import { getPreferences } from './server-preferences';
import { getSignedIn } from './supabase-server';

export async function generateMetadata() {
  return pageMetadata('welcome');
}
export default async function Home() {
  const { locale } = await getPreferences();
  const signedIn = await getSignedIn();
  const ar = locale === 'ar';
  const main = orderedCourses(inventory.courses, mainCourseNames);
  const extra = orderedCourses(inventory.courses, extraCourseNames);
  return (
    <div className="welcome-page">
      <section className="welcome-hero">
        <div>
          <span className="eyebrow">
            {ar
              ? 'مسار Front-End · 8 كورسات · المصدر: نوفمبر 2026'
              : 'Front-End · 8 courses · Source: November 2026'}
          </span>
          <h1>
            {ar
              ? 'رتّب رحلة تعلّمك مع أكاديمية الزيرو'
              : 'Plan your learning journey with Elzero Web School'}
          </h1>
          <p>
            {ar
              ? 'ابدأ من خارطة أكاديمية الزيرو، واختر أهدافًا تناسب وقتك.'
              : 'Start with the Elzero roadmap and choose goals that fit your time.'}
          </p>
          <div className="actions">
            <Link
              className="button"
              href={signedIn ? '/dashboard' : '/onboarding'}
            >
              <span
                className="design-icon design-icon-start"
                aria-hidden="true"
              />
              {signedIn
                ? ar
                  ? 'لوحة المتابعة'
                  : 'Dashboard'
                : ar
                  ? 'ابدأ الإعداد'
                  : 'Start setup'}
            </Link>
            <a className="guest-link" href="#courses">
              <span
                className="design-icon design-icon-browse"
                aria-hidden="true"
              />
              {ar ? 'استعرض ملخص الكورسات' : 'Explore the course preview'}
            </a>
          </div>
          <p className="public-note hero-note">
            <span className="design-icon design-icon-note" aria-hidden="true" />
            {ar
              ? 'رفيق مستقل غير تابع لأكاديمية الزيرو.'
              : 'An independent companion, not affiliated with Elzero Web School.'}
          </p>
        </div>
        <section
          id="courses"
          className="course-preview"
          aria-labelledby="course-heading"
        >
          <div className="preview-heading">
            <h2 id="course-heading">
              {ar ? 'كورسات المسار الأساسي (Main)' : 'Main course preview'}
            </h2>
            <span>{ar ? 'لقطة المصدر' : 'Source snapshot'}</span>
          </div>
          <p>
            {ar
              ? 'المصدر: أكاديمية الزيرو، 21 نوفمبر 2026.'
              : 'Source: Elzero Web School, November 21, 2026.'}
          </p>
          <ol className="course-list">
            {main.map((course) => {
              const name = course.titleEn;
              return (
                <li key={name} data-course={name}>
                  <span className="course-icon" aria-hidden="true">
                    <CourseIcon name={name} />
                  </span>
                  <div>
                    <strong>
                      <bdi>{name}</bdi>
                    </strong>
                    <small>
                      {course.lessonCount} {ar ? 'درس' : 'lessons'} ·{' '}
                      {course.assignmentCount}{' '}
                      {ar ? 'تكليف بحسب المصدر' : 'source-stated assignments'}
                    </small>
                  </div>
                </li>
              );
            })}
          </ol>
          <h3>{ar ? 'كورسات إضافية' : 'Extra courses'}</h3>
          <div className="extra-courses">
            {extra.map(({ titleEn: name }) => (
              <span key={name}>
                <span className="course-icon" aria-hidden="true">
                  <CourseIcon name={name} />
                </span>
                <bdi>{name}</bdi>
              </span>
            ))}
          </div>
          <a href={inventory.roadmap.url}>
            {ar
              ? 'المسار الأصلي لدى أكاديمية الزيرو'
              : 'Official Elzero roadmap'}
          </a>
        </section>
      </section>
      <section
        className="public-stats"
        aria-label={ar ? 'ملخص المصدر' : 'Source summary'}
      >
        <div>
          <strong>8</strong>
          {ar ? 'كورسات' : 'courses'}
        </div>
        <div>
          <strong>{inventory.snapshot.lessonCount}</strong>
          {ar ? 'درس' : 'lessons'}
        </div>
        <div>
          <strong>461</strong>
          {ar ? 'تكليف بحسب المصدر' : 'source-stated assignments'}
        </div>
        <div>
          <strong>2026-11-21</strong>
          {ar ? 'تاريخ المصدر' : 'source date'}
        </div>
      </section>
      <p className="public-note">
        {ar
          ? 'الأرقام من المصدر ولا تعني أن الرفيق يغطي كل التكليفات.'
          : 'Source totals do not imply that the companion covers every assignment.'}
      </p>
      <section
        className="public-features"
        aria-label={ar ? 'عن الرفيق' : 'About the companion'}
      >
        {(ar
          ? [
              ['خطتك الخاصة', 'اختر أهدافك اليومية بما يناسبك.'],
              ['ابدأ بالأساسيات', 'تصفح ترتيب كورسات المسار.'],
              ['إعدادات خاصة', 'احفظ تفضيلاتك في حسابك.'],
            ]
          : [
              ['Your own plan', 'Choose daily goals that fit your time.'],
              ['Start with the basics', 'Explore the course order.'],
              ['Private preferences', 'Save your settings to your account.'],
            ]
        ).map(([title, description], index) => (
          <article key={title}>
            <span className="feature-symbol">
              <img
                src={`/design/${['welcome-plan', 'welcome-book', 'welcome-privacy'][index]}.svg`}
                alt=""
                width="20"
                height="20"
              />
            </span>
            <h2>{title}</h2>
            <p>{description}</p>
          </article>
        ))}
      </section>
      <section className="public-cta">
        <div>
          <h2>
            {ar ? 'جاهز تبدأ بخطة واضحة؟' : 'Ready to start with a clear plan?'}
          </h2>
          <p>
            {ar
              ? 'اضبط أهدافك اليومية واستعرض كورسات المسار.'
              : 'Set your daily goals and explore the courses.'}
          </p>
        </div>
        <Link className="button" href={signedIn ? '/roadmap' : '/onboarding'}>
          {ar ? 'ابدأ الآن' : 'Get started'}
        </Link>
      </section>
    </div>
  );
}
