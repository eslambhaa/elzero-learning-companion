/* ==========================================================================
   Elzero Learning Companion — Prototype Core Controller & Router
   ========================================================================== */

(function () {
  const DATA = window.ELZERO_DATA;

  const STATE = {
    lang: 'ar',
    theme: 'light',
    palette: 'academy',
    reducedMotion: false,
    showMascot: true,
    screen: 'dashboard',
    selectedStageId: 'javascript',
    roadmapView: 'list',
    roadmapFilter: 'all',
    dashboardMode: 'active',
    focusMode: false,
    embedUnavailable: false,
    lessonCompleted: false,
    noteStatus: 'saved',
    noteText: 'ملاحظة: عند استخدام querySelectorAll يرجع NodeList يمكن عمل forEach عليها مباشرة، بعكس HTMLCollection.',
    assignmentTab: 'editor',
    assignmentStatus: 'draft',
    assessmentState: 'available',
    placementTab: 'intro',
    placementResultMode: 'pass',
    communityEligible: true,
    communityOptedIn: true,
    pseudonym: 'nile_coder',
    certPublicLink: true,
    certUnlockedPreview: true,
    timerSeconds: 25 * 60,
    timerRunning: false,
    timerInterval: null,
    onboardingStep: 1,
    onboardingPath: 'fresh',
    contentVersion: 'v1.2',
    mobileNavOpen: false,
    sidebarCollapsed: true,
    previewClicked: false,
    tourActive: false,
    tourStep: 0
  };

  const TOUR_STEPS = [
    { screen: 'welcome', ac: 'Landing', arTitle: '1. الاكتشاف والتعريف', enTitle: '1. Discovery & Landing', arDesc: 'بداية رحلة الزائر: توضيح أن المنصة مجانية ومستقلة مع معاينة الـ 8 كورسات.', enDesc: 'Visitor entry: independent free notice & 8-course Front-End preview.' },
    { screen: 'login', ac: 'Auth / Privacy', arTitle: '2. تسجيل الدخول الآمن', enTitle: '2. Privacy-Safe Sign In', arDesc: 'دخول عبر Google/GitHub بدون نشر أي بيانات OAuth، أو التصفح كزائر.', enDesc: 'Google/GitHub OAuth with hidden identity, or guest browse.' },
    { screen: 'onboarding', ac: 'AC-01', arTitle: '3. الإعداد الأولي (3 خطوات)', enTitle: '3. Onboarding Wizard', arDesc: 'ضبط اللغة والوقت والهدف اليومي المزدوج، واختيار البداية أو Placement.', enDesc: 'Set language, timezone, dual daily goal, and entry path.' },
    { screen: 'dashboard', ac: 'AC-26', arTitle: '4. لوحة التحكم اليومية', enTitle: '4. Daily Dashboard', arDesc: 'زر كمّل التعلم، فصل Core عن Full Track، وحالات الطالب النشط/الجديد/العائد.', enDesc: 'Continue Learning, Core vs Full Track, and Active/New/Returning states.' },
    { screen: 'roadmap', ac: 'AC-02', arTitle: '5. خريطة المسار (قائمة + DAG)', enTitle: '5. Roadmap & Skill Tree', arDesc: 'جرّب التبديل لخريطة المهارات واضغط على Reactjs المقفولة لمعاينة القفل.', enDesc: 'Toggle Skill Tree DAG and click locked Reactjs for read-only preview.' },
    { screen: 'lesson', ac: 'AC-03 / AC-12', arTitle: '6. مساحة الدرس والملاحظات', enTitle: '6. Lesson Workspace', arDesc: '0 XP على المشاهدة، وضع Focus Mode، وحالات حفظ وتعارض الملاحظات بين جهازين.', enDesc: '0 XP watch policy, Focus Mode, embed fallback & 2-device note conflict.' },
    { screen: 'assignment', ac: 'AC-05 / AC-10', arTitle: '7. التطبيق ومحرر الكود', enTitle: '7. Assignment & Sandbox', arDesc: 'تشغيل الفحص الآلي المعزول، والتفريق بين تسليم رابط GitHub والقبول الفعلي.', enDesc: 'Run isolated auto-grader & inspect GitHub Submitted vs Passed states.' },
    { screen: 'placement', ac: 'AC-18–20', arTitle: '8. اختبار Placement العادل', enTitle: '8. Placement Exam', arDesc: 'شروط النجاح المركبة (80/60/70)، انتظار 24 ساعة عند الرسوب، وانتظار المراجعة.', enDesc: 'Composite 80/60/70 pass rule, 24h fail cooldown & pending review.' },
    { screen: 'community', ac: 'AC-22 / AC-25', arTitle: '9. المجتمع الاختياري (بوابة 50%)', enTitle: '9. Opt-In Community Gate', arDesc: 'جرّب تبديل بوابة 49.9% مقابل 54% Full Track، والاسم المستعار والانسحاب الفوري.', enDesc: 'Compare 49.9% hidden state vs 54% opt-in pseudonym & instant withdraw.' },
    { screen: 'certificate', ac: 'AC-23 / AC-24', arTitle: '10. التخرج والشهادة غير الرسمية', enTitle: '10. Full Track Certificate', arDesc: 'شهادة PDF واحدة لنهاية 100% Full Track فقط مع صفحة تحقق تحمي الخصوصية.', enDesc: 'Single unofficial PDF for 100% Full Track + privacy-safe public verifier.' }
  ];

  const L = (obj) => (typeof obj === 'string' ? obj : obj[STATE.lang] || obj.ar);
  const T = () => DATA.i18n[STATE.lang];
  const isAr = () => STATE.lang === 'ar';

  function showToast(msg) {
    const stack = document.getElementById('toast-stack');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = '✦ ' + msg;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3000);
  }

  function openModal(html) {
    const bd = document.getElementById('modal-backdrop');
    const dlg = document.getElementById('modal-dialog');
    dlg.innerHTML = html;
    bd.classList.add('open');
  }
  function closeModal() {
    document.getElementById('modal-backdrop').classList.remove('open');
  }

  function statusBadge(status) {
    const map = {
      completed_learning: { cls: 'badge-success', ar: 'مكتمل بالتعلم ✓', en: 'Learned & Completed ✓' },
      completed_alternative: { cls: 'badge-info', ar: 'إكمال بديل (مهام/مشاريع)', en: 'Alternative Completion' },
      bypassed_placement: { cls: 'badge-purple', ar: 'متجاوز بـ Placement موثق', en: 'Bypassed via Placement' },
      in_progress: { cls: 'badge-accent', ar: 'قيد التعلم', en: 'In Progress' },
      available: { cls: 'badge-neutral', ar: 'متاح للبدء', en: 'Available' },
      locked: { cls: 'badge-warning', ar: 'مقفول (معاينة فقط)', en: 'Locked (Preview Only)' },
      passed: { cls: 'badge-success', ar: 'ناجح ✓', en: 'Passed ✓' },
      failed: { cls: 'badge-danger', ar: 'يحتاج إعادة', en: 'Failed' },
      manual_pending: { cls: 'badge-warning', ar: 'بانتظار مراجعة بشرية', en: 'Pending Human Review' },
      reviewed_passed: { cls: 'badge-success', ar: 'معتمد بعد المراجعة ✓', en: 'Reviewed & Passed ✓' },
      self_reported: { cls: 'badge-neutral', ar: 'إقرار ذاتي (غير متحقق)', en: 'Self-Reported' },
      draft: { cls: 'badge-neutral', ar: 'مسودة', en: 'Draft' },
      checking: { cls: 'badge-info', ar: 'جارٍ الفحص المعزول...', en: 'Checking in Sandbox...' },
      bypassed: { cls: 'badge-purple', ar: 'متجاوز بالاختبار', en: 'Bypassed' },
      pending: { cls: 'badge-neutral', ar: 'قيد الانتظار', en: 'Pending' }
    };
    const item = map[status] || { cls: 'badge-neutral', ar: status, en: status };
    return `<span class="badge ${item.cls}">${L(item)}</span>`;
  }

  function svgRing(pct, color, label) {
    const r = 32;
    const c = 2 * Math.PI * r;
    const offset = c - (pct / 100) * c;
    return `
      <div class="ring-wrap">
        <svg width="78" height="78" viewBox="0 0 78 78" aria-hidden="true">
          <circle cx="39" cy="39" r="${r}" fill="none" stroke="var(--bg-elevated)" stroke-width="7"></circle>
          <circle cx="39" cy="39" r="${r}" fill="none" stroke="${color}" stroke-width="7"
            stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${offset}"></circle>
        </svg>
        <div class="ring-label">${label}</div>
      </div>
    `;
  }

  const MD_PATHS = {
    dashboard: '<rect x="3" y="3" width="7.5" height="7.5" rx="2.8"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2.8"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2.8"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2.8"/>',
    roadmap: '<path d="M8.6 4.2L4.2 6.2A1.8 1.8 0 0 0 3 7.9v10.7a1.5 1.5 0 0 0 2.1 1.4l3.9-1.7 5.4 2.2a1.8 1.8 0 0 0 1.4 0l4-1.8a1.8 1.8 0 0 0 1.2-1.7V6.3a1.5 1.5 0 0 0-2.1-1.4L15 6.6 9.6 4.2a1.8 1.8 0 0 0-1 0z"/><line x1="9" y1="4.5" x2="9" y2="18.2"/><line x1="15" y1="6.8" x2="15" y2="20.4"/>',
    planner: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v4.3a1 1 0 0 0 .45.83l2.8 1.87"/>',
    progress: '<rect x="3" y="4" width="18" height="16" rx="4.5"/><path d="M6.8 15.2l3.2-3.2 2.3 2.3 4.9-4.9"/><path d="M14.2 9.4h3v3"/>',
    achievements: '<path d="M6.5 4.5h11a1 1 0 0 1 1 1v3a5.5 5.5 0 0 1-5.5 5.5h-2A5.5 5.5 0 0 1 5.5 8.5v-3a1 1 0 0 1 1-1z"/><path d="M5.5 6.5H4a1 1 0 0 0-1 1v.8a3.2 3.2 0 0 0 3 3.2"/><path d="M18.5 6.5H20a1 1 0 0 1 1 1v.8a3.2 3.2 0 0 1-3 3.2"/><line x1="12" y1="14" x2="12" y2="19"/><line x1="8.5" y1="19.5" x2="15.5" y2="19.5"/>',
    community: '<path d="M15.5 20.5v-1.5a4 4 0 0 0-4-4h-5a4 4 0 0 0-4 4v1.5"/><circle cx="9" cy="7.5" r="3.8"/><path d="M21.5 20.5v-1.5a3.8 3.8 0 0 0-2.8-3.6"/><path d="M15.8 4a3.6 3.6 0 0 1 0 7"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.6"/>',
    shield: '<path d="M12 21.2c-4.6-1.8-7.8-5.3-7.8-10.2V6.8a2 2 0 0 1 1.25-1.85l5.8-2.3a2 2 0 0 1 1.5 0l5.8 2.3A2 2 0 0 1 19.8 6.8V11c0 4.9-3.2 8.4-7.8 10.2z"/><path d="M9.2 12.1 11 13.9l3.9-3.9"/>',
    lock: '<rect x="4" y="10.5" width="16" height="10.5" rx="3.8"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
    code: '<path d="M16.2 7.2 20.4 11.4a.85.85 0 0 1 0 1.2l-4.2 4.2"/><path d="M7.8 7.2 3.6 11.4a.85.85 0 0 0 0 1.2l4.2 4.2"/>',
    play: '<circle cx="12" cy="12" r="9"/><path d="M10.4 9.2a1 1 0 0 1 1.54-.84l4.3 2.8a1 1 0 0 1 0 1.68l-4.3 2.8a1 1 0 0 1-1.54-.84V9.2z"/>',
    book: '<path d="M4.5 18.2A2.8 2.8 0 0 1 7.3 15.5h11a1.2 1.2 0 0 0 1.2-1.2V5.2A2.2 2.2 0 0 0 17.3 3H7.3a2.8 2.8 0 0 0-2.8 2.8v12.4z"/><path d="M4.5 18.2A2.8 2.8 0 0 0 7.3 21h12"/>',
    note: '<rect x="4.5" y="3" width="15" height="18" rx="3.8"/><line x1="8.5" y1="8.5" x2="15.5" y2="8.5"/><line x1="8.5" y1="12.5" x2="15.5" y2="12.5"/><line x1="8.5" y1="16.5" x2="12.5" y2="16.5"/>',
    sync: '<path d="M20.5 11.5A8.5 8.5 0 0 0 6.2 5.9L4 8"/><path d="M4 4.5V8h3.5"/><path d="M3.5 12.5a8.5 8.5 0 0 0 14.3 5.6L20 16"/><path d="M20 19.5V16h-3.5"/>',
    flame: '<path d="M12.3 3.2c.3 3.2-2.8 5.2-2.8 8.8a4.8 4.8 0 0 0 9.6 0c0-2.7-1.6-4.6-2.7-6.2-.5 1.4-1.4 2.1-2.1 2.1-.6-1.8-.9-3.4-2-4.7z"/>',
    bolt: '<path d="M13.2 3.2 6.1 12.1a1.2 1.2 0 0 0 .95 1.9H11.5l-.8 5.8a1 1 0 0 0 1.78.74l7.1-8.9a1.2 1.2 0 0 0-.95-1.9H14.2l.8-5.8a1 1 0 0 0-1.8-.74z"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="M9 12.2 11 14.2l4.2-4.2"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l2.5-2.5a5 5 0 0 0-7.07-7.07l-1.5 1.5"/><path d="M14 11a5 5 0 0 0-7.54-.54l-2.5 2.5a5 5 0 0 0 7.07 7.07l1.5-1.5"/>',
    search: '<circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/>',
    calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="4"/><line x1="16" y1="2.5" x2="16" y2="6"/><line x1="8" y1="2.5" x2="8" y2="6"/><line x1="3.5" y1="10" x2="20.5" y2="10"/>',
    eye: '<path d="M2.6 12c1.8-3.6 5.2-6.5 9.4-6.5s7.6 2.9 9.4 6.5c-1.8 3.6-5.2 6.5-9.4 6.5S4.4 15.6 2.6 12z"/><circle cx="12" cy="12" r="3"/>',
    bookmark: '<path d="M18.5 19.6a1 1 0 0 1-1.56.83L12 17l-4.94 3.43a1 1 0 0 1-1.56-.83V6.5A3 3 0 0 1 8.5 3.5h7a3 3 0 0 1 3 3v13.1z"/>',
    flag: '<path d="M5 14.5c1.5-1 3.8-1 6.5 0s5 1 7.5 0V5.2c-2.5 1-4.8 1-7.5 0s-5-1-6.5 0v9.3z"/><line x1="5" y1="21" x2="5" y2="5"/>',
    palette: '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1.1"/><circle cx="15" cy="10" r="1.1"/><circle cx="12" cy="15" r="1.1"/>',
    award: '<circle cx="12" cy="8.5" r="5"/><path d="M8.6 13.6 7.4 20a1 1 0 0 0 1.48 1.05L12 19.2l3.12 1.85A1 1 0 0 0 16.6 20l-1.2-6.4"/>',
    folder: '<path d="M21 17.5A3 3 0 0 1 18 20.5H6a3 3 0 0 1-3-3v-10a3 3 0 0 1 3-3h3.6a2 2 0 0 1 1.6.8l1.2 1.6a2 2 0 0 0 1.6.8H18a3 3 0 0 1 3 3v6.8z"/>',
    warn: '<path d="M10.4 4.4a1.85 1.85 0 0 1 3.2 0l7.2 12.6a1.85 1.85 0 0 1-1.6 2.8H4.8a1.85 1.85 0 0 1-1.6-2.8L10.4 4.4z"/><line x1="12" y1="9.5" x2="12" y2="13.2"/><circle cx="12" cy="16.4" r=".6"/>',
    download: '<path d="M20 15.5v1.8A3.2 3.2 0 0 1 16.8 20.5H7.2A3.2 3.2 0 0 1 4 17.3v-1.8"/><path d="M8 11.2 11.3 14.5a1 1 0 0 0 1.4 0L16 11.2"/><line x1="12" y1="14.2" x2="12" y2="4"/>',
    focus: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/>',
    tree: '<circle cx="12" cy="5.2" r="2.5"/><circle cx="6.2" cy="18.8" r="2.5"/><circle cx="17.8" cy="18.8" r="2.5"/><line x1="11" y1="7.6" x2="7.2" y2="16.4"/><line x1="13" y1="7.6" x2="16.8" y2="16.4"/>',
    list: '<line x1="8.5" y1="6.5" x2="20" y2="6.5"/><line x1="8.5" y1="12" x2="20" y2="12"/><line x1="8.5" y1="17.5" x2="20" y2="17.5"/><circle cx="4.5" cy="6.5" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="17.5" r="1.2"/>',
    briefcase: '<rect x="3" y="7" width="18" height="13.5" rx="3.8"/><path d="M16 7V5.5A2.5 2.5 0 0 0 13.5 3h-3A2.5 2.5 0 0 0 8 5.5V7"/>',
    sparkle: '<path d="M12 3.5C12.8 8.2 15.8 11.2 20.5 12c-4.7.8-7.7 3.8-8.5 8.5-.8-4.7-3.8-7.7-8.5-8.5 4.7-.8 7.7-3.8 8.5-8.5z"/>',
    globe: '<circle cx="12" cy="12" r="9"/><line x1="3.2" y1="12" x2="20.8" y2="12"/><path d="M12 3.2a12.5 12.5 0 0 1 0 17.6"/><path d="M12 3.2a12.5 12.5 0 0 0 0 17.6"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="M15.4 8.6a.9.9 0 0 1 .25.9l-1.5 4.2a1.4 1.4 0 0 1-.85.85l-4.2 1.5a.9.9 0 0 1-1.15-1.15l1.5-4.2a1.4 1.4 0 0 1 .85-.85l4.2-1.5a.9.9 0 0 1 .9.25z"/>',
    sun: '<circle cx="12" cy="12" r="4.2" stroke-width="2.1"/><line x1="12" y1="3" x2="12" y2="4.8" stroke-width="2.2"/><line x1="12" y1="19.2" x2="12" y2="21" stroke-width="2.2"/><line x1="3" y1="12" x2="4.8" y2="12" stroke-width="2.2"/><line x1="19.2" y1="12" x2="21" y2="12" stroke-width="2.2"/><line x1="5.64" y1="5.64" x2="6.91" y2="6.91" stroke-width="2.2"/><line x1="17.09" y1="17.09" x2="18.36" y2="18.36" stroke-width="2.2"/><line x1="5.64" y1="18.36" x2="6.91" y2="17.09" stroke-width="2.2"/><line x1="17.09" y1="6.91" x2="18.36" y2="5.64" stroke-width="2.2"/>',
    moon: '<path d="M9.43 3.93A7.8 7.8 0 0 0 20.07 14.57 8.6 8.6 0 1 1 9.43 3.93z"/><path d="M16.5 4.4c.35 1.7 1.4 2.75 3.1 3.1-1.7.35-2.75 1.4-3.1 3.1-.35-1.7-1.4-2.75-3.1-3.1 1.7-.35 2.75-1.4 3.1-3.1z"/>',
    tv: '<rect x="3" y="5" width="18" height="13" rx="3.8"/><line x1="8.5" y1="20.5" x2="15.5" y2="20.5"/>',
    rocket: '<path d="M5.5 16.5c-1.4 1.1-1.9 3.8-1.9 3.8s2.7-.5 3.8-1.9c.7-.8.7-2-.1-2.8a2 2 0 0 0-1.8.9z"/><path d="M12.2 14.8l-3-3a20 20 0 0 1 2.2-3.9A12 12 0 0 1 20.8 3.2c0 2.7-.8 7.2-5.4 10.4a20 20 0 0 1-3.2 1.2z"/>',
    block: '<circle cx="12" cy="12" r="9"/><line x1="5.8" y1="5.8" x2="18.2" y2="18.2"/>',
    user: '<path d="M19.5 20.5v-1.5a4 4 0 0 0-4-4h-7a4 4 0 0 0-4 4v1.5"/><circle cx="12" cy="7.5" r="3.8"/>',
    close: '<line x1="6.5" y1="6.5" x2="17.5" y2="17.5"/><line x1="17.5" y1="6.5" x2="6.5" y2="17.5"/>'
  };

  function IC(name, sm) {
    const p = MD_PATHS[name] || MD_PATHS.sparkle;
    return `<svg class="md-icon${sm ? ' md-icon-sm' : ''}" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  }
  window.ELZERO_IC = IC;

  /* Paired Soft-Rounded Outline (Inactive) & True Inverted-Cutout Filled (Active) Icons */
  const MD_FILLED = {
    dashboard: '<path fill-rule="evenodd" d="M10.7 3.5L4.1 9A2.2 2.2 0 0 0 3.3 10.7V18.3A2.7 2.7 0 0 0 6 21h12a2.7 2.7 0 0 0 2.7-2.7v-7.6A2.2 2.2 0 0 0 19.9 9l-6.6-5.5a2.1 2.1 0 0 0-2.6 0zM9.8 15.5a1.2 1.2 0 0 1 1.2-1.2h2a1.2 1.2 0 0 1 1.2 1.2V21H9.8v-5.5z"/>',
    roadmap: '<defs><mask id="m-map"><rect width="24" height="24" fill="#fff"/><line x1="9" y1="3" x2="9" y2="21" stroke="#000" stroke-width="2" stroke-linecap="round"/><line x1="15" y1="3" x2="15" y2="21" stroke="#000" stroke-width="2" stroke-linecap="round"/></mask></defs><path mask="url(#m-map)" d="M8.5 3.7L4.2 5.7A1.8 1.8 0 0 0 3 7.4v11.1a1.7 1.7 0 0 0 2.4 1.5l3.6-1.6 5.5 2.2a1.8 1.8 0 0 0 1.4 0l3.9-1.8a1.8 1.8 0 0 0 1.2-1.7V5.9a1.7 1.7 0 0 0-2.4-1.5L15 6.1 9.5 3.7a1.8 1.8 0 0 0-1 0z"/>',
    planner: '<defs><mask id="m-clk"><rect width="24" height="24" fill="#fff"/><path d="M12 7.2v4.8l3.2 2" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></mask></defs><circle cx="12" cy="12" r="9.5" mask="url(#m-clk)"/>',
    progress: '<defs><mask id="m-prg"><rect width="24" height="24" fill="#fff"/><path d="M6.5 15.5l3.4-3.4 2.4 2.4 5.2-5.2" fill="none" stroke="#000" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/><path d="M14.3 9.3h3.2v3.2" fill="none" stroke="#000" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></mask></defs><rect x="2.5" y="3.5" width="19" height="17" rx="5" mask="url(#m-prg)"/>',
    achievements: '<defs><mask id="m-trp"><rect width="24" height="24" fill="#fff"/><path d="M12 6.8l.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2L9.1 8.9l2-.3z" fill="#000"/></mask></defs><path mask="url(#m-trp)" d="M18.5 5h-.8v-.4A1.6 1.6 0 0 0 16.1 3H7.9a1.6 1.6 0 0 0-1.6 1.6V5h-.8A2.2 2.2 0 0 0 3.3 7.2v.9a4.2 4.2 0 0 0 3.5 4.1A5.8 5.8 0 0 0 10.9 15v2.8H8.4a1.2 1.2 0 0 0 0 2.4h7.2a1.2 1.2 0 0 0 0-2.4h-2.5V15a5.8 5.8 0 0 0 4.1-2.8 4.2 4.2 0 0 0 3.5-4.1v-.9A2.2 2.2 0 0 0 18.5 5z"/>',
    community: '<path d="M9.2 11.2a3.8 3.8 0 1 0-3.8-3.8 3.8 3.8 0 0 0 3.8 3.8zm0 2c-3.1 0-6.4 1.5-6.4 4.5v1.3a1.5 1.5 0 0 0 1.5 1.5h9.8a1.5 1.5 0 0 0 1.5-1.5v-1.3c0-3-3.3-4.5-6.4-4.5zm7.2-1.8a2.8 2.8 0 1 0-2.8-2.8 2.8 2.8 0 0 0 2.8 2.8zm0 2c-.5 0-1 .08-1.5.2a5.2 5.2 0 0 1 2.2 4.1v1.3a1.5 1.5 0 0 0 1.5 1.5h1.5a1.5 1.5 0 0 0 1.5-1.5v-1.1c0-2.6-2.7-4.5-5.2-4.5z"/>',
    settings: '<defs><mask id="m-set"><rect width="24" height="24" fill="#fff"/><circle cx="12" cy="12" r="3.4" fill="#000"/></mask></defs><path mask="url(#m-set)" d="M18.9 12.9a6.8 6.8 0 0 0 0-1.8l1.7-1.3a1 1 0 0 0 .2-1.3l-1.6-2.8a1 1 0 0 0-1.2-.4l-2 .8a6.8 6.8 0 0 0-1.5-.9l-.3-2.1a1 1 0 0 0-1-.9h-3.2a1 1 0 0 0-1 .9l-.3 2.1a6.8 6.8 0 0 0-1.5.9l-2-.8a1 1 0 0 0-1.2.4L2.4 8.5a1 1 0 0 0 .2 1.3l1.7 1.3a6.8 6.8 0 0 0 0 1.8l-1.7 1.3a1 1 0 0 0-.2 1.3L4 18.3a1 1 0 0 0 1.2.4l2-.8a6.8 6.8 0 0 0 1.5.9l.3 2.1a1 1 0 0 0 1 .9h3.2a1 1 0 0 0 1-.9l.3-2.1a6.8 6.8 0 0 0 1.5-.9l2 .8a1 1 0 0 0 1.2-.4l1.6-2.8a1 1 0 0 0-.2-1.3z"/>'
  };

  const MD_OUTLINE_NAV = {
    dashboard: '<path d="M10.7 3.7L4.1 9.2A2.2 2.2 0 0 0 3.3 10.9V18.3A2.7 2.7 0 0 0 6 21h3.8v-5.3a1.2 1.2 0 0 1 1.2-1.2h2a1.2 1.2 0 0 1 1.2 1.2V21H18a2.7 2.7 0 0 0 2.7-2.7v-7.4a2.2 2.2 0 0 0-.8-1.7l-6.6-5.5a2.1 2.1 0 0 0-2.6 0z"/>',
    roadmap: '<path d="M8.6 4.2L4.2 6.2A1.8 1.8 0 0 0 3 7.9v10.7a1.5 1.5 0 0 0 2.1 1.4l3.9-1.7 5.4 2.2a1.8 1.8 0 0 0 1.4 0l4-1.8a1.8 1.8 0 0 0 1.2-1.7V6.3a1.5 1.5 0 0 0-2.1-1.4L15 6.6 9.6 4.2a1.8 1.8 0 0 0-1 0z"/><line x1="9" y1="4.5" x2="9" y2="18.2"/><line x1="15" y1="6.8" x2="15" y2="20.4"/>',
    planner: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v4.3a1 1 0 0 0 .45.83l2.8 1.87"/>',
    progress: '<rect x="3" y="4" width="18" height="16" rx="4.5"/><path d="M6.8 15.2l3.2-3.2 2.3 2.3 4.9-4.9"/><path d="M14.2 9.4h3v3"/>',
    achievements: '<path d="M6.5 4.5h11a1 1 0 0 1 1 1v3a5.5 5.5 0 0 1-5.5 5.5h-2A5.5 5.5 0 0 1 5.5 8.5v-3a1 1 0 0 1 1-1z"/><path d="M5.5 6.5H4a1 1 0 0 0-1 1v.8a3.2 3.2 0 0 0 3 3.2"/><path d="M18.5 6.5H20a1 1 0 0 1 1 1v.8a3.2 3.2 0 0 1-3 3.2"/><line x1="12" y1="14" x2="12" y2="19"/><line x1="8.5" y1="19.5" x2="15.5" y2="19.5"/>',
    community: '<path d="M15.5 20.5v-1.5a4 4 0 0 0-4-4h-5a4 4 0 0 0-4 4v1.5"/><circle cx="9" cy="7.5" r="3.8"/><path d="M21.5 20.5v-1.5a3.8 3.8 0 0 0-2.8-3.6"/><path d="M15.8 4a3.6 3.6 0 0 1 0 7"/>',
    settings: MD_PATHS.settings
  };

  function navIcon(id, isActive) {
    if (isActive && MD_FILLED[id]) {
      return `<svg class="md-icon md-icon-filled" viewBox="0 0 24 24" aria-hidden="true">${MD_FILLED[id]}</svg>`;
    }
    return `<svg class="md-icon" viewBox="0 0 24 24" aria-hidden="true">${MD_OUTLINE_NAV[id] || MD_PATHS.sparkle}</svg>`;
  }

  /* Ultra-Simple Student Sidebar: 2 Clean Groups Separated by a Hairline Divider */
  const NAV_GROUPS = [
    {
      items: [
        { id: 'dashboard' },
        { id: 'roadmap', badge: '8' },
        { id: 'planner' }
      ]
    },
    {
      items: [
        { id: 'progress' },
        { id: 'achievements', badge: 'Lv.7' },
        { id: 'community', badge: 'Opt-in' }
      ]
    }
  ];

  const ALL_SCREENS = [
    'welcome', 'login', 'onboarding',
    'dashboard', 'roadmap', 'stage', 'lesson', 'assignment', 'assessment', 'placement',
    'planner', 'progress', 'achievements',
    'community', 'certificate',
    'profile', 'settings', 'admin', 'designSystem'
  ];

  const ctx = { DATA, STATE, L, T, isAr, statusBadge, svgRing, IC };
  const RENDERERS = Object.assign(
    {},
    window.ELZERO_VIEWS_LEARNING(ctx),
    window.ELZERO_VIEWS_HUB(ctx)
  );

  function syncChrome() {
    const html = document.documentElement;
    html.lang = STATE.lang;
    html.dir = isAr() ? 'rtl' : 'ltr';
    html.setAttribute('data-theme', STATE.theme);
    html.setAttribute('data-palette', STATE.palette);
    html.setAttribute('data-reduced-motion', String(STATE.reducedMotion));
    const palSel = document.getElementById('proto-palette-select');
    if (palSel) palSel.value = STATE.palette;

    const t = T();
    document.getElementById('proto-bar-title').textContent = t.protoLabel;
    document.getElementById('proto-lang-btn').textContent = isAr() ? 'EN (LTR)' : 'عربي (RTL)';
    document.getElementById('proto-theme-btn').textContent = STATE.theme === 'light'
      ? (isAr() ? 'داكن' : 'Dark')
      : (isAr() ? 'فاتح' : 'Light');
    document.getElementById('proto-motion-btn').classList.toggle('active', STATE.reducedMotion);
    document.getElementById('proto-ds-btn').classList.toggle('active', STATE.screen === 'designSystem');

    document.getElementById('topbar-lang-btn').textContent = isAr() ? 'EN' : 'ع';
    document.getElementById('topbar-theme-btn').innerHTML = STATE.theme === 'light' ? IC('moon', true) : IC('sun', true);
    document.getElementById('topbar-streak').textContent = t.streak;
    document.getElementById('topbar-xp').textContent = t.xp;
    document.getElementById('search-placeholder').textContent = t.searchPlaceholder;

    const mascot = document.getElementById('mascot-widget');
    const hideOnPublic = ['welcome', 'login', 'onboarding'].includes(STATE.screen);
    mascot.style.display = STATE.showMascot && !hideOnPublic && !STATE.focusMode && !STATE.tourActive ? 'flex' : 'none';
    const tourBtn = document.getElementById('proto-tour-btn');
    if (tourBtn) {
      tourBtn.classList.toggle('active', STATE.tourActive);
      tourBtn.textContent = isAr() ? 'جولة الطالب' : 'Journey Tour';
    }
    const tourBar = document.getElementById('tour-bar');
    if (tourBar) {
      tourBar.classList.toggle('open', STATE.tourActive);
      if (STATE.tourActive) {
        const st = TOUR_STEPS[STATE.tourStep];
        const ar = isAr();
        tourBar.innerHTML = `
          <div class="tour-progress">${TOUR_STEPS.map((_, i) => `<div class="tour-dot ${i < STATE.tourStep ? 'done' : i === STATE.tourStep ? 'active' : ''}"></div>`).join('')}</div>
          <div class="flex-between">
            <div>
              <div class="flex-center">
                <span class="badge badge-accent">${STATE.tourStep + 1} / ${TOUR_STEPS.length}</span>
                <strong class="text-sm">${ar ? st.arTitle : st.enTitle}</strong>
                <span class="badge badge-neutral mono" style="font-size:0.68rem;">${st.ac}</span>
              </div>
              <div class="text-xs muted" style="margin-top:0.25rem;">${ar ? st.arDesc : st.enDesc}</div>
            </div>
            <div class="flex-center">
              <button type="button" class="btn btn-sm" ${STATE.tourStep === 0 ? 'disabled style="opacity:0.45;"' : ''} data-action="tour-prev">${ar ? 'السابق' : 'Prev'}</button>
              ${STATE.tourStep < TOUR_STEPS.length - 1
                ? `<button type="button" class="btn btn-primary btn-sm" data-action="tour-next">${ar ? 'الخطوة التالية ←' : 'Next Step →'}</button>`
                : `<button type="button" class="btn btn-primary btn-sm" data-action="tour-close">${ar ? 'إنهاء الجولة ✓' : 'Finish Tour ✓'}</button>`}
              <button type="button" class="btn btn-sm" data-action="tour-close" aria-label="Close">✕</button>
            </div>
          </div>
        `;
      }
    }
    document.getElementById('mascot-title').textContent = isAr() ? 'رفيق التعلم (اختياري)' : 'Learning Companion (Optional)';
    document.getElementById('mascot-tip').textContent = t.mascotTip;
    document.getElementById('hide-mascot-btn').textContent = t.hideMascot;

    const shell = document.getElementById('app-shell');
    const isPublic = ['welcome', 'login', 'onboarding'].includes(STATE.screen);
    shell.classList.toggle('public-mode', isPublic);
    shell.classList.toggle('focus-mode', STATE.focusMode && STATE.screen === 'lesson');
    shell.classList.toggle('sidebar-collapsed', STATE.sidebarCollapsed);
    document.getElementById('topbar').style.display = isPublic ? 'none' : 'flex';
    document.getElementById('main-content').classList.toggle('full-bleed', STATE.screen === 'welcome');

    const sel = document.getElementById('proto-screen-select');
    sel.innerHTML = ALL_SCREENS.map((id) =>
      `<option value="${id}" ${STATE.screen === id ? 'selected' : ''}>${t.screens[id]}</option>`
    ).join('');

    const nav = document.getElementById('sidebar-nav');
    nav.innerHTML = NAV_GROUPS.map((grp, idx) => `
      ${idx > 0 ? '<div class="nav-divider" aria-hidden="true"></div>' : ''}
      ${grp.items.map((item) => {
        const isActive = STATE.screen === item.id;
        return `
          <button type="button" class="nav-item ${isActive ? 'active' : ''}" data-nav="${item.id}" title="${t.screens[item.id]}">
            ${navIcon(item.id, isActive)}
            <span class="nav-label">${t.screens[item.id]}</span>
            ${item.badge ? `<span class="nav-badge">${item.badge}</span>` : ''}
          </button>
        `;
      }).join('')}
    `).join('');

    const bottomNav = document.getElementById('sidebar-bottom-nav');
    if (bottomNav) {
      const isSetActive = STATE.screen === 'settings';
      bottomNav.innerHTML = `
        <button type="button" class="nav-item ${isSetActive ? 'active' : ''}" data-nav="settings" title="${t.screens.settings}">
          ${navIcon('settings', isSetActive)}
          <span class="nav-label">${t.screens.settings}</span>
        </button>
      `;
    }

    document.getElementById('sidebar').classList.toggle('mobile-open', STATE.mobileNavOpen);
  }

  function render() {
    syncChrome();
    const main = document.getElementById('main-content');
    main.innerHTML = (RENDERERS[STATE.screen] || RENDERERS.dashboard)();

    const noteEl = document.getElementById('lesson-note-input');
    if (noteEl) {
      noteEl.addEventListener('input', (e) => {
        STATE.noteText = e.target.value;
      });
    }
  }

  function openLockedPreview(courseId) {
    const ar = isAr();
    const c = DATA.courses.find((x) => x.id === courseId);
    if (!c) return;
    openModal(`
      <div class="flex-between" style="margin-bottom:0.85rem;">
        <div class="flex-center">
          <span style="width:46px;height:46px;border-radius:13px;background:${c.color};color:#fff;display:grid;place-items:center;flex-shrink:0;">${c.icon}</span>
          <h2 id="modal-title" style="margin:0;font-size:1.2rem;">${L(c.name)} — ${ar ? 'معاينة مرحلة مقفولة' : 'Locked Stage Preview'}</h2>
        </div>
        <button type="button" class="btn btn-sm" data-action="close-modal">✕</button>
      </div>
      <div class="banner warning" style="margin-bottom:1rem;">
        <div class="text-xs">
          <strong>${IC("lock", true)} ${ar ? 'للمعاينة فقط (AC-02):' : 'Read-Only Preview (AC-02):'}</strong>
          ${ar ? `لفتح هذه المرحلة واعتماد مهامها، يجب إكمال المتطلب السابق (${c.prerequisites.join(', ').toUpperCase()}) أو اجتياز اختبار Placement الخاص به.` : `Complete prerequisite (${c.prerequisites.join(', ').toUpperCase()}) or pass its Placement exam to unlock.`}
        </div>
      </div>
      <div class="stack-sm" style="margin-bottom:1.15rem;">
        ${c.groups.map((g) => `
          <div class="card" style="padding:0.7rem;background:var(--surface-subtle);">
            <strong>${ar ? `الدروس ${g.range}:` : `Lessons ${g.range}:`} ${L(g.title)}</strong>
            <div class="text-xs muted">${g.lessons} ${ar ? 'دروس' : 'lessons'} • ${g.assignments} ${ar ? 'تكليفات' : 'assignments'}</div>
          </div>
        `).join('')}
      </div>
      <div class="flex-between">
        <button type="button" class="btn" data-action="close-modal">${ar ? 'إغلاق' : 'Close'}</button>
        <button type="button" class="btn btn-primary" data-action="goto-placement-from-modal">${IC("shield", true)} ${ar ? 'تجاوز المتطلب عبر Placement' : 'Bypass Prerequisite via Placement'}</button>
      </div>
    `);
  }

  function openMigrationModal() {
    const ar = isAr();
    openModal(`
      <div class="flex-between" style="margin-bottom:0.85rem;">
        <h2 id="modal-title" style="margin:0;font-size:1.2rem;">${IC("sync", true)} ${ar ? 'ترقية نسخة المحتوى (v1.2 → v1.3)' : 'Content Version Migration (v1.2 → v1.3)'}</h2>
        <button type="button" class="btn btn-sm" data-action="close-modal">✕</button>
      </div>
      <p class="text-sm muted" style="margin:0 0 0.85rem;">${ar ? 'الانتقال اختياري بالكامل (AC-26). تاريخك وXP محفوظان ولن يتغير تقدمك بصمت.' : 'Migration is 100% opt-in (AC-26). Your historical progress & XP are preserved.'}</p>
      <div class="stack-sm" style="margin-bottom:1rem;">
        <div class="diff-add">+ Reactjs: 2 new lessons added (Total lessons: 431 → 433)</div>
        <div class="diff-mod">~ HTML 1–5: Updated canonical source link</div>
      </div>
      <div class="flex-between">
        <button type="button" class="btn" data-action="close-modal">${ar ? 'البقاء على v1.2 حاليًا' : 'Stay on v1.2'}</button>
        <button type="button" class="btn btn-primary" data-action="accept-migration">${ar ? 'الموافقة والانتقال إلى v1.3' : 'Consent & Upgrade to v1.3'}</button>
      </div>
    `);
  }

  function openSearchModal() {
    const ar = isAr();
    const t = T();
    const quickPages = [
      { id: 'lesson', icon: 'play', ar: 'مساحة الدرس والملاحظات', en: 'Lesson Workspace & Notes' },
      { id: 'assignment', icon: 'code', ar: 'التطبيق ومحرر الكود المعزول', en: 'Assignment & Code Sandbox' },
      { id: 'placement', icon: 'shield', ar: 'اختبار تحديد المستوى (Placement)', en: 'Placement Exam (80/60/70)' },
      { id: 'progress', icon: 'progress', ar: 'التقدم والأدلة ومصفوفة المهارات', en: 'Progress & Skill Evidence' },
      { id: 'certificate', icon: 'award', ar: 'الشهادة غير الرسمية والتحقق', en: 'Unofficial Certificate & Verifier' }
    ];

    function renderResults(q) {
      const query = (q || '').trim().toLowerCase();
      const matchedCourses = DATA.courses.filter((c) => {
        if (!query) return true;
        const hay = `${c.name.ar} ${c.name.en} ${c.subtitle.ar} ${c.subtitle.en} ${c.groups.map((g) => g.title.ar + ' ' + g.title.en).join(' ')}`.toLowerCase();
        return hay.includes(query);
      });
      const matchedPages = quickPages.filter((p) => {
        if (!query) return true;
        return `${p.ar} ${p.en} ${p.id}`.toLowerCase().includes(query);
      });

      if (!matchedCourses.length && !matchedPages.length) {
        return `<div style="text-align:center;padding:2rem 1rem;" class="muted">${IC('search')}<div style="margin-top:0.5rem;font-weight:700;">${ar ? 'لا توجد نتائج مطابقة' : 'No matching results'}</div><div class="text-xs">${ar ? 'جرّب البحث باسم كورس مثل HTML أو React أو Placement' : 'Try searching HTML, React, or Placement'}</div></div>`;
      }

      return `
        ${matchedCourses.length ? `
          <div class="search-modal-group-label">${ar ? `كورسات المسار (${matchedCourses.length})` : `Roadmap Courses (${matchedCourses.length})`}</div>
          <div class="stack-sm" style="margin-bottom:0.85rem;">
            ${matchedCourses.map((c) => `
              <button type="button" class="search-result-item" data-action="${c.status === 'locked' ? 'preview-locked' : 'open-stage'}" data-id="${c.id}">
                <div class="flex-center" style="min-width:0;">
                  <span style="width:42px;height:42px;border-radius:12px;background:${c.color};color:#fff;display:grid;place-items:center;flex-shrink:0;">${c.icon}</span>
                  <div style="min-width:0;">
                    <div style="font-weight:700;font-size:0.88rem;">${L(c.name)}</div>
                    <div class="text-xs muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${L(c.subtitle)} • ${c.lessons} ${ar ? 'درس' : 'lessons'}</div>
                  </div>
                </div>
                ${statusBadge(c.status)}
              </button>
            `).join('')}
          </div>
        ` : ''}
        ${matchedPages.length ? `
          <div class="search-modal-group-label">${ar ? 'انتقال سريع' : 'Quick Jump'}</div>
          <div class="stack-sm">
            ${matchedPages.map((p) => `
              <button type="button" class="search-result-item" data-nav="${p.id}">
                <span class="flex-center">${IC(p.icon, true)} <strong class="text-sm">${ar ? p.ar : p.en}</strong></span>
                <span class="badge badge-neutral">${ar ? 'فتح' : 'Open'}</span>
              </button>
            `).join('')}
          </div>
        ` : ''}
      `;
    }

    openModal(`
      <h2 id="modal-title" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);">${ar ? 'البحث السريع في المسار' : 'Quick Roadmap Search'}</h2>
      <div class="search-modal-bar">
        ${IC('search', true)}
        <input type="text" id="quick-search-input" class="search-modal-input" placeholder="${t.searchPlaceholder}" autocomplete="off" />
        <button type="button" class="icon-btn" style="width:34px;height:34px;" data-action="close-modal" aria-label="${ar ? 'إغلاق' : 'Close'}">${IC('close', true)}</button>
      </div>
      <div id="quick-search-results" style="max-height:58vh;overflow-y:auto;">${renderResults('')}</div>
    `);

    const inp = document.getElementById('quick-search-input');
    const res = document.getElementById('quick-search-results');
    if (inp && res) {
      inp.focus();
      inp.addEventListener('input', (e) => { res.innerHTML = renderResults(e.target.value); });
    }
  }

  function openDeleteModal() {
    const ar = isAr();
    openModal(`
      <div class="flex-between" style="margin-bottom:0.75rem;">
        <h2 id="modal-title" style="margin:0;font-size:1.15rem;color:var(--danger);">${IC("warn", true)} ${ar ? 'تأكيد حذف الحساب' : 'Confirm Account Deletion'}</h2>
        <button type="button" class="btn btn-sm" data-action="close-modal">✕</button>
      </div>
      <p class="text-sm muted">${ar ? 'سيؤدي الحذف إلى إزالة ملفك الشخصي وملاحظاتك وتقدمك وإخفاء أي ظهور مجتمعي وفق سياسة الاحتفاظ المنشورة.' : 'This removes your profile, notes, progress, and public community visibility per our published retention policy.'}</p>
      <div class="flex-between" style="margin-top:1.25rem;">
        <button type="button" class="btn" data-action="close-modal">${ar ? 'إلغاء' : 'Cancel'}</button>
        <button type="button" class="btn btn-danger" data-action="confirm-delete">${ar ? 'تأكيد الحذف (محاكاة)' : 'Confirm Delete (Simulated)'}</button>
      </div>
    `);
  }

  document.addEventListener('click', (e) => {
    const navBtn = e.target.closest('[data-nav]');
    if (navBtn) {
      STATE.screen = navBtn.getAttribute('data-nav');
      STATE.focusMode = false;
      STATE.mobileNavOpen = false;
      closeModal();
      render();
      const mc = document.getElementById('main-content');
      if (mc) mc.scrollTo({ top: 0, behavior: STATE.reducedMotion ? 'auto' : 'smooth' });
      window.scrollTo({ top: 0, behavior: STATE.reducedMotion ? 'auto' : 'smooth' });
      return;
    }

    const actBtn = e.target.closest('[data-action]');
    if (!actBtn) return;
    const action = actBtn.getAttribute('data-action');
    const val = actBtn.getAttribute('data-val');
    const id = actBtn.getAttribute('data-id');

    switch (action) {
      case 'toast': showToast(actBtn.getAttribute('data-msg')); break;
      case 'mock-login':
        showToast(isAr() ? `تم تسجيل الدخول عبر ${actBtn.getAttribute('data-provider')} بنجاح` : `Signed in with ${actBtn.getAttribute('data-provider')}`);
        STATE.screen = 'dashboard'; render(); break;
      case 'set-lang': STATE.lang = val; render(); break;
      case 'toggle-lang': STATE.lang = isAr() ? 'en' : 'ar'; render(); break;
      case 'set-theme': STATE.theme = val; render(); break;
      case 'toggle-theme': STATE.theme = STATE.theme === 'light' ? 'dark' : 'light'; render(); break;
      case 'toggle-motion': STATE.reducedMotion = !STATE.reducedMotion; render(); break;
      case 'toggle-mascot': STATE.showMascot = !STATE.showMascot; render(); break;
      case 'set-ob-path': STATE.onboardingPath = val; render(); break;
      case 'ob-prev': if (STATE.onboardingStep > 1) { STATE.onboardingStep--; render(); } break;
      case 'ob-next': if (STATE.onboardingStep < 3) { STATE.onboardingStep++; render(); } break;
      case 'ob-finish':
        showToast(isAr() ? 'تم حفظ تفضيلاتك بنجاح!' : 'Preferences saved!');
        STATE.screen = STATE.onboardingPath === 'placement' ? 'placement' : 'dashboard'; render(); break;
      case 'dash-mode': STATE.dashboardMode = val; render(); break;
      case 'rm-filter': STATE.roadmapFilter = val; render(); break;
      case 'rm-view': STATE.roadmapView = val; render(); break;
      case 'open-stage': STATE.selectedStageId = id; STATE.screen = 'stage'; closeModal(); render(); break;
      case 'preview-locked': openLockedPreview(id); break;
      case 'toggle-focus': STATE.focusMode = !STATE.focusMode; render(); break;
      case 'toggle-embed': STATE.embedUnavailable = !STATE.embedUnavailable; render(); break;
      case 'toggle-lesson-done':
        STATE.lessonCompleted = !STATE.lessonCompleted;
        showToast(STATE.lessonCompleted
          ? (isAr() ? 'تم تسجيل إكمال الدرس (إقرار ذاتي — 0 XP)' : 'Lesson marked complete (Self-reported — 0 XP)')
          : (isAr() ? 'تم إلغاء علامة الإكمال' : 'Unmarked lesson'));
        render(); break;
      case 'note-state': STATE.noteStatus = val; render(); break;
      case 'resolve-conflict':
        STATE.noteStatus = 'saved';
        showToast(isAr() ? 'تم حل تعارض الملاحظة وحفظها بأمان ✓' : 'Note conflict resolved & saved ✓');
        render(); break;
      case 'assign-tab': STATE.assignmentTab = val; render(); break;
      case 'assign-status': STATE.assignmentStatus = val; render(); break;
      case 'toggle-preview-sim': STATE.previewClicked = !STATE.previewClicked; render(); break;
      case 'run-grader':
        STATE.assignmentStatus = 'checking'; render();
        setTimeout(() => {
          STATE.assignmentStatus = 'passed';
          showToast(isAr() ? 'نجح الفحص الآلي المعزول (4/4) • +20 XP' : 'Isolated Auto-Grader Passed (4/4) • +20 XP');
          render();
        }, 700);
        break;
      case 'submit-github':
        STATE.assignmentStatus = 'manual_pending';
        showToast(isAr() ? 'تم استلام رابط المستودع — بانتظار المراجعة (لا تُمنح XP قبل القبول)' : 'Repo link submitted — pending review (no XP yet)');
        render(); break;
      case 'assess-state': STATE.assessmentState = val; render(); break;
      case 'pl-tab': STATE.placementTab = val; render(); break;
      case 'pl-res': STATE.placementResultMode = val; render(); break;
      case 'timer-toggle':
        if (STATE.timerRunning) { clearInterval(STATE.timerInterval); STATE.timerRunning = false; }
        else {
          STATE.timerRunning = true;
          STATE.timerInterval = setInterval(() => {
            if (STATE.timerSeconds > 0) {
              STATE.timerSeconds--;
              const disp = document.getElementById('timer-display');
              if (disp) disp.textContent = `${String(Math.floor(STATE.timerSeconds / 60)).padStart(2, '0')}:${String(STATE.timerSeconds % 60).padStart(2, '0')}`;
            }
          }, 1000);
        }
        render(); break;
      case 'timer-reset':
        clearInterval(STATE.timerInterval); STATE.timerRunning = false; STATE.timerSeconds = 25 * 60; render(); break;
      case 'comm-gate': STATE.communityEligible = val === 'true'; render(); break;
      case 'comm-optin': {
        const inp = document.getElementById('pseudo-input');
        if (inp && inp.value.trim()) STATE.pseudonym = inp.value.trim();
        STATE.communityOptedIn = true;
        showToast(isAr() ? `تم الانضمام للمجتمع بالاسم المستعار ${STATE.pseudonym}` : `Joined community as ${STATE.pseudonym}`);
        render(); break;
      }
      case 'comm-withdraw':
        STATE.communityOptedIn = false;
        showToast(isAr() ? 'تم سحب الموافقة وإخفاء ظهورك العام فورًا (تقدمك الخاص محفوظ)' : 'Withdrawn from community (private progress intact)');
        render(); break;
      case 'cert-mode': STATE.certUnlockedPreview = val === 'true'; render(); break;
      case 'toggle-cert-link': STATE.certPublicLink = !STATE.certPublicLink; render(); break;
      case 'open-migration-modal': openMigrationModal(); break;
      case 'accept-migration':
        STATE.contentVersion = 'v1.3'; closeModal();
        showToast(isAr() ? 'تمت الترقية الاختيارية إلى v1.3 مع الحفاظ على تاريخ إنجازاتك' : 'Upgraded to v1.3 while preserving full progress history');
        render(); break;
      case 'open-delete-modal': openDeleteModal(); break;
      case 'confirm-delete':
        closeModal(); showToast(isAr() ? 'محاكاة: تم تسجيل طلب الحذف وفق السياسة المعلنة' : 'Simulated: Deletion request logged per policy'); break;
      case 'goto-placement-from-modal': closeModal(); STATE.screen = 'placement'; render(); break;
      case 'tour-prev':
        if (STATE.tourStep > 0) { STATE.tourStep--; STATE.screen = TOUR_STEPS[STATE.tourStep].screen; STATE.focusMode = false; render(); }
        break;
      case 'tour-next':
        if (STATE.tourStep < TOUR_STEPS.length - 1) { STATE.tourStep++; STATE.screen = TOUR_STEPS[STATE.tourStep].screen; STATE.focusMode = false; render(); }
        break;
      case 'tour-close':
        STATE.tourActive = false; render(); break;
      case 'close-modal': closeModal(); break;
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.matches('[data-action="switch-stage"]')) {
      STATE.selectedStageId = e.target.value;
      render();
    }
  });

  document.getElementById('proto-screen-select').addEventListener('change', (e) => { STATE.screen = e.target.value; STATE.focusMode = false; render(); });
  document.getElementById('proto-palette-select').addEventListener('change', (e) => {
    STATE.palette = e.target.value;
    const names = { emerald: 'Emerald Studio', indigo: 'Midnight Indigo & Cyan', academy: 'Academy Blue & Amber' };
    showToast(isAr() ? `تم تفعيل باليت ${names[STATE.palette]}` : `Switched palette to ${names[STATE.palette]}`);
    render();
  });
  document.getElementById('proto-lang-btn').addEventListener('click', () => { STATE.lang = isAr() ? 'en' : 'ar'; render(); });
  document.getElementById('topbar-lang-btn').addEventListener('click', () => { STATE.lang = isAr() ? 'en' : 'ar'; render(); });
  document.getElementById('proto-theme-btn').addEventListener('click', () => { STATE.theme = STATE.theme === 'light' ? 'dark' : 'light'; render(); });
  document.getElementById('topbar-theme-btn').addEventListener('click', () => { STATE.theme = STATE.theme === 'light' ? 'dark' : 'light'; render(); });
  document.getElementById('proto-motion-btn').addEventListener('click', () => { STATE.reducedMotion = !STATE.reducedMotion; render(); });
  document.getElementById('proto-tour-btn').addEventListener('click', () => {
    STATE.tourActive = !STATE.tourActive;
    if (STATE.tourActive) { STATE.tourStep = 0; STATE.screen = TOUR_STEPS[0].screen; STATE.focusMode = false; }
    render();
  });
  document.getElementById('proto-ds-btn').addEventListener('click', () => { STATE.screen = 'designSystem'; render(); });
  document.getElementById('sidebar-brand').addEventListener('click', () => { STATE.screen = 'welcome'; render(); });
  document.getElementById('mini-profile-btn').addEventListener('click', () => { STATE.screen = 'profile'; render(); });
  document.getElementById('chip-streak').addEventListener('click', () => { STATE.screen = 'achievements'; render(); });
  document.getElementById('chip-xp').addEventListener('click', () => { STATE.screen = 'achievements'; render(); });
  document.getElementById('hide-mascot-btn').addEventListener('click', () => { STATE.showMascot = false; render(); });
  document.getElementById('search-trigger').addEventListener('click', openSearchModal);
  function toggleDesktopSidebar() {
    STATE.sidebarCollapsed = !STATE.sidebarCollapsed;
    document.getElementById('app-shell').classList.toggle('sidebar-collapsed', STATE.sidebarCollapsed);
  }
  const sbCollapseBtn = document.getElementById('sidebar-collapse-btn');
  if (sbCollapseBtn) sbCollapseBtn.addEventListener('click', toggleDesktopSidebar);
  document.getElementById('topbar-sidebar-btn').addEventListener('click', toggleDesktopSidebar);
  document.getElementById('mobile-menu-btn').addEventListener('click', () => {
    STATE.mobileNavOpen = !STATE.mobileNavOpen;
    document.getElementById('sidebar').classList.toggle('mobile-open', STATE.mobileNavOpen);
  });
  document.getElementById('modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'modal-backdrop') closeModal(); });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearchModal(); }
    else if (e.key === 'Escape') { closeModal(); }
  });

  render();
})();
