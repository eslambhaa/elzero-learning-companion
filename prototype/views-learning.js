/* ==========================================================================
   Elzero Learning Companion — Learning Screens (10 Screens)
   Welcome, Login, Onboarding, Dashboard, Roadmap, Stage, Lesson,
   Assignment, Official Assessment, Placement
   ========================================================================== */

window.ELZERO_VIEWS_LEARNING = function (ctx) {
  const { DATA, STATE, L, T, isAr, statusBadge, svgRing, IC } = ctx;

  function renderWelcome() {
    const ar = isAr();
    const mainCourses = DATA.courses.filter((c) => c.classification === 'main');
    const extraCourses = DATA.courses.filter((c) => c.classification === 'extra');

    return `
      <div class="welcome-shell">
        <header class="welcome-nav">
          <div class="flex-center" style="gap:0.75rem;flex-wrap:wrap;">
            <div class="brand-mark">E</div>
            <div class="brand-text">
              <strong>Elzero</strong>
              <span>Learning Companion</span>
            </div>
            <span class="badge badge-accent">${T().unofficialTag}</span>
          </div>
          <div class="flex-center" style="flex-wrap:wrap;gap:0.45rem;">
            <button type="button" class="icon-btn" data-action="toggle-lang" title="${ar ? 'تغيير اللغة' : 'Toggle Language'}">${isAr() ? 'EN' : 'ع'}</button>
            <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="${ar ? 'تغيير المظهر' : 'Toggle Theme'}">${STATE.theme === 'light' ? IC('moon', true) : IC('sun', true)}</button>
            <button type="button" class="btn btn-sm" data-nav="login">${ar ? 'تسجيل الدخول' : 'Sign In'}</button>
            <button type="button" class="btn btn-primary btn-sm" data-nav="onboarding">${ar ? 'ابدأ مجانًا' : 'Start Free'}</button>
          </div>
        </header>

        <section class="welcome-hero-card">
          <div class="welcome-hero-grid">
            <div class="welcome-hero-copy">
              <div class="welcome-eyebrow-pill">
                <span class="eyebrow-dot"></span>
                <span>${ar ? 'مسار Front-End كامل • 8 كورسات • 431 درسًا • 461 تكليفًا' : 'Full Front-End Track • 8 Courses • 431 Lessons • 461 Assignments'}</span>
              </div>
              <h1 class="welcome-title">${ar ? 'رتّب رحلة تعلّمك مع أكاديمية الزيرو — بالتطبيق الحقيقي لا مجرد المشاهدة' : 'Structure Your Elzero Front-End Journey — With Real Practice, Not Just Watching'}</h1>
              <p class="welcome-desc">${ar
                ? 'منصة ويب تعليمية مجانية ومستقلة تساعدك تعرف خطوتك التالية، تحل التكليفات المجمّعة، تثبت خبرتك السابقة باختبار Placement عادل، وتتابع تقدمك بخصوصية كاملة بين أجهزتك.'
                : 'A free, independent web companion that clarifies your next step, organizes grouped assignments, verifies prior skills via fair Placement exams, and syncs progress privately across devices.'}</p>

              <div class="flex-center" style="flex-wrap:wrap;gap:0.65rem;margin-bottom:1.35rem;">
                <button type="button" class="btn btn-primary btn-lg" data-nav="onboarding">${IC('rocket', true)} ${ar ? 'ابدأ رحلتك الآن' : 'Start Your Journey'}</button>
                <button type="button" class="btn btn-soft btn-lg" data-nav="placement">${IC('shield', true)} ${ar ? 'عندي خبرة سابقة (Placement)' : 'Prior Experience? (Placement)'}</button>
                <button type="button" class="btn btn-lg" data-nav="roadmap">${IC('compass', true)} ${ar ? 'تصفح كزائر' : 'Browse as Guest'}</button>
              </div>

              <div class="welcome-disclaimer">
                ${IC('shield', true)}
                <span>${ar ? 'مشروع مستقل مجاني وغير رسمي وغير تابع لأكاديمية الزيرو — جميع الدروس والتكليفات تُنسب وترتبط بمصدرها الأصلي بالكامل.' : 'Independent, free, unofficial companion not affiliated with Elzero Web School — all lessons & assignments link directly to original sources.'}</span>
              </div>
            </div>

            <div class="welcome-track-card">
              <div class="flex-between" style="margin-bottom:0.9rem;">
                <div>
                  <strong style="font-size:0.98rem;">${ar ? 'خريطة المسار الأساسي (Main)' : 'Core Main Track (v1.2)'}</strong>
                  <div class="text-xs muted">${ar ? 'تُفتح المراحل بتبعيات حقيقية DAG' : 'Unlocked via real DAG prerequisites'}</div>
                </div>
                <span class="badge badge-success">v1.2</span>
              </div>

              <div class="stack-sm">
                ${mainCourses.map((c) => `
                  <button type="button" class="welcome-course-row" data-action="${c.status === 'locked' ? 'preview-locked' : 'open-stage'}" data-id="${c.id}">
                    <div class="flex-center" style="gap:0.75rem;min-width:0;">
                      <span class="welcome-course-tile" style="background:${c.color};">${c.icon}</span>
                      <div style="min-width:0;text-align:start;">
                        <div class="fw-bold text-sm">${c.order}. ${L(c.name)}</div>
                        <div class="text-xs muted">${c.lessons} ${ar ? 'درس' : 'lessons'} • ${c.assignments} ${ar ? 'تكليف' : 'tasks'}</div>
                      </div>
                    </div>
                    ${statusBadge(c.status)}
                  </button>
                `).join('')}
              </div>

              <div class="welcome-extra-strip">
                <span class="text-xs fw-bold muted">${ar ? '+ 4 مهارات إضافية مرنة:' : '+ 4 Flexible Extra Skills:'}</span>
                <div class="flex-center" style="gap:0.35rem;">
                  ${extraCourses.map((c) => `
                    <span class="welcome-mini-tile" style="background:${c.color};" title="${L(c.name)}">${c.icon}</span>
                  `).join('')}
                </div>
              </div>

              <button type="button" class="btn btn-soft btn-sm" style="width:100%;margin-top:0.75rem;" data-nav="roadmap">${ar ? 'استعراض جميع الكورسات الثمانية ←' : 'Explore All 8 Courses →'}</button>
            </div>
          </div>
        </section>

        <section class="welcome-stats-grid">
          <div class="welcome-stat-card">
            <strong>8</strong>
            <span>${ar ? 'كورسات (4 أساسية + 4 إضافية)' : 'Courses (4 Main + 4 Extra)'}</span>
          </div>
          <div class="welcome-stat-card">
            <strong>431</strong>
            <span>${ar ? 'درسًا مرتبطًا بالمصدر الأصلي' : 'Lessons Linked to Source'}</span>
          </div>
          <div class="welcome-stat-card">
            <strong>461</strong>
            <span>${ar ? 'تكليفًا مجمّعًا حسب نطاق الدروس' : 'Grouped Practical Tasks'}</span>
          </div>
          <div class="welcome-stat-card">
            <strong>100%</strong>
            <span>${ar ? 'مجاني وخاص بدون إعلانات' : 'Free, Private & Ad-Free'}</span>
          </div>
        </section>

        <section class="grid-3">
          <div class="welcome-feature-card">
            <div class="welcome-feature-icon" style="background:var(--md-sys-color-primary-container);color:var(--md-sys-color-on-primary-container);">${IC('target')}</div>
            <h3>${ar ? 'تمييز صادق بين المشاهدة والإتقان' : 'Honest Distinction: Watching vs Mastery'}</h3>
            <p>${ar ? '0 XP على تشغيل الفيديوهات التزامًا بسياسة YouTube. النقاط والتقدم المعتمد مرتبطان فقط بحل التكليفات والمشاريع.' : '0 XP for passive video playback per YouTube policy. Rewards and verified evidence come strictly from real practice.'}</p>
          </div>
          <div class="welcome-feature-card">
            <div class="welcome-feature-icon" style="background:var(--md-sys-color-tertiary-container);color:var(--md-sys-color-on-tertiary-container);">${IC('shield')}</div>
            <h3>${ar ? 'تجاوز عادل عبر اختبار Placement' : 'Fair Placement Bypass'}</h3>
            <p>${ar ? 'تعرف HTML أو CSS مسبقًا؟ اجتز اختبارًا نظريًا وعمليًا (80% إجمالي، 60% نظري، 70% عملي) لتفتح المرحلة التالية فورًا.' : 'Already know HTML or CSS? Pass our Theory + Practical exam (80/60/70) to unlock the next stage cleanly.'}</p>
          </div>
          <div class="welcome-feature-card">
            <div class="welcome-feature-icon" style="background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container);">${IC('lock')}</div>
            <h3>${ar ? 'خصوصية افتراضية ومجتمع اختياري' : 'Private by Default, Opt-In Community'}</h3>
            <p>${ar ? 'ملفك وملاحظاتك خاصة تمامًا. دعوة لوحة الترتيب لا تظهر إلا بعد إتمام 50% من المسار الكامل وباسم مستعار فقط.' : 'Your profile and notes stay private. Leaderboard invitations only appear at 50% Full Track with a pseudonym.'}</p>
          </div>
        </section>

        <section class="welcome-cta-banner">
          <div>
            <h2 style="margin:0 0 0.35rem;font-size:1.35rem;">${ar ? 'جاهز تبدأ مسار Front-End بخطة واضحة؟' : 'Ready to Start Front-End with a Clear Plan?'}</h2>
            <p class="text-sm" style="margin:0;opacity:0.88;">${ar ? 'اضبط هدفك اليومي في دقيقة واحدة، أو استعرض لوحة التحكم التفاعلية مباشرة.' : 'Set your daily goal in one minute, or preview the interactive dashboard right away.'}</p>
          </div>
          <div class="flex-center" style="flex-wrap:wrap;gap:0.6rem;">
            <button type="button" class="btn btn-lg" style="background:#fff;color:#005ac1;border:none;" data-nav="onboarding">${ar ? 'ابدأ الإعداد الأولي' : 'Start Onboarding'}</button>
            <button type="button" class="btn btn-lg" style="background:rgba(255,255,255,0.16);color:#fff;border-color:rgba(255,255,255,0.32);" data-nav="dashboard">${ar ? 'معاينة لوحة التحكم' : 'Preview Dashboard'}</button>
          </div>
        </section>
      </div>
    `;
  }

  function renderLogin() {
    const ar = isAr();
    const googleSvg = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.8 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.5a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.5z"/><path fill="#34A853" d="M12 22c2.76 0 5.07-.91 6.76-2.47l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64A10.2 10.2 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.28 13.74a6.12 6.12 0 0 1 0-3.48V7.62H2.87a10.2 10.2 0 0 0 0 8.76l3.41-2.64z"/><path fill="#EA4335" d="M12 6.05c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 2.99 14.76 2 12 2A10.2 10.2 0 0 0 2.87 7.62l3.41 2.64C7.09 7.85 9.34 6.05 12 6.05z"/></svg>';
    const githubSvg = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5a9.5 9.5 0 0 0-3 18.51c.48.09.65-.21.65-.46v-1.6c-2.65.58-3.21-1.12-3.21-1.12-.43-1.1-1.06-1.39-1.06-1.39-.86-.59.07-.58.07-.58.95.07 1.46.98 1.46.98.85 1.45 2.22 1.03 2.76.79.09-.61.33-1.03.6-1.27-2.12-.24-4.35-1.06-4.35-4.72 0-1.04.37-1.9.98-2.56-.1-.24-.43-1.21.09-2.53 0 0 .8-.26 2.62.98a9.1 9.1 0 0 1 4.78 0c1.82-1.24 2.62-.98 2.62-.98.52 1.32.19 2.29.09 2.53.61.66.98 1.52.98 2.56 0 3.67-2.23 4.48-4.36 4.71.34.3.65.88.65 1.78v2.64c0 .26.17.56.66.46A9.5 9.5 0 0 0 12 2.5z"/></svg>';

    return `
      <div class="auth-shell">
        <div class="auth-topbar">
          <button type="button" class="auth-brand-link" data-nav="welcome">
            <div class="brand-mark">E</div>
            <div class="brand-text">
              <strong>Elzero</strong>
              <span>Learning Companion</span>
            </div>
          </button>
          <div class="flex-center">
            <button type="button" class="btn btn-sm" data-action="toggle-lang">${isAr() ? 'English' : 'العربية'}</button>
            <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="${ar ? 'تغيير المظهر' : 'Toggle Theme'}">${STATE.theme === 'light' ? IC('moon', true) : IC('sun', true)}</button>
          </div>
        </div>

        <div class="auth-split-card">
          <div class="auth-form-pane">
            <div style="margin-bottom:1.5rem;">
              <span class="badge badge-accent" style="margin-bottom:0.85rem;">${T().unofficialTag}</span>
              <h1 style="margin:0 0 0.45rem;font-size:1.75rem;font-weight:800;line-height:1.25;">${ar ? 'مرحبًا بعودتك إلى مسارك' : 'Welcome Back to Your Track'}</h1>
              <p class="text-sm muted" style="margin:0;line-height:1.6;">${ar ? 'سجّل دخولك لحفظ تقدمك وملاحظاتك ومزامنتها بأمان عبر جميع أجهزتك بدون أي إعلانات أو رسوم.' : 'Sign in to sync your verified progress and private notes across devices — completely free and ad-free.'}</p>
            </div>

            <div class="stack-sm" style="margin-bottom:1.15rem;">
              <button type="button" class="auth-oauth-btn auth-oauth-primary" data-action="mock-login" data-provider="Google">
                ${googleSvg}
                <span>${ar ? 'المتابعة باستخدام Google' : 'Continue with Google'}</span>
              </button>
              <button type="button" class="auth-oauth-btn" data-action="mock-login" data-provider="GitHub">
                ${githubSvg}
                <span>${ar ? 'المتابعة باستخدام GitHub' : 'Continue with GitHub'}</span>
              </button>
            </div>

            <div class="auth-or-divider"><span>${ar ? 'أو استكشف أولًا' : 'or explore first'}</span></div>

            <button type="button" class="btn btn-soft btn-lg" style="width:100%;margin-bottom:1.25rem;" data-nav="roadmap">
              ${IC('compass', true)}
              <span>${ar ? 'تصفح الخارطة كزائر (بدون حفظ سحابي)' : 'Browse Roadmap as Guest (No Cloud Sync)'}</span>
            </button>

            <div class="auth-privacy-box">
              <div class="auth-privacy-icon">${IC('shield', true)}</div>
              <div class="text-xs" style="line-height:1.55;">
                <strong style="display:block;margin-bottom:0.15rem;color:var(--md-sys-color-on-surface);">${ar ? 'خصوصية افتراضية 100%' : '100% Private by Default'}</strong>
                <span class="muted">${ar ? 'لن يُنشر اسمك الحقيقي أو بريدك من Google/GitHub في أي قائمة عامة أو لوحة ترتيب أبدًا.' : 'Your OAuth name and email are never published on any public profile or leaderboard.'}</span>
              </div>
            </div>
          </div>

          <div class="auth-showcase-pane">
            <div>
              <div class="auth-showcase-pill">${IC('sparkle', true)} ${ar ? 'مسار Front-End المراجع • v1.2' : 'Audited Front-End Track • v1.2'}</div>
              <h2 style="margin:0.85rem 0 0.5rem;font-size:1.45rem;font-weight:800;line-height:1.3;">${ar ? 'تعلّم بالتطبيق الحقيقي لا مجرد المشاهدة' : 'Learn Through Real Practice, Not Just Watching'}</h2>
              <p class="text-sm" style="margin:0 0 1.35rem;opacity:0.88;line-height:1.6;">${ar ? '8 كورسات منظمة، 431 درسًا، و461 تكليفًا مع تتبع دقيق للوقت النشط والأدلة الموثقة.' : '8 structured courses, 431 lessons, and 461 assignments with honest progress evidence.'}</p>

              <div class="auth-course-pills">
                ${DATA.courses.slice(0, 4).map((c) => `
                  <div class="auth-course-chip">
                    <span class="auth-course-dot" style="background:${c.color};">${c.icon}</span>
                    <span>${L(c.name)}</span>
                  </div>
                `).join('')}
              </div>
            </div>

            <div class="auth-feature-list">
              <div class="auth-feature-row">
                <span class="auth-feature-ic">${IC('sync', true)}</span>
                <div>
                  <strong>${ar ? 'مزامنة تلقائية بين أجهزتك' : 'Seamless Cross-Device Sync'}</strong>
                  <span>${ar ? 'ملاحظاتك الخاصة وتقدمك محفوظان مع حل آمن لأي تعارض.' : 'Private notes & progress synced safely with conflict resolution.'}</span>
                </div>
              </div>
              <div class="auth-feature-row">
                <span class="auth-feature-ic">${IC('shield', true)}</span>
                <div>
                  <strong>${ar ? 'اختبار Placement عادل لتجاوز ما تعرفه' : 'Fair Placement to Bypass Known Stages'}</strong>
                  <span>${ar ? 'افتح المراحل المتقدمة بدليل موثق دون إعادة الأساسيات.' : 'Unlock advanced stages with verified evidence without repeating basics.'}</span>
                </div>
              </div>
              <div class="auth-feature-row">
                <span class="auth-feature-ic">${IC('lock', true)}</span>
                <div>
                  <strong>${ar ? 'مجتمع اختياري باسم مستعار فقط' : 'Opt-In Pseudonymous Community'}</strong>
                  <span>${ar ? 'تعلّم بهدوء تام — الدعوة تظهر فقط بعد 50% من المسار الكامل.' : 'Calm learning first — community invite appears only at 50% Full Track.'}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderOnboarding() {
    const ar = isAr();
    const step = STATE.onboardingStep;
    const stepsMeta = [
      { n: 1, ar: 'التفضيلات والوقت', en: 'Preferences & Timezone' },
      { n: 2, ar: 'الهدف اليومي', en: 'Daily Goal' },
      { n: 3, ar: 'نقطة البداية', en: 'Starting Path' }
    ];

    return `
      <div class="ob-shell">
        <div class="auth-topbar">
          <button type="button" class="auth-brand-link" data-nav="welcome">
            <div class="brand-mark">E</div>
            <div class="brand-text">
              <strong>Elzero</strong>
              <span>Learning Companion</span>
            </div>
          </button>
          <div class="flex-center">
            <button type="button" class="btn btn-sm" data-action="toggle-lang">${isAr() ? 'English' : 'العربية'}</button>
            <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="${ar ? 'تغيير المظهر' : 'Toggle Theme'}">${STATE.theme === 'light' ? IC('moon', true) : IC('sun', true)}</button>
          </div>
        </div>

        <div class="ob-card">
          <div class="ob-stepper" role="list" aria-label="${ar ? 'خطوات الإعداد' : 'Onboarding Steps'}">
            ${stepsMeta.map((s) => `
              <div class="ob-step ${step === s.n ? 'active' : step > s.n ? 'done' : ''}" role="listitem">
                <span class="ob-step-num">${step > s.n ? IC('check', true) : s.n}</span>
                <span class="ob-step-label">${ar ? s.ar : s.en}</span>
              </div>
            `).join('')}
          </div>

          <div class="ob-body">
            ${step === 1 ? `
              <div class="ob-heading">
                <span class="badge badge-accent" style="margin-bottom:0.55rem;">${ar ? 'الخطوة 1 من 3' : 'Step 1 of 3'}</span>
                <h1>${ar ? 'اضبط لغتك ومظهرك ومنطقتك الزمنية' : 'Set Your Language, Theme & Timezone'}</h1>
                <p>${ar ? 'نستخدم منطقتك الزمنية لحساب السلسلة اليومية (Streak) وفترة السماح 12 ساعة بدقة.' : 'Your timezone powers accurate Daily Streak & 12-hour grace period tracking.'}</p>
              </div>

              <div class="grid-2" style="margin-bottom:1.15rem;">
                <div class="ob-field-box">
                  <label class="field-label">${IC('globe', true)} ${ar ? 'اللغة والاتجاه' : 'Language & Direction'}</label>
                  <div class="flex-center" style="gap:0.5rem;">
                    <button type="button" class="btn ${isAr() ? 'btn-primary' : 'btn-soft'}" style="flex:1;" data-action="set-lang" data-val="ar">العربية (RTL)</button>
                    <button type="button" class="btn ${!isAr() ? 'btn-primary' : 'btn-soft'}" style="flex:1;" data-action="set-lang" data-val="en">English (LTR)</button>
                  </div>
                </div>
                <div class="ob-field-box">
                  <label class="field-label">${IC('palette', true)} ${ar ? 'المظهر' : 'Appearance'}</label>
                  <div class="flex-center" style="gap:0.5rem;">
                    <button type="button" class="btn ${STATE.theme === 'light' ? 'btn-primary' : 'btn-soft'}" style="flex:1;" data-action="set-theme" data-val="light">${IC('sun', true)} ${ar ? 'فاتح' : 'Light'}</button>
                    <button type="button" class="btn ${STATE.theme === 'dark' ? 'btn-primary' : 'btn-soft'}" style="flex:1;" data-action="set-theme" data-val="dark">${IC('moon', true)} ${ar ? 'داكن' : 'Dark'}</button>
                  </div>
                </div>
              </div>

              <div class="ob-field-box">
                <label class="field-label" for="ob-tz">${IC('planner', true)} ${ar ? 'المنطقة الزمنية' : 'Timezone'}</label>
                <select id="ob-tz" class="select" style="border-radius:12px;">
                  <option selected>Africa/Cairo (UTC+02:00)</option>
                  <option>Asia/Riyadh (UTC+03:00)</option>
                  <option>Europe/London (UTC+00:00)</option>
                  <option>America/New_York (UTC-05:00)</option>
                </select>
              </div>
            ` : step === 2 ? `
              <div class="ob-heading">
                <span class="badge badge-accent" style="margin-bottom:0.55rem;">${ar ? 'الخطوة 2 من 3' : 'Step 2 of 3'}</span>
                <h1>${ar ? 'حدد هدفك اليومي المزدوج (وقت + مهام)' : 'Set Your Dual Daily Goal (Time + Tasks)'}</h1>
                <p>${ar ? 'نحسب وقت المذاكرة النشط والمهام العملية بشكل مستقل حتى تبني عادة تعلّم ثابتة بدون ضغط.' : 'We track active study time and completed practical tasks independently to build a steady habit.'}</p>
              </div>

              <div class="grid-2" style="margin-bottom:1.1rem;">
                <div class="ob-field-box">
                  <div class="flex-center" style="margin-bottom:0.65rem;">
                    <span class="ob-mini-icon" style="background:var(--md-sys-color-primary-container);color:var(--md-sys-color-on-primary-container);">${IC('planner', true)}</span>
                    <strong class="text-sm">${ar ? 'وقت المذاكرة النشط يوميًا' : 'Daily Active Study Time'}</strong>
                  </div>
                  <select class="select" style="border-radius:12px;">
                    <option>30 ${ar ? 'دقيقة / يوم' : 'mins / day'}</option>
                    <option selected>60 ${ar ? 'دقيقة / يوم (موصى به)' : 'mins / day (Recommended)'}</option>
                    <option>90 ${ar ? 'دقيقة / يوم' : 'mins / day'}</option>
                    <option>120 ${ar ? 'دقيقة / يوم' : 'mins / day'}</option>
                  </select>
                </div>

                <div class="ob-field-box">
                  <div class="flex-center" style="margin-bottom:0.65rem;">
                    <span class="ob-mini-icon" style="background:var(--md-sys-color-tertiary-container);color:var(--md-sys-color-on-tertiary-container);">${IC('check', true)}</span>
                    <strong class="text-sm">${ar ? 'هدف المهام والتكليفات اليومية' : 'Daily Practical Tasks Goal'}</strong>
                  </div>
                  <select class="select" style="border-radius:12px;">
                    <option>1 ${ar ? 'مهمة / يوم' : 'task / day'}</option>
                    <option selected>2 ${ar ? 'مهمتان / يوم (متوازن)' : 'tasks / day (Balanced)'}</option>
                    <option>3 ${ar ? 'مهام / يوم' : 'tasks / day'}</option>
                  </select>
                </div>
              </div>

              <div class="welcome-disclaimer">
                ${IC('flame', true)}
                <span>${ar ? 'السلسلة اليومية (Streak) تتضمن فترة سماح 12 ساعة، وانقطاعها لا يخصم أي نقاط XP أبدًا.' : 'Daily Streak includes a 12-hour grace window, and breaking it never deducts XP.'}</span>
              </div>
            ` : `
              <div class="ob-heading">
                <span class="badge badge-accent" style="margin-bottom:0.55rem;">${ar ? 'الخطوة 3 من 3' : 'Step 3 of 3'}</span>
                <h1>${ar ? 'من أين تفضّل أن تبدأ رحلتك؟' : 'Where Would You Like to Start?'}</h1>
                <p>${ar ? 'اختر المسار الأنسب لمستواك الحالي — ويمكنك التقدم لاختبار Placement لأي مرحلة لاحقًا.' : 'Pick the entry point that matches your experience — you can take Placement for any stage later.'}</p>
              </div>

              <div class="stack-sm">
                <button type="button" class="ob-choice-card ${STATE.onboardingPath === 'fresh' ? 'selected' : ''}" data-action="set-ob-path" data-val="fresh">
                  <span class="ob-mini-icon" style="background:var(--md-sys-color-primary-container);color:var(--md-sys-color-on-primary-container);">${IC('rocket', true)}</span>
                  <div style="flex:1;min-width:0;text-align:start;">
                    <div class="flex-between">
                      <strong>${ar ? 'البدء من الصفر (مرحلة HTML)' : 'Start Fresh from HTML'}</strong>
                      <span class="badge badge-accent">${ar ? 'للمبتدئين' : 'Beginners'}</span>
                    </div>
                    <p class="text-xs muted" style="margin:0.3rem 0 0;">${ar ? 'اتبع الترتيب الرسمي المراجع خطوة بخطوة مع خطة يومية واضحة.' : 'Follow the official audited roadmap step by step with a clear daily plan.'}</p>
                  </div>
                </button>

                <button type="button" class="ob-choice-card ${STATE.onboardingPath === 'placement' ? 'selected' : ''}" data-action="set-ob-path" data-val="placement">
                  <span class="ob-mini-icon" style="background:var(--purple-soft);color:var(--purple);">${IC('shield', true)}</span>
                  <div style="flex:1;min-width:0;text-align:start;">
                    <div class="flex-between">
                      <strong>${ar ? 'أعرف بعض المراحل — اختبار Placement' : 'I Know Some Stages — Take Placement'}</strong>
                      <span class="badge badge-purple">${ar ? 'يفتح المرحلة التالية' : 'Unlocks Next Stage'}</span>
                    </div>
                    <p class="text-xs muted" style="margin:0.3rem 0 0;">${ar ? 'اختبار نظري وعملي (≥80% إجمالي) يمنحك دليل مهارة موثق ويفتح المرحلة التالية فورًا.' : 'Theory + Practical exam (≥80% total) grants verified evidence & unlocks the next stage.'}</p>
                  </div>
                </button>

                <button type="button" class="ob-choice-card ${STATE.onboardingPath === 'import' ? 'selected' : ''}" data-action="set-ob-path" data-val="import">
                  <span class="ob-mini-icon" style="background:var(--md-sys-color-tertiary-container);color:var(--md-sys-color-on-tertiary-container);">${IC('note', true)}</span>
                  <div style="flex:1;min-width:0;text-align:start;">
                    <div class="flex-between">
                      <strong>${ar ? 'تسجيل تعلم سابق (إقرار شخصي فقط)' : 'Log Prior Learning (Self-Reported Only)'}</strong>
                      <span class="badge badge-warning">${ar ? 'لا يفتح مراحل ولا XP' : 'No Unlock / No XP'}</span>
                    </div>
                    <p class="text-xs muted" style="margin:0.3rem 0 0;">${ar ? 'يظهر في سجلك الشخصي لتنظيم المراجعة فقط. فتح المراحل المقفولة يتطلب Placement ناجحًا.' : 'Displayed in your personal log for reference only. Stage unlocks require Placement.'}</p>
                  </div>
                </button>
              </div>
            `}
          </div>

          <div class="ob-footer">
            <button type="button" class="btn" ${step === 1 ? 'disabled style="opacity:0.45;"' : ''} data-action="ob-prev">${ar ? 'السابق' : 'Back'}</button>
            <div class="flex-center" style="flex-wrap:wrap;gap:0.5rem;">
              <button type="button" class="btn btn-sm" data-nav="dashboard">${ar ? 'تخطي (بدون تقدم)' : 'Skip (No progress)'}</button>
              ${step < 3
                ? `<button type="button" class="btn btn-primary" data-action="ob-next">${ar ? 'التالي ←' : 'Next →'}</button>`
                : `<button type="button" class="btn btn-primary" data-action="ob-finish">${ar ? 'بدء التعلم ✓' : 'Finish & Start ✓'}</button>`}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderDashboard() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'لوحة التحكم اليومية' : 'Daily Learning Hub'}</div>
          <h1>${ar ? 'أهلًا إسلام — جاهز لخطوتك التالية؟' : 'Welcome back, Eslam — Ready for your next step?'}</h1>
        </div>
        <div class="tabs" role="tablist" aria-label="Dashboard State">
          <button type="button" class="tab-btn ${STATE.dashboardMode === 'active' ? 'active' : ''}" data-action="dash-mode" data-val="active">${ar ? 'طالب نشط' : 'Active'}</button>
          <button type="button" class="tab-btn ${STATE.dashboardMode === 'new' ? 'active' : ''}" data-action="dash-mode" data-val="new">${ar ? 'مستخدم جديد' : 'New User'}</button>
          <button type="button" class="tab-btn ${STATE.dashboardMode === 'returning' ? 'active' : ''}" data-action="dash-mode" data-val="returning">${ar ? 'عائد بعد انقطاع' : 'Returning'}</button>
        </div>
      </div>

      ${STATE.dashboardMode === 'returning' ? `
        <div class="banner warning" style="margin-bottom:1.25rem;">
          <div>
            <strong>${IC("sparkle", true)} ${ar ? 'مرحبًا بعودتك بعد 6 أيام انقطاع — تقدمك التاريخي وXP محفوظان بالكامل!' : 'Welcome back after 6 days — Your historical progress & XP are 100% intact!'}</strong>
            <div class="text-sm" style="margin-top:0.2rem;">${ar ? 'جهّزنا لك خطة عودة خفيفة (15 دقيقة مراجعة DOM + تكليف واحد) لاستعادة الإيقاع بدون ضغط.' : 'We prepared a light 15-min DOM refresh + 1 practical task to ease back in.'}</div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-nav="planner">${ar ? 'بدء خطة العودة' : 'Start Recovery Plan'}</button>
        </div>
      ` : ''}

      <div class="banner info" style="margin-bottom:1.25rem;">
        <div>
          <strong>${IC("sync", true)} ${ar ? 'تحديث محتوى متاح (v1.2 → v1.3):' : 'Content Update Available (v1.2 → v1.3):'}</strong>
          <span class="text-sm">${ar ? 'تمت إضافة درسين في Reactjs وتحديث رابط تكليفات HTML. تقدمك الحالي لم يتغير.' : '2 lessons added to Reactjs & 1 HTML assignment link updated. Your progress is unchanged.'}</span>
        </div>
        <button type="button" class="btn btn-sm" data-action="open-migration-modal">${ar ? 'مراجعة الفروق والقرار' : 'Review Diff & Decide'}</button>
      </div>

      <div class="grid-main-side">
        <div class="stack-md">
          <div class="continue-hero">
            <div class="flex-between" style="margin-bottom:0.75rem;">
              <span class="badge" style="background:rgba(255,255,255,0.18);color:#fff;">
                ${STATE.dashboardMode === 'new' ? (ar ? 'أول خطوة مقترحة' : 'Suggested First Step') : (ar ? 'كمّل التعلم • JavaScript' : 'Continue Learning • JavaScript')}
              </span>
              <span class="text-xs muted-light">${ar ? 'نسخة المسار v1.2' : 'Track v1.2'}</span>
            </div>
            <h2 style="margin:0 0 0.4rem;font-size:1.35rem;">
              ${STATE.dashboardMode === 'new'
                ? (ar ? 'HTML #01 — مقدمة وبنية صفحة الويب' : 'HTML #01 — Intro & Document Structure')
                : (ar ? 'الدرس #88 — التعامل مع الأحداث DOM Events + تكليفات (86–93)' : 'Lesson #88 — DOM Events & Listeners + Assignments (86–93)')}
            </h2>
            <p class="text-sm" style="margin:0 0 1.2rem;">
              ${STATE.dashboardMode === 'new'
                ? (ar ? 'ابدأ بأول 5 دروس ثم حل 4 تكليفات عملية لتثبيت الأساس.' : 'Start with lessons 1–5 followed by 4 practical assignments.')
                : (ar ? 'تبقّى لك تكليفان عمليان لإنهاء مجموعة DOM والانتقال إلى BOM & LocalStorage.' : '2 practical tasks left to finish the DOM group and move to BOM & LocalStorage.')}
            </p>
            <div class="flex-center" style="flex-wrap:wrap;gap:0.65rem;">
              <button type="button" class="btn" style="background:#fff;color:#0f4f39;border:none;" data-nav="lesson">${IC("play", true)} ${ar ? 'فتح مساحة الدرس' : 'Open Lesson Workspace'}</button>
              <button type="button" class="btn" style="background:rgba(255,255,255,0.15);color:#fff;border-color:rgba(255,255,255,0.3);" data-nav="assignment">${IC("code", true)} ${ar ? 'الانتقال مباشرة للتكليف' : 'Jump to Assignment'}</button>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">${IC("progress", true)} ${ar ? 'تقدم المسار (الأساسي مقابل الكامل)' : 'Track Progress (Core vs Full Track)'}</h3>
                <p class="card-subtitle">${ar ? 'يُعرض كل مسار منفصلًا — لا تُمنح شهادة Full Track إلا بعد إكمال المهارات الإضافية أيضًا.' : 'Tracked separately — Full Track certificate requires all Main & Extra skills.'}</p>
              </div>
              <button type="button" class="btn btn-sm" data-nav="progress">${ar ? 'التفاصيل والأدلة' : 'Full Analytics'}</button>
            </div>
            <div class="grid-2">
              <div class="card" style="background:var(--surface-subtle);padding:1rem;">
                <div class="flex-between" style="margin-bottom:0.45rem;">
                  <strong class="text-sm">${ar ? 'Core Track (المهارات الأساسية)' : 'Core Track (Main Skills)'}</strong>
                  <strong style="color:var(--accent);">${STATE.dashboardMode === 'new' ? '0%' : '68%'}</strong>
                </div>
                <div class="progress-track lg"><div class="progress-fill" style="width:${STATE.dashboardMode === 'new' ? '0' : '68'}%;"></div></div>
                <div class="text-xs muted" style="margin-top:0.45rem;">HTML ✓ • CSS (Placement) • JS 60% • React ${IC("lock", true)}</div>
              </div>
              <div class="card" style="background:var(--surface-subtle);padding:1rem;">
                <div class="flex-between" style="margin-bottom:0.45rem;">
                  <strong class="text-sm">${ar ? 'Full Track (الأساسية + الإضافية)' : 'Full Track (Main + Extra)'}</strong>
                  <strong style="color:var(--info);">${STATE.dashboardMode === 'new' ? '0%' : '54%'}</strong>
                </div>
                <div class="progress-track lg"><div class="progress-fill" style="width:${STATE.dashboardMode === 'new' ? '0' : '54'}%;background:var(--info);"></div></div>
                <div class="text-xs muted" style="margin-top:0.45rem;">${ar ? 'تجاوزت 50% ← مؤهل لدعوة المجتمع الاختيارية' : 'Passed 50% → Eligible for opt-in Community'}</div>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("note", true)} ${ar ? 'المهام التالية المقترحة' : 'Next Up Tasks'}</h3>
              <button type="button" class="btn btn-sm" data-nav="stage">${ar ? 'عرض المرحلة' : 'View Stage'}</button>
            </div>
            <div class="stack-sm">
              <div class="flex-between" style="padding:0.7rem 0.85rem;border:1px solid var(--border);border-radius:10px;">
                <div>
                  <div class="fw-bold text-sm">${IC("code", true)} ${ar ? 'تكليف JS #88 — إنشاء عناصر DOM ديناميكيًا' : 'JS Assignment #88 — Dynamic DOM Creation'}</div>
                  <div class="text-xs muted">${ar ? 'فحص آلي مدعوم • +20 XP عند الاجتياز • متوسط' : 'Auto-graded • +20 XP on pass • Medium'}</div>
                </div>
                <button type="button" class="btn btn-primary btn-sm" data-nav="assignment">${ar ? 'ابدأ الحل' : 'Solve'}</button>
              </div>
              <div class="flex-between" style="padding:0.7rem 0.85rem;border:1px solid var(--border);border-radius:10px;">
                <div>
                  <div class="fw-bold text-sm">${IC("sync", true)} ${ar ? 'مراجعة دورية: Higher Order Functions (reduce)' : 'Spaced Review: Higher Order Functions (reduce)'}</div>
                  <div class="text-xs muted">${ar ? 'مجدولة لليوم • 10 دقائق' : 'Due today • 10 mins'}</div>
                </div>
                <button type="button" class="btn btn-sm" data-nav="planner">${ar ? 'مراجعة' : 'Review'}</button>
              </div>
              <div class="flex-between" style="padding:0.7rem 0.85rem;border:1px solid var(--border);border-radius:10px;">
                <div>
                  <div class="fw-bold text-sm">${IC("palette", true)} ${ar ? 'SASS — مجموعة Mixins & Functions (7–19)' : 'SASS — Mixins & Functions (7–19)'}</div>
                  <div class="text-xs muted">${ar ? 'مهارة إضافية مرنة الترتيب' : 'Extra skill — flexible order'}</div>
                </div>
                <button type="button" class="btn btn-sm" data-nav="roadmap">${ar ? 'فتح' : 'Open'}</button>
              </div>
            </div>
          </div>
        </div>

        <div class="stack-md">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("target", true)} ${ar ? 'هدف اليوم المزدوج' : 'Dual Daily Goal'}</h3>
              <span class="badge badge-success">${ar ? 'على المسار' : 'On Track'}</span>
            </div>
            <div class="flex-between" style="justify-content:space-around;padding:0.5rem 0;">
              <div style="text-align:center;">
                ${svgRing(STATE.dashboardMode === 'new' ? 0 : 75, 'var(--accent)', STATE.dashboardMode === 'new' ? '0/60' : '45/60')}
                <div class="text-xs fw-bold" style="margin-top:0.35rem;">${ar ? 'دقيقة نشطة' : 'Active Mins'}</div>
              </div>
              <div style="text-align:center;">
                ${svgRing(STATE.dashboardMode === 'new' ? 0 : 50, 'var(--info)', STATE.dashboardMode === 'new' ? '0/2' : '1/2')}
                <div class="text-xs fw-bold" style="margin-top:0.35rem;">${ar ? 'مهام حقيقية' : 'Real Tasks'}</div>
              </div>
            </div>
            <div class="divider"></div>
            <div class="flex-between text-xs muted">
              <span>${IC("flame", true)} ${ar ? 'سلسلة 9 أيام (سماح 12 ساعة)' : '9-day Streak (12h grace)'}</span>
              <button type="button" class="btn btn-sm" data-nav="planner">${IC("planner", true)} ${ar ? 'تشغيل المؤقت' : 'Start Timer'}</button>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("bolt", true)} ${ar ? 'تحدي الأسبوع #47' : 'Weekly Challenge #47'}</h3>
              <span class="badge badge-purple">+40 XP</span>
            </div>
            <p class="text-sm muted" style="margin:0 0 0.75rem;">${ar ? 'اجتز 3 تكليفات DOM بفحص ناجح معتمد (تُمنح XP بعد التحقق فقط).' : 'Pass 3 verified DOM assignments (XP awarded only upon verified pass).'}</p>
            <div class="flex-between text-xs fw-bold" style="margin-bottom:0.35rem;">
              <span>${ar ? 'التقدم المتحقق' : 'Verified Progress'}</span>
              <span>2 / 3</span>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:66%;background:var(--purple);"></div></div>
          </div>

          <div class="card" style="background:var(--surface-subtle);">
            <strong class="text-sm">${IC("shield", true)} ${ar ? 'هل تتقن JavaScript بالفعل؟' : 'Already proficient in JavaScript?'}</strong>
            <p class="text-xs muted" style="margin:0.35rem 0 0.75rem;">${ar ? 'تقدّم لاختبار Placement النظري والعملي لفتح Reactjs مباشرة دون إعادة الدروس الأساسية.' : 'Take the Theory + Practical Placement exam to unlock Reactjs directly.'}</p>
            <button type="button" class="btn btn-soft btn-sm" style="width:100%;" data-nav="placement">${ar ? 'استعراض شروط Placement' : 'View Placement Rules'}</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderRoadmap() {
    const ar = isAr();
    const filtered = DATA.courses.filter((c) => STATE.roadmapFilter === 'all' || c.classification === STATE.roadmapFilter);

    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'خارطة Front-End الرسمية • نسخة v1.2' : 'Official Front-End Roadmap • v1.2'}</div>
          <h1>${ar ? 'مسار التعلم الكامل (8 كورسات)' : 'Complete Learning Roadmap (8 Courses)'}</h1>
          <p>${ar ? 'المهارات الأساسية (Main) تُفتح حسب التبعيات الحقيقية، بينما المهارات الإضافية (Extra) مرنة الترتيب. اضغط على أي مرحلة مقفولة لمعاينتها.' : 'Main skills unlock via real DAG prerequisites; Extra skills are flexible. Click any locked stage for a read-only preview.'}</p>
        </div>
        <div class="flex-center" style="flex-wrap:wrap;">
          <div class="tabs">
            <button type="button" class="tab-btn ${STATE.roadmapFilter === 'all' ? 'active' : ''}" data-action="rm-filter" data-val="all">${ar ? 'الكل (8)' : 'All (8)'}</button>
            <button type="button" class="tab-btn ${STATE.roadmapFilter === 'main' ? 'active' : ''}" data-action="rm-filter" data-val="main">${ar ? 'أساسية Main (4)' : 'Main (4)'}</button>
            <button type="button" class="tab-btn ${STATE.roadmapFilter === 'extra' ? 'active' : ''}" data-action="rm-filter" data-val="extra">${ar ? 'إضافية Extra (4)' : 'Extra (4)'}</button>
          </div>
          <div class="tabs">
            <button type="button" class="tab-btn ${STATE.roadmapView === 'list' ? 'active' : ''}" data-action="rm-view" data-val="list">☰ ${ar ? 'قائمة' : 'List'}</button>
            <button type="button" class="tab-btn ${STATE.roadmapView === 'map' ? 'active' : ''}" data-action="rm-view" data-val="map">' + IC('tree', true) + ' ${ar ? 'خريطة المهارات' : 'Skill Tree'}</button>
          </div>
        </div>
      </div>

      ${STATE.roadmapView === 'list' ? `
        <div class="grid-2">
          ${filtered.map((c) => {
            const pct = Math.round((c.completedLessons / c.lessons) * 100);
            const isLocked = c.status === 'locked';
            return `
              <div class="card card-hover" style="border-inline-start:5px solid ${c.color};cursor:pointer;" data-action="${isLocked ? 'preview-locked' : 'open-stage'}" data-id="${c.id}">
                <div class="flex-between" style="margin-bottom:0.75rem;">
                  <div class="flex-center" style="gap:0.65rem;">
                    <span style="width:52px;height:52px;border-radius:14px;background:${c.color};color:#fff;display:grid;place-items:center;flex-shrink:0;">${c.icon}</span>
                    <div>
                      <div class="flex-center">
                        <strong style="font-size:1.05rem;">${c.order}. ${L(c.name)}</strong>
                        <span class="badge ${c.classification === 'main' ? 'badge-accent' : 'badge-neutral'}">${c.classification === 'main' ? (ar ? 'أساسية' : 'Main') : (ar ? 'إضافية' : 'Extra')}</span>
                      </div>
                      <div class="text-xs muted">${L(c.subtitle)}</div>
                    </div>
                  </div>
                  ${statusBadge(c.status)}
                </div>

                <div class="flex-between text-xs muted" style="margin-bottom:0.4rem;">
                  <span>${IC("book", true)} ${c.lessons} ${ar ? 'درس' : 'lessons'} • ' + IC('code', true) + ' ${c.assignments} ${ar ? 'تكليف' : 'assignments'}</span>
                  <span class="fw-bold" style="color:var(--text);">${c.status === 'bypassed_placement' ? (ar ? 'تجاوز 87%' : 'Bypassed 87%') : `${pct}%`}</span>
                </div>
                <div class="progress-track" style="margin-bottom:0.85rem;">
                  <div class="progress-fill" style="width:${c.status === 'bypassed_placement' ? 100 : pct}%;background:${c.color};"></div>
                </div>

                <div class="flex-between text-xs">
                  <span class="muted">${c.prerequisites.length ? `${ar ? 'المتطلب السابق:' : 'Requires:'} ${c.prerequisites.join(', ').toUpperCase()}` : (ar ? 'لا يوجد متطلب سابق' : 'No prerequisites')}</span>
                  <span class="fw-bold" style="color:var(--accent);">${isLocked ? (ar ? '' + IC('eye', true) + ' معاينة المقفول' : '' + IC('eye', true) + ' Locked Preview') : (ar ? 'فتح المرحلة ←' : 'Open Stage →')}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : `
        <div class="dag-canvas">
          <div class="flex-between" style="margin-bottom:1.1rem;">
            <div>
              <strong>${IC("tree", true)} ${ar ? 'خريطة التبعيات الحقيقية (DAG Skill Tree)' : 'Real Dependency Graph (DAG Skill Tree)'}</strong>
              <div class="text-xs muted">${ar ? 'التبعيات الفعلية فقط — المهارات الإضافية لا تقفل المهارات الأساسية.' : 'True dependencies only — Extra skills never block Main progression.'}</div>
            </div>
            <span class="badge badge-neutral">431 ${ar ? 'درس' : 'lessons'} • 461 ${ar ? 'تكليف' : 'tasks'}</span>
          </div>
          <div class="dag-grid">
            ${filtered.map((c) => {
              const isLocked = c.status === 'locked';
              const nodeCls = isLocked ? 'locked' : (c.status.startsWith('completed') || c.status === 'bypassed_placement' ? 'completed' : (c.status === 'in_progress' ? 'in-progress' : ''));
              return `
                <div class="dag-node ${nodeCls}" data-action="${isLocked ? 'preview-locked' : 'open-stage'}" data-id="${c.id}">
                  <div class="flex-between" style="margin-bottom:0.6rem;">
                    <span style="width:46px;height:46px;border-radius:13px;background:${c.color};color:#fff;display:grid;place-items:center;flex-shrink:0;">${c.icon}</span>
                    <span class="badge ${c.classification === 'main' ? 'badge-accent' : 'badge-neutral'}">${c.classification === 'main' ? 'Main' : 'Extra'}</span>
                  </div>
                  <strong style="display:block;margin-bottom:0.25rem;">${L(c.name)}</strong>
                  <div class="text-xs muted" style="margin-bottom:0.6rem;">${c.lessons}L / ${c.assignments}A</div>
                  ${statusBadge(c.status)}
                  <div class="text-xs muted" style="margin-top:0.6rem;padding-top:0.5rem;border-top:1px dashed var(--border);">
                    ${c.prerequisites.length ? `↑ ${ar ? 'يعتمد على:' : 'Prereq:'} ${c.prerequisites.join(' + ').toUpperCase()}` : `★ ${ar ? 'نقطة بداية مفتوحة' : 'Open Entry Node'}`}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `}
    `;
  }

  function renderStage() {
    const ar = isAr();
    const c = DATA.courses.find((x) => x.id === STATE.selectedStageId) || DATA.courses[2];
    const pct = Math.round((c.completedLessons / c.lessons) * 100);

    return `
      <div class="page-header">
        <div>
          <div class="flex-center" style="margin-bottom:0.35rem;">
            <button type="button" class="btn btn-sm" data-nav="roadmap">← ${ar ? 'العودة للخارطة' : 'Back to Roadmap'}</button>
            <span class="badge badge-neutral">${ar ? `إصدار المحتوى ${c.version}` : `Content ${c.version}`}</span>
            ${statusBadge(c.status)}
          </div>
          <h1 style="display:flex;align-items:center;gap:0.65rem;">
            <span style="width:54px;height:54px;border-radius:15px;background:${c.color};color:#fff;display:inline-grid;place-items:center;flex-shrink:0;">${c.icon}</span>
            ${L(c.name)} — ${L(c.subtitle)}
          </h1>
        </div>
        <div class="flex-center">
          <select class="select" style="width:auto;" data-action="switch-stage" aria-label="اختر مرحلة">
            ${DATA.courses.map((item) => `<option value="${item.id}" ${item.id === c.id ? 'selected' : ''}>${item.order}. ${L(item.name)}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-soft" data-nav="placement">${IC("shield", true)} ${ar ? 'اختبار Placement للتجاوز' : 'Placement Bypass'}</button>
        </div>
      </div>

      <div class="grid-main-side">
        <div class="stack-md">
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">${IC("folder", true)} ${ar ? 'مجموعات الدروس والتكليفات المرتبطة' : 'Lesson Groups & Grouped Assignments'}</h3>
                <p class="card-subtitle">${ar ? 'التكليفات مجمّعة بنطاق دروسها الحقيقي تمامًا كما في موقع أكاديمية الزيرو.' : 'Assignments are grouped by their real lesson ranges as published on Elzero.'}</p>
              </div>
              <span class="text-xs mono muted">${c.sourceLabel}</span>
            </div>
            <div class="stack-sm">
              ${c.groups.map((g) => `
                <div class="card" style="background:var(--surface-subtle);padding:0.95rem 1.05rem;">
                  <div class="flex-between" style="margin-bottom:0.45rem;">
                    <div>
                      <span class="badge badge-neutral mono" style="margin-inline-end:0.4rem;">${ar ? `الدروس ${g.range}` : `Lessons ${g.range}`}</span>
                      <strong>${L(g.title)}</strong>
                    </div>
                    ${statusBadge(g.status)}
                  </div>
                  <div class="flex-between text-xs muted">
                    <span>${IC("book", true)} ${g.lessons} ${ar ? 'دروس' : 'lessons'} • ' + IC('code', true) + ' ${g.assignments} ${ar ? 'تكليفات' : 'assignments'}</span>
                    <div class="flex-center">
                      <button type="button" class="btn btn-sm" data-nav="lesson">${IC("play", true)} ${ar ? 'الدروس' : 'Lessons'}</button>
                      <button type="button" class="btn btn-primary btn-sm" data-nav="assignment">${IC("code", true)} ${ar ? 'التكليفات' : 'Tasks'}</button>
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="stack-md">
          <div class="card">
            <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("note", true)} ${ar ? 'شروط إكمال المرحلة' : 'Stage Completion Requirements'}</h3>
            <div class="stack-sm text-sm">
              <div class="flex-between">
                <span>${ar ? 'الدروس المطلوبة (المصدر: الزيرو)' : 'Required Lessons (Source: Elzero)'}</span>
                <strong>${c.completedLessons} / ${c.lessons}</strong>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:${c.color};"></div></div>
              <div class="flex-between" style="margin-top:0.5rem;">
                <span>${ar ? 'التكليفات المطلوبة (المصدر: الزيرو)' : 'Required Assignments (Elzero)'}</span>
                <strong>${c.passedAssignments} / ${c.assignments}</strong>
              </div>
              <div class="divider"></div>
              <div class="flex-between">
                <span>${ar ? 'مشروع مصغر (إضافة المنصة)' : 'Mini-Project (Platform Addition)'}</span>
                <span class="badge badge-warning">${ar ? 'مطلوب للبديل' : 'Required'}</span>
              </div>
              <div class="flex-between">
                <span>${ar ? 'اختبار الزيرو الرسمي' : 'Official Elzero Test'}</span>
                ${c.hasOfficialTest
                  ? `<button type="button" class="btn btn-sm" data-nav="assessment">${ar ? 'متاح ←' : 'Available →'}</button>`
                  : `<span class="badge badge-info">${ar ? 'غير متوفر ← سياسة بديلة' : 'Unavailable → Alternative'}</span>`}
              </div>
            </div>
          </div>

          <div class="banner info">
            <div class="text-xs">
              <strong>${ar ? 'سياسة الإكمال البديل:' : 'Alternative Completion Policy:'}</strong>
              ${ar ? 'عند عدم توفر اختبار رسمي للزيرو، تُكمل المرحلة عبر التكليفات والمشروع المطلوب بحالة Alternative Completion دون الادعاء بـ Verified Mastery.' : 'When no official Elzero test exists, completing required tasks & project grants Alternative Completion without claiming Verified Mastery.'}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderLesson() {
    const ar = isAr();
    const noteStatusLabels = {
      saved: { cls: 'badge-success', text: ar ? '✓ محفوظ سحابيًا' : '✓ Saved to Cloud' },
      saving: { cls: 'badge-info', text: ar ? '⟳ جارٍ الحفظ...' : '⟳ Saving...' },
      offline: { cls: 'badge-warning', text: ar ? '⚠ مسودة محلية (لا اتصال)' : '⚠ Local Draft (Offline)' },
      conflict: { cls: 'badge-danger', text: ar ? '' + IC('bolt', true) + ' تعارض بين جهازين!' : '' + IC('bolt', true) + ' 2-Device Sync Conflict!' }
    };
    const ns = noteStatusLabels[STATE.noteStatus];

    return `
      <div class="flex-between" style="margin-bottom:1rem;">
        <div>
          <div class="text-xs muted">Roadmap / JavaScript (v1.2) / ${ar ? 'مجموعة DOM (86–93)' : 'DOM Group (86–93)'}</div>
          <h1 style="margin:0.15rem 0 0;font-size:1.35rem;">${ar ? 'الدرس #88 — التحقق من السمات وأحداث DOM' : 'Lesson #88 — Check Attributes & DOM Events'}</h1>
        </div>
        <div class="flex-center" style="flex-wrap:wrap;">
          <button type="button" class="btn btn-sm ${STATE.focusMode ? 'btn-primary' : ''}" data-action="toggle-focus">
            ${STATE.focusMode ? (ar ? '✕ إنهاء وضع التركيز' : '✕ Exit Focus Mode') : (ar ? '' + IC('focus', true) + ' وضع التركيز Focus Mode' : '' + IC('focus', true) + ' Focus Mode')}
          </button>
          <button type="button" class="btn btn-sm" data-action="toggle-embed">
            ${STATE.embedUnavailable ? (ar ? 'إظهار المشغل' : 'Show Player') : (ar ? 'محاكاة تعذر التضمين' : 'Simulate Embed Error')}
          </button>
        </div>
      </div>

      <div class="workspace-grid ${STATE.focusMode ? 'focus-active' : ''}">
        <div class="card ws-outline" style="padding:1rem;">
          <div class="flex-between" style="margin-bottom:0.75rem;">
            <strong class="text-sm">${ar ? 'محتوى المجموعة (86–93)' : 'Group Outline (86–93)'}</strong>
            <span class="badge badge-accent">3/8</span>
          </div>
          <div class="stack-sm">
            ${[
              { n: 86, t: ar ? 'مقدمة DOM واختيار العناصر' : 'What is DOM & Selectors', done: true },
              { n: 87, t: ar ? 'جلب وتعديل المحتوى والسمات' : 'Get/Set Elements & Attributes', done: true },
              { n: 88, t: ar ? 'التحقق من السمات وأحداث DOM' : 'Check Attributes & Events', current: true },
              { n: 89, t: ar ? 'إنشاء وإضافة العناصر CreateElement' : 'Create & Append Elements', done: false },
              { n: 90, t: ar ? 'التدريب العملي: بطاقات المنتجات' : 'Product Cards Practice', done: false }
            ].map((l) => `
              <div style="padding:0.55rem 0.65rem;border-radius:8px;border:1px solid ${l.current ? 'var(--accent)' : 'var(--border)'};background:${l.current ? 'var(--accent-soft)' : 'var(--surface-subtle)'};font-size:0.82rem;cursor:pointer;" data-action="toast" data-msg="${ar ? `تم الانتقال إلى الدرس #${l.n}` : `Switched to Lesson #${l.n}`}">
                <div class="flex-between">
                  <span class="fw-bold">#${l.n}</span>
                  <span>${l.done ? '' + IC('check', true) + '' : l.current ? '' + IC('play', true) + '' : '○'}</span>
                </div>
                <div style="margin-top:0.15rem;">${l.t}</div>
              </div>
            `).join('')}
          </div>
          <div class="divider"></div>
          <button type="button" class="btn btn-soft btn-sm" style="width:100%;" data-nav="assignment">${IC("code", true)} ${ar ? 'تكليفات الدروس 86–93 (6 مهام)' : 'Assignments 86–93 (6 tasks)'}</button>
        </div>

        <div class="stack-md">
          ${STATE.embedUnavailable ? `
            <div class="video-stage" style="padding:2rem;text-align:center;justify-content:center;align-items:center;gap:0.8rem;">
              <div style="font-size:2.4rem;">${IC("tv", true)}</div>
              <h3 style="margin:0;">${ar ? 'تعذر تضمين مشغل YouTube حاليًا' : 'YouTube Embed Unavailable'}</h3>
              <p class="text-sm" style="color:rgba(255,255,255,0.78);max-width:44ch;margin:0;">${ar ? 'يمكنك مشاهدة الدرس مباشرة من مصدره الرسمي على YouTube ثم العودة لتسجيل ملاحظاتك وحل التكليف.' : 'Watch directly on the official YouTube source, then return here for notes and practice.'}</p>
              <button type="button" class="btn btn-primary" data-action="toast" data-msg="${ar ? 'فتح رابط المصدر الأصلي على YouTube (محاكاة)' : 'Opening original YouTube link (simulated)'}">↗ ${ar ? 'فتح الفيديو على YouTube الأصلي' : 'Open Original Video on YouTube'}</button>
            </div>
          ` : `
            <div class="video-stage">
              <div class="flex-between" style="padding:0.85rem 1.1rem;background:linear-gradient(to bottom,rgba(0,0,0,0.72),transparent);">
                <span class="badge" style="background:rgba(255,255,255,0.16);color:#fff;">YouTube Official Player</span>
                <span class="text-xs" style="opacity:0.85;">Elzero Web School • 14:22</span>
              </div>
              <button type="button" class="video-play-btn" aria-label="Play Video" data-action="toast" data-msg="${ar ? 'تشغيل الفيديو الرسمي (لا تُمنح XP للمشاهدة التزامًا بسياسة YouTube)' : 'Playing official video (0 XP for watching per YouTube policy)'}">▶</button>
              <div class="flex-between" style="padding:0.85rem 1.1rem;background:linear-gradient(to top,rgba(0,0,0,0.78),transparent);font-size:0.78rem;">
                <span>04:12 / 14:22</span>
                <span>CC • 1080p • ⚙️ • ⛶</span>
              </div>
            </div>
          `}

          <div class="card">
            <div class="flex-between" style="margin-bottom:0.85rem;">
              <div class="flex-center" style="flex-wrap:wrap;">
                <button type="button" class="btn ${STATE.lessonCompleted ? 'btn-primary' : ''}" data-action="toggle-lesson-done">
                  ${STATE.lessonCompleted ? (ar ? '✓ مُعلن كمكتمل (إقرار ذاتي)' : '✓ Marked Complete (Self-Reported)') : (ar ? '○ إعلان إكمال الدرس (0 XP)' : '○ Mark Lesson Complete (0 XP)')}
                </button>
                <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'تمت إضافة الدرس لقائمة المراجعة الدورية' : 'Added to Spaced Review Queue'}">' + IC('bookmark', true) + ' ${ar ? 'مراجعة لاحقًا' : 'Review Later'}</button>
              </div>
              <div class="flex-center">
                <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'الدرس السابق #87' : 'Previous Lesson #87'}">${ar ? '→ السابق' : '← Prev'}</button>
                <button type="button" class="btn btn-soft btn-sm" data-action="toast" data-msg="${ar ? 'الدرس التالي #89' : 'Next Lesson #89'}">${ar ? 'التالي ←' : 'Next →'}</button>
              </div>
            </div>
            <div class="text-xs muted">
              ⓘ ${ar ? 'سياسة YouTube والنزاهة التعليمية: تشغيل الفيديو أو إعلان إكمال الدرس إشارة تنظيمية فقط (0 XP) ولا يثبت الفهم؛ تحصل على النقاط والتحقق عبر التكليفات والمشاريع.' : 'YouTube Policy & Integrity: Watching or marking a lesson complete yields 0 XP and is self-reported; earn XP & evidence via assignments & projects.'}
            </div>
          </div>
        </div>

        <div class="card">
          <div class="flex-between" style="margin-bottom:0.65rem;">
            <strong class="text-sm">${IC("note", true)} ${ar ? 'ملاحظاتك الخاصة' : 'Private Notes'}</strong>
            <span class="badge ${ns.cls}">${ns.text}</span>
          </div>
          <textarea class="textarea" id="lesson-note-input" aria-label="ملاحظات الدرس" style="min-height:175px;">${STATE.noteText}</textarea>

          ${STATE.noteStatus === 'conflict' ? `
            <div class="banner danger" style="margin-top:0.75rem;padding:0.7rem;">
              <div class="text-xs">
                <strong>${ar ? 'تم اكتشاف نسخة أحدث من جهاز آخر (iPhone):' : 'Newer revision detected from another device:'}</strong>
                <div style="margin:0.35rem 0;font-style:italic;">"تذكر الفرق بين e.target و e.currentTarget داخل Event Bubbling"</div>
                <div class="flex-center" style="margin-top:0.45rem;">
                  <button type="button" class="btn btn-sm btn-primary" data-action="resolve-conflict">${ar ? 'دمج النسختين' : 'Merge Both'}</button>
                  <button type="button" class="btn btn-sm" data-action="resolve-conflict">${ar ? 'الاحتفاظ بنسختي' : 'Keep Mine'}</button>
                </div>
              </div>
            </div>
          ` : ''}

          <div class="divider"></div>
          <div class="text-xs muted" style="margin-bottom:0.45rem;">${ar ? 'محاكاة حالات الحفظ (PRD §4):' : 'Simulate Save States (PRD §4):'}</div>
          <div class="flex-center" style="flex-wrap:wrap;gap:0.35rem;">
            <button type="button" class="btn btn-sm" data-action="note-state" data-val="saved">${ar ? 'محفوظ' : 'Saved'}</button>
            <button type="button" class="btn btn-sm" data-action="note-state" data-val="saving">${ar ? 'جارٍ الحفظ' : 'Saving'}</button>
            <button type="button" class="btn btn-sm" data-action="note-state" data-val="offline">${ar ? 'بدون نت' : 'Offline'}</button>
            <button type="button" class="btn btn-sm btn-danger" data-action="note-state" data-val="conflict">${ar ? 'تعارض جهازين' : 'Conflict'}</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderAssignment() {
    const ar = isAr();
    const sampleCode = [
      '// Solution: Dynamic DOM Card',
      'function verifyCard(cardEl) {',
      '  cardEl.dataset.verified = "true";',
      '  return "DOM Event Verified";',
      '}'
    ].join('\n');

    return `
      <div class="page-header">
        <div>
          <div class="flex-center" style="margin-bottom:0.3rem;">
            <span class="badge badge-neutral mono">JS Lessons 86–93</span>
            <span class="badge badge-warning">${ar ? 'متوسط' : 'Medium'}</span>
            <span class="badge badge-accent">+20 XP (${ar ? 'عند النجاح المعتمد' : 'On Verified Pass'})</span>
          </div>
          <h1>${ar ? 'تكليف #88 — توليد عناصر DOM والتفاعل مع الأحداث' : 'Assignment #88 — Dynamic DOM & Event Handling'}</h1>
        </div>
        ${statusBadge(STATE.assignmentStatus)}
      </div>

      <div class="grid-main-side">
        <div class="stack-md">
          <div class="tabs">
            <button type="button" class="tab-btn ${STATE.assignmentTab === 'editor' ? 'active' : ''}" data-action="assign-tab" data-val="editor">' + IC('code', true) + ' ${ar ? 'محرر الكود داخل المتصفح (Sandbox)' : 'In-Browser Code Editor (Sandbox)'}</button>
            <button type="button" class="tab-btn ${STATE.assignmentTab === 'github' ? 'active' : ''}" data-action="assign-tab" data-val="github">' + IC('link', true) + ' ${ar ? 'تسليم رابط GitHub / يدوي' : 'GitHub Repo / Manual Submission'}</button>
          </div>

          ${STATE.assignmentTab === 'editor' ? `
            <div class="code-editor-shell">
              <div class="code-editor-bar">
                <span class="mono text-xs">solution.js (Isolated Sandbox Worker)</span>
                <div class="flex-center">
                  <button type="button" class="proto-btn" data-action="toggle-preview-sim">▶ ${ar ? 'معاينة التفاعل' : 'Test Interaction'}</button>
                  <button type="button" class="proto-btn active" data-action="run-grader">✓ ${ar ? 'تشغيل الفحص الآلي المعزول' : 'Run Isolated Auto-Grader'}</button>
                </div>
              </div>
              <textarea id="code-editor-area" class="code-textarea" spellcheck="false">${sampleCode}</textarea>
              <div style="background:#0c1411;padding:0.45rem 0.9rem;font-size:0.75rem;color:#93aba0;border-top:1px solid #243930;">
                ${ar ? 'المعاينة الحية المعزولة (بدون أسرار أو شبكة):' : 'Live Isolated Preview (No secrets / No network):'}
              </div>
              <div style="background:#ffffff;color:#13221d;padding:1.25rem;">
                <div style="border:2px solid #146348;border-radius:12px;padding:1rem;max-width:360px;">
                  <h3 style="margin:0 0 0.5rem;">${STATE.previewClicked ? 'DOM Event Verified ✓' : 'Elzero DOM Task #88'}</h3>
                  <button type="button" class="btn btn-primary btn-sm" data-action="toggle-preview-sim">${ar ? 'اختبر الحدث (Click)' : 'Trigger Click Event'}</button>
                </div>
              </div>
            </div>
          ` : `
            <div class="card">
              <h3 class="card-title" style="margin-bottom:0.5rem;">${IC("link", true)} ${ar ? 'تسليم رابط مستودع GitHub' : 'Submit GitHub Repository URL'}</h3>
              <p class="text-sm muted" style="margin:0 0 1rem;">${ar ? 'تذكير مهم (PRD §2): رفع رابط GitHub يُسجّل الحالة كـ Submitted فقط وليس Passed أو Verified حتى اجتياز الفحص أو المراجعة البشرية.' : 'Important (PRD §2): Submitting a GitHub link sets status to Submitted, not Passed or Verified, until checked or reviewed.'}</p>
              <label class="field-label">${ar ? 'رابط المستودع (SSRF-Protected)' : 'Repository URL (SSRF-Protected)'}</label>
              <input type="text" class="input mono" value="repo/elzero-js-dom-88" />
              <div class="flex-between" style="margin-top:1rem;">
                <span class="text-xs muted">${ar ? 'مهلة المراجعة اليدوية المتوقعة: 24–48 ساعة' : 'Expected manual review SLA: 24–48h'}</span>
                <button type="button" class="btn btn-primary" data-action="submit-github">${ar ? 'إرسال للمراجعة' : 'Submit for Review'}</button>
              </div>
            </div>
          `}

          ${STATE.assignmentStatus === 'passed' ? `
            <div class="banner">
              <div>
                <strong>${IC("check", true)} ${ar ? 'اجتاز الحل جميع الاختبارات الحتمية (4/4)!' : 'Passed all 4/4 deterministic checks!'}</strong>
                <div class="text-xs" style="margin-top:0.2rem;">${ar ? 'تم تسجيل +20 XP مرة واحدة في سجل XP Ledger وتحديث تقدم مرحلة JavaScript.' : '+20 XP recorded once in XP Ledger and JavaScript stage progress updated.'}</div>
              </div>
            </div>
          ` : STATE.assignmentStatus === 'failed' ? `
            <div class="banner danger">
              <div>
                <strong>✕ ${ar ? 'فشل الاختبار #3: لم يتغير نص العنصر عند الضغط على الزر' : 'Test #3 Failed: Element text did not update on click'}</strong>
                <div class="text-xs" style="margin-top:0.2rem;">${ar ? 'تلميح: تحقق من ربط الحدث ثم أعد المحاولة.' : 'Hint: Verify event binding and retry.'}</div>
              </div>
            </div>
          ` : ''}
        </div>

        <div class="stack-md">
          <div class="card">
            <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("note", true)} ${ar ? 'معايير التقييم (Rubric)' : 'Grading Rubric'}</h3>
            <div class="stack-sm text-sm">
              <div class="flex-between"><span>1. ${ar ? 'بنية DOM دلالية صحيحة' : 'Valid Semantic DOM'}</span><span class="badge badge-success">25%</span></div>
              <div class="flex-between"><span>2. ${ar ? 'معالجة الحدث بدون أخطاء Console' : 'Error-free Event Handler'}</span><span class="badge badge-success">35%</span></div>
              <div class="flex-between"><span>3. ${ar ? 'فصل الكود عن HTML' : 'Clean JS Separation'}</span><span class="badge badge-neutral">20%</span></div>
              <div class="flex-between"><span>4. ${ar ? 'حالات الحافة والإتاحة' : 'Edge Cases & A11y'}</span><span class="badge badge-neutral">20%</span></div>
            </div>
          </div>

          <div class="card">
            <div class="text-xs fw-bold muted" style="margin-bottom:0.5rem;">${ar ? 'محاكاة جميع حالات التسليم (PRD §4):' : 'Simulate All Submission States:'}</div>
            <div class="flex-center" style="flex-wrap:wrap;gap:0.35rem;">
              ${['draft', 'checking', 'passed', 'failed', 'manual_pending', 'self_reported'].map((st) => `
                <button type="button" class="btn btn-sm ${STATE.assignmentStatus === st ? 'btn-primary' : ''}" data-action="assign-status" data-val="${st}">${st}</button>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderAssessment() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'اختبار التعلم الرسمي (المصدر: الزيرو)' : 'Official Learning Assessment (Source: Elzero)'}</div>
          <h1>${ar ? 'توثيق الاختبار الرسمي لمرحلة HTML / CSS' : 'Official Assessment Record — HTML / CSS'}</h1>
          <p>${ar ? 'المنصة لا تنسخ أسئلة الزيرو ولا تطلب بيانات دخولك؛ بل تربطك بالمصدر الرسمي وتوضح مستوى الثقة في النتيجة بصدق.' : 'We never scrape Elzero questions or ask for credentials; we link to the official source and honestly display verification trust levels.'}</p>
        </div>
        <div class="tabs">
          <button type="button" class="tab-btn ${STATE.assessmentState === 'available' ? 'active' : ''}" data-action="assess-state" data-val="available">${ar ? 'متاح' : 'Available'}</button>
          <button type="button" class="tab-btn ${STATE.assessmentState === 'unavailable' ? 'active' : ''}" data-action="assess-state" data-val="unavailable">${ar ? 'غير متوفر (بديل)' : 'Unavailable (Alt)'}</button>
          <button type="button" class="tab-btn ${STATE.assessmentState === 'self_reported' ? 'active' : ''}" data-action="assess-state" data-val="self_reported">${ar ? 'إقرار ذاتي' : 'Self-Reported'}</button>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="flex-between" style="margin-bottom:0.85rem;">
            <h3 class="card-title">${IC("link", true)} ${ar ? 'المصدر الرسمي للاختبار' : 'Official Assessment Source'}</h3>
            <span class="badge ${STATE.assessmentState === 'unavailable' ? 'badge-warning' : 'badge-info'}">
              ${STATE.assessmentState === 'unavailable' ? (ar ? 'لا يوجد اختبار رسمي' : 'No Official Test') : (ar ? 'خارجي — بدون API' : 'External — No API')}
            </span>
          </div>
          ${STATE.assessmentState === 'unavailable' ? `
            <div class="banner warning">
              <div class="text-sm">
                <strong>${ar ? 'تطبيق سياسة الإكمال البديل:' : 'Alternative Completion Policy Active:'}</strong>
                ${ar ? 'لعدم توفر اختبار رسمي لهذه المرحلة، يمكنك إكمالها عبر اجتياز التكليفات المطلوبة + المشروع المصغر المحدد في صفحة المرحلة.' : 'Because no official test is published for this stage, complete the required assignments + mini-project to unlock the next stage.'}
              </div>
            </div>
          ` : `
            <p class="text-sm muted">${ar ? 'أدّ الاختبار مباشرة على موقع أكاديمية الزيرو ثم وثّق نتيجتك هنا كإقرار ذاتي لتنظيم تقدمك.' : 'Take the assessment on Elzero Web School, then record your score here as self-reported.'}</p>
            <div class="card" style="background:var(--surface-subtle);margin:0.85rem 0;">
              <div class="text-xs muted">${ar ? 'المرجع الرسمي:' : 'Official Reference:'}</div>
              <div class="mono text-sm fw-bold">elzero.org/study/html-2021-study-plan</div>
            </div>
            <button type="button" class="btn btn-soft" data-action="toast" data-msg="${ar ? 'فتح صفحة الاختبار الرسمي للزيرو (محاكاة)' : 'Opening official Elzero assessment page (simulated)'}">↗ ${ar ? 'فتح الاختبار في المصدر الأصلي' : 'Open Official Source'}</button>
          `}
        </div>

        <div class="card">
          <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("note", true)} ${ar ? 'توثيق النتيجة الخارجية' : 'Record External Result'}</h3>
          <label class="field-label">${ar ? 'الدرجة التي حصلت عليها (%)' : 'Your Score (%)'}</label>
          <input type="number" class="input" value="92" min="0" max="100" style="margin-bottom:0.85rem;" />
          <div class="banner info" style="margin-bottom:1rem;font-size:0.8rem;">
            <div>${ar ? 'تُسجل هذه النتيجة بحالة Self-Reported (إقرار ذاتي) ولا تُسمى Verified إلا بوجود تكامل رسمي أو اختبار Placement من المنصة.' : 'Recorded strictly as Self-Reported — never labeled Verified without official integration or platform Placement.'}</div>
          </div>
          <button type="button" class="btn btn-primary" data-action="assess-state" data-val="self_reported">${ar ? 'حفظ كإقرار ذاتي' : 'Save as Self-Reported'}</button>
        </div>
      </div>
    `;
  }

  function renderPlacement() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'اختبار إثبات المستوى من تأليف المنصة (PRD §22.1)' : 'Platform-Authored Placement Exam (PRD §22.1)'}</div>
          <h1>${ar ? 'اختبار Placement — مرحلة JavaScript' : 'Placement Exam — JavaScript Stage'}</h1>
          <p>${ar ? 'اجتز النظري والعملي لفتح مرحلة Reactjs مباشرة بدليل platform_verified دون الحاجة لمشاهدة الدروس السابقة.' : 'Pass Theory & Practical to unlock Reactjs atomically with platform_verified evidence.'}</p>
        </div>
        <div class="tabs">
          <button type="button" class="tab-btn ${STATE.placementTab === 'intro' ? 'active' : ''}" data-action="pl-tab" data-val="intro">1. ${ar ? 'الشروط والحدود' : 'Rules & Scope'}</button>
          <button type="button" class="tab-btn ${STATE.placementTab === 'exam' ? 'active' : ''}" data-action="pl-tab" data-val="exam">2. ${ar ? 'واجهة الاختبار' : 'Live Exam'}</button>
          <button type="button" class="tab-btn ${STATE.placementTab === 'result' ? 'active' : ''}" data-action="pl-tab" data-val="result">3. ${ar ? 'النتائج والانتظار' : 'Results & Cooldown'}</button>
        </div>
      </div>

      ${STATE.placementTab === 'intro' ? `
        <div class="grid-3" style="margin-bottom:1.25rem;">
          <div class="card" style="text-align:center;">
            <div class="text-xs muted">${ar ? 'الحد الإجمالي المعتمد' : 'Required Overall'}</div>
            <div style="font-size:2rem;font-weight:900;color:var(--accent);">≥ 80%</div>
            <div class="text-xs muted">${ar ? 'أوزان مبدئية 40% نظري / 60% عملي' : 'Candidate weights 40/60'}</div>
          </div>
          <div class="card" style="text-align:center;">
            <div class="text-xs muted">${ar ? 'الحد الأدنى للنظري' : 'Minimum Theory'}</div>
            <div style="font-size:2rem;font-weight:900;color:var(--info);">≥ 60%</div>
            <div class="text-xs muted">${ar ? 'شرط مستقل — لا يُعوّض بالعملي' : 'Independent floor'}</div>
          </div>
          <div class="card" style="text-align:center;">
            <div class="text-xs muted">${ar ? 'الحد الأدنى للعملي' : 'Minimum Practical'}</div>
            <div style="font-size:2rem;font-weight:900;color:var(--purple);">≥ 70%</div>
            <div class="text-xs muted">${ar ? 'فحص آلي + Rubric ومراجعة عند الحاجة' : 'Auto + Rubric + Human escalation'}</div>
          </div>
        </div>
        <div class="card">
          <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("note", true)} ${ar ? 'سياسة المحاولة والنزاهة' : 'Attempt & Integrity Policy'}</h3>
          <ul class="text-sm muted" style="margin:0 0 1.25rem;padding-inline-start:1.25rem;">
            <li>${ar ? 'عند الرسوب: تُعرض نقاط الضعف وتُفتح إعادة المحاولة بعد 24 ساعة (محسوبة على الخادم).' : 'On fail: Review hints are shown and retry opens after 24 hours (server-enforced).'}</li>
            <li>${ar ? 'النجاح يمنح +30 XP للاختبار فقط ويفتح المرحلة التالية ذريًا، ولا يعلّم الدروس المتجاوزة كمكتملة.' : 'Passing awards +30 XP for the exam only & unlocks next stage without marking skipped lessons done.'}</li>
            <li>${ar ? 'الأعطال التقنية في الفاحص لا تُحتسب كرسوب وتتيح الاستئناف الآمن.' : 'Technical grader outages never count as a learner failure.'}</li>
          </ul>
          <button type="button" class="btn btn-primary btn-lg" data-action="pl-tab" data-val="exam">${IC("shield", true)} ${ar ? 'بدء محاولة Placement الآن (45 دقيقة)' : 'Start Placement Attempt (45 mins)'}</button>
        </div>
      ` : STATE.placementTab === 'exam' ? `
        <div class="grid-2">
          <div class="card">
            <div class="flex-between" style="margin-bottom:0.75rem;">
              <span class="badge badge-info">${ar ? 'القسم النظري (40%)' : 'Theory Section (40%)'}</span>
              <span class="mono text-sm fw-bold">${IC("planner", true)} 41:18</span>
            </div>
            <p class="fw-bold">${ar ? 'س1: ما ترتيب تنفيذ Microtasks مقابل Macrotasks في JavaScript Event Loop؟' : 'Q1: What is the execution order of Microtasks vs Macrotasks in JS Event Loop?'}</p>
            <div class="stack-sm" style="margin-top:0.85rem;">
              <label class="card" style="padding:0.65rem;cursor:pointer;"><input type="radio" name="q1" /> Sync → Macrotask → Microtask</label>
              <label class="card" style="padding:0.65rem;cursor:pointer;border-color:var(--accent);background:var(--accent-soft);"><input type="radio" name="q1" checked /> Sync → Microtask (Promise) → Macrotask (Timer)</label>
              <label class="card" style="padding:0.65rem;cursor:pointer;"><input type="radio" name="q1" /> Macrotask → Sync → Microtask</label>
            </div>
          </div>

          <div class="card">
            <div class="flex-between" style="margin-bottom:0.75rem;">
              <span class="badge badge-purple">${ar ? 'القسم العملي (60%)' : 'Practical Challenge (60%)'}</span>
              <span class="badge badge-neutral">Isolated Grader</span>
            </div>
            <p class="text-sm fw-bold" style="margin:0 0 0.65rem;">${ar ? 'اكتب دالة groupBy(items, key) تجمّع مصفوفة كائنات حسب مفتاح محدد بدون تعديل المصفوفة الأصلية.' : 'Implement groupBy(items, key) without mutating the original array.'}</p>
            <textarea class="code-textarea" style="min-height:165px;border-radius:10px;">function groupBy(items, key) {\n  return items.reduce((acc, item) => {\n    const k = item[key];\n    (acc[k] = acc[k] || []).push(item);\n    return acc;\n  }, {});\n}</textarea>
            <div class="flex-between" style="margin-top:0.9rem;">
              <span class="text-xs muted">${ar ? 'نسخة الاختبار المثبتة: js-pl-v1.2' : 'Pinned version: js-pl-v1.2'}</span>
              <button type="button" class="btn btn-primary" data-action="pl-tab" data-val="result">${ar ? 'تسليم الاختبار وعرض النتيجة' : 'Submit & View Result'}</button>
            </div>
          </div>
        </div>
      ` : `
        <div class="card" style="margin-bottom:1rem;">
          <div class="flex-between" style="margin-bottom:1rem;">
            <strong>${ar ? 'محاكاة حالات النتيجة (PRD AC-18, AC-19, AC-20):' : 'Simulate Result States (AC-18, AC-19, AC-20):'}</strong>
            <div class="tabs">
              <button type="button" class="tab-btn ${STATE.placementResultMode === 'pass' ? 'active' : ''}" data-action="pl-res" data-val="pass">${ar ? 'نجاح وفتح المرحلة' : 'Pass & Unlock'}</button>
              <button type="button" class="tab-btn ${STATE.placementResultMode === 'partial_fail' ? 'active' : ''}" data-action="pl-res" data-val="partial_fail">${ar ? 'رسوب جزئي (85% لكن نظري 55%)' : 'Partial Fail (85% / Theory 55%)'}</button>
              <button type="button" class="tab-btn ${STATE.placementResultMode === 'pending' ? 'active' : ''}" data-action="pl-res" data-val="pending">${ar ? 'انتظار مراجعة بشرية' : 'Pending Review'}</button>
            </div>
          </div>

          ${STATE.placementResultMode === 'pass' ? `
            <div class="banner" style="margin-bottom:1rem;">
              <div>
                <strong>${IC("award", true)} ${ar ? 'تهانينا! اجتزت Placement بنجاح — تم فتح مرحلة Reactjs ذريًا' : 'Passed! Reactjs Stage Unlocked Atomically'}</strong>
                <div class="text-xs" style="margin-top:0.25rem;">${ar ? 'الإجمالي: 87% • النظري: 82% (≥60%) • العملي: 90% (≥70%) • +30 XP للاختبار فقط • دليل: platform_verified' : 'Total: 87% • Theory: 82% • Practical: 90% • +30 XP • Evidence: platform_verified'}</div>
              </div>
              <button type="button" class="btn btn-primary btn-sm" data-nav="roadmap">${ar ? 'الانتقال إلى Reactjs' : 'Go to Reactjs'}</button>
            </div>
          ` : STATE.placementResultMode === 'partial_fail' ? `
            <div class="banner danger" style="margin-bottom:1rem;">
              <div>
                <strong>✕ ${ar ? 'لم يتحقق شرط النجاح المركب (AC-19)' : 'Composite Pass Floor Not Met (AC-19)'}</strong>
                <div class="text-xs" style="margin-top:0.25rem;">${ar ? 'الإجمالي: 85% (ناجح) • العملي: 95% (ناجح) • النظري: 55% (أقل من الحد الأدنى 60%) — لا تُفتح المرحلة.' : 'Total: 85% • Practical: 95% • Theory: 55% (Below 60% floor) — Stage stays locked.'}</div>
              </div>
              <span class="badge badge-danger mono">${IC("planner", true)} ${ar ? 'إعادة المحاولة بعد: 23:58:14' : 'Retry in: 23:58:14'}</span>
            </div>
            <div class="card" style="background:var(--surface-subtle);">
              <strong class="text-sm">${IC("bookmark", true)} ${ar ? 'توصيات المراجعة (بدون كشف بنك الأسئلة):' : 'Review Hints (No answer bank leaked):'}</strong>
              <ul class="text-xs muted" style="margin:0.4rem 0 0;padding-inline-start:1.2rem;">
                <li>${ar ? 'راجع الـ Event Loop وترتيب Microtasks مقابل Macrotasks (الدروس 169–175).' : 'Review Event Loop Microtasks vs Macrotasks (Lessons 169–175).'}</li>
                <li>${ar ? 'راجع سياق this وClosures (الدروس 64–70).' : 'Review this binding & Closures (Lessons 64–70).'}</li>
              </ul>
            </div>
          ` : `
            <div class="banner warning">
              <div>
                <strong>${IC("planner", true)} ${ar ? 'القسم العملي بانتظار مراجعة بشرية (pending_review — AC-20)' : 'Practical Pending Human Review (AC-20)'}</strong>
                <div class="text-xs" style="margin-top:0.25rem;">${ar ? 'النظري: 84% ✓ — العملي يحتاج تأكيد مراجع للـ Rubric. لن تُفتح المرحلة أو تُمنح الشارة قبل اعتماد المراجعة.' : 'Theory: 84% ✓ — Practical escalated for Rubric review. No unlock until approved.'}</div>
              </div>
            </div>
          `}
        </div>
      `}
    `;
  }

  return {
    welcome: renderWelcome,
    login: renderLogin,
    onboarding: renderOnboarding,
    dashboard: renderDashboard,
    roadmap: renderRoadmap,
    stage: renderStage,
    lesson: renderLesson,
    assignment: renderAssignment,
    assessment: renderAssessment,
    placement: renderPlacement
  };
};
