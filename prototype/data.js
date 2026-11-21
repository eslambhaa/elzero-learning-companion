/* ==========================================================================
   Elzero Learning Companion — Bilingual Data & Domain Model (PRD v1.2)
   Exact 8-course Front-End Snapshot: 431 Lessons, 461 Assignments
   ========================================================================== */

window.ELZERO_DATA = {
  courses: [
    {
      id: 'html',
      order: 1,
      name: { ar: 'HTML', en: 'HTML' },
      subtitle: { ar: 'بناء هيكل صفحات الويب الدلالي والإتاحة', en: 'Semantic Web Structure & Accessibility' },
      classification: 'main',
      lessons: 37,
      assignments: 47,
      completedLessons: 37,
      passedAssignments: 47,
      color: 'var(--skill-html)',
      icon: '<svg class="md-icon course-icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.2 4.6a1.6 1.6 0 0 1 1.6-1.6h10.4a1.6 1.6 0 0 1 1.6 1.6l-1.1 12.8a2 2 0 0 1-1.35 1.72l-3.7 1.23a2 2 0 0 1-1.3 0l-3.7-1.23a2 2 0 0 1-1.35-1.72L5.2 4.6z"/><path d="M15.1 7.4H9.4l-.3 3.5h5.4a.8.8 0 0 1 .8.88l-.35 3.2a.9.9 0 0 1-.62.75l-2.33.72-2.33-.72a.8.8 0 0 1-.52-.63"/></svg>',
      status: 'completed_learning',
      prerequisites: [],
      hasOfficialTest: true,
      sourceLabel: 'elzero.org/category/courses/html-course',
      version: 'v1.2',
      evidence: 'learned_completed',
      groups: [
        { range: '1–5', title: { ar: 'المقدمة والبنية الأساسية', en: 'Intro & Document Structure' }, lessons: 5, assignments: 4, status: 'passed' },
        { range: '6–10', title: { ar: 'العناوين والفقرات والسمات', en: 'Headings, Paragraphs & Attributes' }, lessons: 5, assignments: 7, status: 'passed' },
        { range: '11–14', title: { ar: 'الروابط والقوائم والصور', en: 'Links, Lists & Images' }, lessons: 4, assignments: 4, status: 'passed' },
        { range: '15–18', title: { ar: 'الجداول والعناصر الدلالية', en: 'Tables & Semantic Elements' }, lessons: 4, assignments: 3, status: 'passed' },
        { range: '19–27', title: { ar: 'الوسائط والنماذج Forms', en: 'Media & Forms' }, lessons: 9, assignments: 14, status: 'passed' },
        { range: '28–37', title: { ar: 'النماذج المتقدمة والإتاحة ARIA', en: 'Advanced Forms & ARIA' }, lessons: 10, assignments: 15, status: 'passed' }
      ]
    },
    {
      id: 'css',
      order: 2,
      name: { ar: 'CSS', en: 'CSS' },
      subtitle: { ar: 'التصميم والتخطيط المتجاوب Flexbox & Grid', en: 'Styling, Responsive Layouts, Flexbox & Grid' },
      classification: 'main',
      lessons: 88,
      assignments: 99,
      completedLessons: 88,
      passedAssignments: 99,
      color: 'var(--skill-css)',
      icon: '<svg class="md-icon course-icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.2 4.6a1.6 1.6 0 0 1 1.6-1.6h10.4a1.6 1.6 0 0 1 1.6 1.6l-1.1 12.8a2 2 0 0 1-1.35 1.72l-3.7 1.23a2 2 0 0 1-1.3 0l-3.7-1.23a2 2 0 0 1-1.35-1.72L5.2 4.6z"/><path d="M9.1 7.4h5.9l-.35 3.4h-4.4"/><path d="M14.6 10.8h.4a.8.8 0 0 1 .8.88l-.35 3.2a.9.9 0 0 1-.62.75l-2.33.72-2.33-.72a.8.8 0 0 1-.52-.63"/></svg>',
      status: 'bypassed_placement',
      prerequisites: ['html'],
      hasOfficialTest: true,
      sourceLabel: 'elzero.org/category/courses/css-course',
      version: 'v1.2',
      evidence: 'platform_verified',
      placementScore: { total: 87, theory: 82, practical: 90, date: '2026-11-12' },
      groups: [
        { range: '1–4', title: { ar: 'المحددات والخلفيات', en: 'Selectors & Backgrounds' }, lessons: 4, assignments: 6, status: 'bypassed' },
        { range: '5–12', title: { ar: 'نموذج الصندوق والتمركز', en: 'Box Model & Positioning' }, lessons: 8, assignments: 12, status: 'bypassed' },
        { range: '46–53', title: { ar: 'تخطيط Flexbox', en: 'Flexbox Layout' }, lessons: 8, assignments: 6, status: 'bypassed' },
        { range: '57–64', title: { ar: 'شبكة CSS Grid', en: 'CSS Grid System' }, lessons: 8, assignments: 6, status: 'bypassed' }
      ]
    },
    {
      id: 'javascript',
      order: 3,
      name: { ar: 'JavaScript', en: 'JavaScript' },
      subtitle: { ar: 'البرمجة، DOM، Async، وES6+', en: 'Programming Fundamentals, DOM, Async & ES6+' },
      classification: 'main',
      lessons: 188,
      assignments: 169,
      completedLessons: 112,
      passedAssignments: 94,
      color: 'var(--skill-js)',
      icon: '<svg class="md-icon course-icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M11.4 9.5v6.2a2.3 2.3 0 0 1-2.3 2.3 2 2 0 0 1-1.8-1"/><path d="M19.2 11a2 2 0 0 0-2-1.5h-.9a1.9 1.9 0 0 0-1.9 1.9c0 1.1.7 1.7 2 2l1 .25c1.3.35 2 1 2 2a2 2 0 0 1-2 1.95h-1.1a2.1 2.1 0 0 1-2-1.45"/></svg>',
      status: 'in_progress',
      prerequisites: ['html', 'css'],
      hasOfficialTest: false,
      sourceLabel: 'elzero.org/category/courses/javascript-bootcamp',
      version: 'v1.2',
      evidence: 'in_progress',
      groups: [
        { range: '1–9', title: { ar: 'البداية والمتغيرات وأنواع البيانات', en: 'Intro, Variables & Data Types' }, lessons: 9, assignments: 6, status: 'passed' },
        { range: '48–56', title: { ar: 'الحلقات التكرارية Loops', en: 'Loops & Control Flow' }, lessons: 9, assignments: 7, status: 'passed' },
        { range: '86–93', title: { ar: 'التعامل مع DOM والأحداث', en: 'DOM Manipulation & Events' }, lessons: 8, assignments: 6, status: 'in_progress' },
        { range: '111–114', title: { ar: 'التخزين المحلي BOM & LocalStorage', en: 'BOM & LocalStorage' }, lessons: 4, assignments: 4, status: 'pending' },
        { range: '169–188', title: { ar: 'Promises وAsync/Await وFetch API', en: 'Promises, Async/Await & Fetch API' }, lessons: 20, assignments: 12, status: 'locked' }
      ]
    },
    {
      id: 'react',
      order: 4,
      name: { ar: 'Reactjs', en: 'Reactjs' },
      subtitle: { ar: 'بناء واجهات تفاعلية بالمكونات والحالة', en: 'Component Architecture, Hooks & State' },
      classification: 'main',
      lessons: 14,
      assignments: 8,
      completedLessons: 0,
      passedAssignments: 0,
      color: 'var(--skill-react)',
      icon: '<svg class="md-icon course-icon-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/><ellipse cx="12" cy="12" rx="9" ry="3.6"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(120 12 12)"/></svg>',
      status: 'locked',
      prerequisites: ['javascript'],
      hasOfficialTest: false,
      sourceLabel: 'elzero.org/roadmaps/front-end-development',
      version: 'v1.2',
      evidence: 'none',
      groups: [
        { range: '1–7', title: { ar: 'المكونات وJSX وProps', en: 'Components, JSX & Props' }, lessons: 7, assignments: 4, status: 'locked' },
        { range: '8–14', title: { ar: 'Hooks وإدارة الحالة', en: 'Hooks & State Management' }, lessons: 7, assignments: 4, status: 'locked' }
      ]
    },
    {
      id: 'cli',
      order: 5,
      name: { ar: 'Command Line', en: 'Command Line' },
      subtitle: { ar: 'إدارة الملفات والطرفية بكفاءة', en: 'Terminal Workflows & Shell Productivity' },
      classification: 'extra',
      lessons: 27,
      assignments: 40,
      completedLessons: 27,
      passedAssignments: 40,
      color: 'var(--skill-cli)',
      icon: '<svg class="md-icon course-icon-svg" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="4"/><line x1="3.5" y1="8.8" x2="20.5" y2="8.8"/><circle cx="6.3" cy="6.4" r=".75" fill="currentColor" stroke="none"/><circle cx="8.6" cy="6.4" r=".75" fill="currentColor" stroke="none"/><circle cx="10.9" cy="6.4" r=".75" fill="currentColor" stroke="none"/><path d="M7.5 12.2l2.5 2a.55.55 0 0 1 0 .85l-2.5 2"/><line x1="12.6" y1="16.4" x2="16.5" y2="16.4"/></svg>',
      status: 'completed_alternative',
      prerequisites: [],
      hasOfficialTest: false,
      sourceLabel: 'elzero.org/category/courses/command-line',
      version: 'v1.2',
      evidence: 'alternative_completion',
      groups: [
        { range: '1–10', title: { ar: 'التنقل وإدارة المجلدات', en: 'Navigation & File Operations' }, lessons: 10, assignments: 15, status: 'passed' },
        { range: '11–27', title: { ar: 'الأنابيب والصلاحيات والأتمتة', en: 'Pipes, Permissions & Scripting' }, lessons: 17, assignments: 25, status: 'passed' }
      ]
    },
    {
      id: 'jest',
      order: 6,
      name: { ar: 'Jest', en: 'Jest' },
      subtitle: { ar: 'اختبار الوحدات وضمان جودة الكود', en: 'Unit Testing & Code Reliability' },
      classification: 'extra',
      lessons: 20,
      assignments: 23,
      completedLessons: 0,
      passedAssignments: 0,
      color: 'var(--skill-jest)',
      icon: '<svg class="md-icon course-icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.8 5.2h6.4a.8.8 0 0 1 .76 1.05l-1.2 3.8a.6.6 0 0 1-1.08.15L12 7.8l-1.68 2.4a.6.6 0 0 1-1.08-.15l-1.2-3.8A.8.8 0 0 1 8.8 5.2z"/><circle cx="6.8" cy="12.8" r="1.4"/><circle cx="12" cy="12.2" r="1.4"/><circle cx="17.2" cy="12.8" r="1.4"/><path d="M6.4 15.6c-.4 2.2 1.2 3.8 3.6 3.8 2.8 0 4.8-1.4 7.1-2.1 1.1-.35 1.8-1.1 1.6-2.1"/></svg>',
      status: 'available',
      prerequisites: ['javascript'],
      hasOfficialTest: false,
      sourceLabel: 'elzero.org/category/courses/jest-testing-framework',
      version: 'v1.2',
      evidence: 'none',
      groups: [
        { range: '1–10', title: { ar: 'أساسيات Matchers وTest Suites', en: 'Matchers & Test Suites' }, lessons: 10, assignments: 11, status: 'pending' },
        { range: '11–20', title: { ar: 'Mocking وتغطية الاختبارات', en: 'Mocking & Coverage Reports' }, lessons: 10, assignments: 12, status: 'pending' }
      ]
    },
    {
      id: 'typescript',
      order: 7,
      name: { ar: 'TypeScript', en: 'TypeScript' },
      subtitle: { ar: 'الأنواع الثابتة وتطوير تطبيقات واسعة', en: 'Static Typing, Interfaces & Generics' },
      classification: 'extra',
      lessons: 38,
      assignments: 36,
      completedLessons: 0,
      passedAssignments: 0,
      color: 'var(--skill-ts)',
      icon: '<svg class="md-icon course-icon-svg" viewBox="0 0 24 24" aria-hidden="true"><line x1="6.8" y1="10" x2="12.6" y2="10"/><line x1="9.7" y1="10" x2="9.7" y2="18.2"/><path d="M19.4 11.4a2 2 0 0 0-2-1.4h-1a1.9 1.9 0 0 0-1.9 1.9c0 1.1.7 1.7 2 2l1 .25c1.3.35 2 1 2 2a2 2 0 0 1-2 1.95h-1.1a2.1 2.1 0 0 1-2-1.45"/></svg>',
      status: 'available',
      prerequisites: ['javascript'],
      hasOfficialTest: false,
      sourceLabel: 'elzero.org/category/courses/typescript',
      version: 'v1.2',
      evidence: 'none',
      groups: [
        { range: '1–11', title: { ar: 'التثبيت وأنواع البيانات', en: 'Setup & Type Annotations' }, lessons: 11, assignments: 10, status: 'pending' },
        { range: '12–21', title: { ar: 'Interfaces وTuples وEnums', en: 'Interfaces, Tuples & Enums' }, lessons: 10, assignments: 12, status: 'pending' },
        { range: '22–38', title: { ar: 'Classes وGenerics', en: 'Classes & Generics' }, lessons: 17, assignments: 14, status: 'pending' }
      ]
    },
    {
      id: 'sass',
      order: 8,
      name: { ar: 'SASS', en: 'SASS' },
      subtitle: { ar: 'معالجة CSS المتقدمة والمتغيرات والـ Mixins', en: 'CSS Preprocessing, Variables & Mixins' },
      classification: 'extra',
      lessons: 19,
      assignments: 39,
      completedLessons: 8,
      passedAssignments: 12,
      color: 'var(--skill-sass)',
      icon: '<svg class="md-icon course-icon-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M15.6 8.8c0-1.6-1.6-2.8-3.8-2.8-2.3 0-4 1.4-4 3.1 0 1.7 1.4 2.6 3.7 3.1 2.2.5 3.4 1.3 3.4 2.8 0 1.7-1.6 3-3.9 3-1.9 0-3.3-.8-3.7-2.1"/></svg>',
      status: 'in_progress',
      prerequisites: ['css'],
      hasOfficialTest: false,
      sourceLabel: 'elzero.org/category/courses/sass-course',
      version: 'v1.2',
      evidence: 'in_progress',
      groups: [
        { range: '1–6', title: { ar: 'التداخل Nesting والمتغيرات', en: 'Nesting & Variables' }, lessons: 6, assignments: 12, status: 'passed' },
        { range: '7–19', title: { ar: 'Mixins وLoops وFunctions', en: 'Mixins, Loops & Functions' }, lessons: 13, assignments: 27, status: 'in_progress' }
      ]
    }
  ],

  xpLedger: [
    { id: 'XP-904', date: '2026-11-20 19:15', event: { ar: 'اجتياز واجب DOM #88 (آلي)', en: 'Passed DOM Assignment #88 (Auto)' }, source: 'assignment:js-88', version: 'v1.2', amount: 20, status: 'verified' },
    { id: 'XP-903', date: '2026-11-19 22:40', event: { ar: 'تحدي الأسبوع: 3 تكليفات DOM بدون أخطاء', en: 'Weekly Challenge: 3 Clean DOM Tasks' }, source: 'challenge:wk-47', version: 'v1.2', amount: 40, status: 'verified' },
    { id: 'XP-902', date: '2026-11-18 16:05', event: { ar: 'قبول مشروع HTML/CSS الشخصي (Rubric)', en: 'Portfolio Mini-Project Accepted (Rubric)' }, source: 'project:html-final', version: 'v1.2', amount: 60, status: 'verified' },
    { id: 'XP-901', date: '2026-11-17 11:20', event: { ar: 'تصحيح قيد مكرر (عكس محاسبي)', en: 'Compensating Reversal (Audit Correction)' }, source: 'reversal:XP-899', version: 'v1.2', amount: -20, status: 'reversed' },
    { id: 'XP-898', date: '2026-11-12 18:00', event: { ar: 'اجتياز Placement مرحلة CSS (الاختبار فقط)', en: 'Passed CSS Placement (Exam Award Only)' }, source: 'placement:css-v1', version: 'v1.2', amount: 30, status: 'verified' },
    { id: 'XP-897', date: '2026-11-10 14:12', event: { ar: 'إعلان إكمال درس JS #86 (إقرار ذاتي)', en: 'Lesson JS #86 Marked Complete (Self-reported)' }, source: 'lesson:js-86', version: 'v1.2', amount: 0, status: 'zero_policy' }
  ],

  badges: [
    { id: 'b1', icon: 'flag', name: { ar: 'معلم 10% من المسار', en: '10% Track Milestone' }, desc: { ar: 'إنجاز أول 10% من Full Track', en: 'Completed first 10% of Full Track' }, earned: true, date: '2026-10-18' },
    { id: 'b2', icon: 'bolt', name: { ar: 'معلم 25% من المسار', en: '25% Track Milestone' }, desc: { ar: 'إنجاز ربع المسار الكامل', en: 'Completed 25% of Full Track' }, earned: true, date: '2026-11-01' },
    { id: 'b3', icon: 'shield', name: { ar: 'تجاوز موثق — CSS', en: 'Verified Placement — CSS' }, desc: { ar: 'اجتياز اختبار Placement النظري والعملي', en: 'Passed Theory & Practical Placement' }, earned: true, date: '2026-11-12' },
    { id: 'b4', icon: 'flame', name: { ar: 'استمرارية 7 أيام', en: '7-Day Verified Streak' }, desc: { ar: '7 أيام متتالية بنشاط مؤهل', en: '7 consecutive days of qualifying practice' }, earned: true, date: '2026-11-19' },
    { id: 'b5', icon: 'target', name: { ar: 'معلم 50% (بوابة المجتمع)', en: '50% Milestone (Community Gate)' }, desc: { ar: 'إكمال 50% من Full Track', en: 'Reached 50% Full Track Completion' }, earned: true, date: '2026-11-20' },
    { id: 'b6', icon: 'achievements', name: { ar: 'خريج المسار الكامل 100%', en: '100% Full Track Graduate' }, desc: { ar: 'إتمام جميع المهارات الأساسية والإضافية', en: 'Complete all Main & Extra skills' }, earned: false }
  ],

  leaderboard: [
    { rank: 1, alias: 'pixel_falcon', level: 11, xp: 2480, fullPct: 86, streak: 21 },
    { rank: 2, alias: 'cairo_gridder', level: 10, xp: 2140, fullPct: 79, streak: 14 },
    { rank: 3, alias: 'dom_architect', level: 9, xp: 1890, fullPct: 68, streak: 9 },
    { rank: 4, alias: 'nile_coder', level: 7, xp: 1240, fullPct: 54, streak: 9, isMe: true },
    { rank: 5, alias: 'css_nomad', level: 6, xp: 1080, fullPct: 51, streak: 5 }
  ],

  showcase: [
    { id: 'p1', alias: 'pixel_falcon', title: { ar: 'لوحة تحكم متجر إلكتروني متجاوبة', en: 'Responsive E-Commerce Dashboard' }, skills: ['HTML', 'CSS', 'JS'], status: 'reviewed_passed', likes: 24 },
    { id: 'p2', alias: 'cairo_gridder', title: { ar: 'تطبيق مهام مع LocalStorage وثيم داكن', en: 'Task Manager with LocalStorage & Dark Mode' }, skills: ['JS', 'SASS'], status: 'reviewed_passed', likes: 19 },
    { id: 'p3', alias: 'dom_architect', title: { ar: 'محاكي بطاقات CSS Grid التفاعلي', en: 'Interactive CSS Grid Playground' }, skills: ['CSS', 'HTML'], status: 'self_reported', likes: 11 }
  ],

  reviewQueue: [
    { id: 'r1', course: 'JavaScript', lesson: '#74 — Higher Order Functions (reduce)', due: { ar: 'اليوم', en: 'Today' }, difficulty: 'hard' },
    { id: 'r2', course: 'CSS', lesson: '#61 — Grid Auto-Fit vs Auto-Fill', due: { ar: 'غدًا', en: 'Tomorrow' }, difficulty: 'medium' },
    { id: 'r3', course: 'JavaScript', lesson: '#82 — Closures & Lexical Scope', due: { ar: 'بعد يومين', en: 'In 2 days' }, difficulty: 'hard' }
  ],

  adminQueue: [
    { id: 'SUB-418', alias: 'dom_architect', type: 'Placement Practical (JS)', submitted: '2026-11-20 18:10', autoScore: '76/100', status: 'manual_pending' },
    { id: 'SUB-417', alias: 'css_nomad', type: 'Mini Project (HTML/CSS)', submitted: '2026-11-20 15:40', autoScore: 'DOM Pass (11/12)', status: 'manual_pending' },
    { id: 'SUB-416', alias: 'cairo_gridder', type: 'Assignment JS #91', submitted: '2026-11-19 21:00', autoScore: '100% Auto', status: 'reviewed_passed' }
  ],

  i18n: {
    ar: {
      appName: 'Elzero',
      appSub: 'Learning Companion',
      unofficialTag: 'منصة مستقلة مجانية وغير رسمية',
      navMain: 'التعلّم',
      navHabits: 'الاستمرارية والتقدم',
      navSocial: 'المجتمع والشهادة',
      navAccount: 'الحساب والإدارة',
      screens: {
        welcome: 'الرئيسية (Welcome)',
        login: 'تسجيل الدخول',
        onboarding: 'الإعداد الأولي',
        dashboard: 'لوحة التحكم',
        roadmap: 'خريطة المسار',
        stage: 'تفاصيل المرحلة',
        lesson: 'مساحة الدرس',
        assignment: 'الواجب ومحرر الكود',
        assessment: 'اختبار الزيرو الرسمي',
        placement: 'اختبار Placement',
        planner: 'المخطط والمؤقت',
        progress: 'التقدم والأدلة',
        achievements: 'الإنجازات وXP',
        community: 'المجتمع (اختياري)',
        certificate: 'الشهادة والتحقق',
        profile: 'الملف الخاص',
        settings: 'الإعدادات',
        admin: 'لوحة الإدارة',
        designSystem: 'نظام التصميم UI Kit'
      },
      searchPlaceholder: 'ابحث في 431 درسًا و461 تكليفًا...',
      streak: '9 أيام',
      xp: '1,240 XP',
      protoLabel: 'نموذج UI/UX تفاعلي كامل (19 شاشة)',
      mascotTip: 'نصيحة رفيق التعلم: التركيز على تكليف عملي واحد في DOM اليوم يرفع إتقانك أكثر من مشاهدة 5 فيديوهات متتالية!',
      hideMascot: 'إخفاء'
    },
    en: {
      appName: 'Elzero',
      appSub: 'Learning Companion',
      unofficialTag: 'Independent, Free & Unofficial Companion',
      navMain: 'Learning',
      navHabits: 'Habits & Progress',
      navSocial: 'Community & Cert',
      navAccount: 'Account & Admin',
      screens: {
        welcome: 'Welcome / Landing',
        login: 'Sign In',
        onboarding: 'Onboarding',
        dashboard: 'Dashboard',
        roadmap: 'Roadmap',
        stage: 'Stage Details',
        lesson: 'Lesson Workspace',
        assignment: 'Assignment & Editor',
        assessment: 'Official Assessment',
        placement: 'Placement Test',
        planner: 'Planner & Timer',
        progress: 'Progress & Evidence',
        achievements: 'Achievements & XP',
        community: 'Community (Opt-in)',
        certificate: 'Certificate & Verify',
        profile: 'Private Profile',
        settings: 'Settings',
        admin: 'Admin Console',
        designSystem: 'Design System UI Kit'
      },
      searchPlaceholder: 'Search 431 lessons & 461 assignments...',
      streak: '9 Days',
      xp: '1,240 XP',
      protoLabel: 'Full Interactive UI/UX Prototype (19 Screens)',
      mascotTip: 'Companion Tip: Solving one practical DOM task today builds far deeper retention than binge-watching 5 videos!',
      hideMascot: 'Hide'
    }
  }
};
