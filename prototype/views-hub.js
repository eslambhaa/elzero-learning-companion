/* ==========================================================================
   Elzero Learning Companion — Hub & Management Screens (9 Screens)
   Planner, Progress, Achievements, Community, Certificate,
   Profile, Settings, Admin Console, Design System UI Kit
   ========================================================================== */

window.ELZERO_VIEWS_HUB = function (ctx) {
  const { DATA, STATE, L, isAr, statusBadge, IC } = ctx;

  function renderPlanner() {
    const ar = isAr();
    const mins = String(Math.floor(STATE.timerSeconds / 60)).padStart(2, '0');
    const secs = String(STATE.timerSeconds % 60).padStart(2, '0');

    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'الاستمرارية والوقت النشط (PRD §6.2 & F30)' : 'Habits & Active Study Time (PRD §6.2 & F30)'}</div>
          <h1>${ar ? 'مخطط المذاكرة ومؤقت التركيز' : 'Study Planner & Focus Timer'}</h1>
          <p>${ar ? 'الوقت لا يُحسب بمجرد فتح الصفحة — ابدأ جلسة صريحة وتوقف مؤقتًا عند الحاجة.' : 'Time is never counted passively — start an explicit session and pause anytime.'}</p>
        </div>
        <span class="badge badge-info">${IC("calendar", true)} ${ar ? 'تاريخ الانتهاء التقديري: 14 مارس 2027 (تقديري)' : 'Est. Completion: Mar 14, 2027 (Estimate)'}</span>
      </div>

      <div class="grid-main-side">
        <div class="stack-md">
          <div class="card" style="text-align:center;padding:1.75rem;">
            <span class="badge ${STATE.timerRunning ? 'badge-success' : 'badge-neutral'}">${STATE.timerRunning ? (ar ? '● جلسة نشطة قيد التسجيل' : '● Active Session Recording') : (ar ? 'متوقف مؤقتًا' : 'Paused / Idle')}</span>
            <div class="mono" id="timer-display" style="font-size:3.25rem;font-weight:900;margin:0.65rem 0;letter-spacing:0.04em;color:var(--accent);">${mins}:${secs}</div>
            <div class="text-xs muted" style="margin-bottom:1.1rem;">${ar ? 'تتوقف الجلسة تلقائيًا بعد دقيقة من إخفاء الصفحة وتُخصم الفترات المتداخلة.' : 'Auto-pauses after 1 min hidden; overlapping intervals are deduplicated.'}</div>
            <div class="flex-center" style="justify-content:center;gap:0.65rem;">
              <button type="button" class="btn btn-primary btn-lg" data-action="timer-toggle">${STATE.timerRunning ? (ar ? '⏸ إيقاف مؤقت' : '⏸ Pause') : (ar ? '▶ بدء جلسة تركيز' : '▶ Start Focus Session')}</button>
              <button type="button" class="btn btn-lg" data-action="timer-reset">↺ ${ar ? 'إعادة ضبط 25د' : 'Reset 25m'}</button>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("calendar", true)} ${ar ? 'خطة الأسبوع الحالي (توزيع قابل للتعديل)' : 'This Week Schedule (Flexible)'}</h3>
              <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'تمت إعادة توزيع المهام المتأخرة تلقائيًا دون فقد أي إنجاز' : 'Rebalanced behind tasks without losing any progress'}">${ar ? 'إعادة توزيع الخطة' : 'Rebalance Plan'}</button>
            </div>
            <div class="grid-4">
              ${[
                { d: ar ? 'الأحد' : 'Sun', st: 'done', t: '65m • 2 tasks' },
                { d: ar ? 'الإثنين' : 'Mon', st: 'done', t: '50m • 2 tasks' },
                { d: ar ? 'الثلاثاء' : 'Tue', st: 'done', t: '70m • 3 tasks' },
                { d: ar ? 'الأربعاء' : 'Wed', st: 'grace', t: '12h Grace ✓' },
                { d: ar ? 'الخميس' : 'Thu', st: 'done', t: '60m • 2 tasks' },
                { d: ar ? 'الجمعة' : 'Fri', st: 'today', t: '45/60m • 1/2' },
                { d: ar ? 'السبت' : 'Sat', st: 'plan', t: ar ? 'مخطط: 60د' : 'Planned: 60m' }
              ].map((day) => `
                <div class="card" style="padding:0.75rem;background:${day.st === 'today' ? 'var(--accent-soft)' : 'var(--surface-subtle)'};border-color:${day.st === 'today' ? 'var(--accent)' : 'var(--border)'};">
                  <div class="flex-between">
                    <strong class="text-sm">${day.d}</strong>
                    <span>${day.st === 'done' ? '' + IC('check', true) + '' : day.st === 'grace' ? '' + IC('planner', true) + '' : day.st === 'today' ? '' + IC('target', true) + '' : '○'}</span>
                  </div>
                  <div class="text-xs muted" style="margin-top:0.35rem;">${day.t}</div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="stack-md">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("sync", true)} ${ar ? 'قائمة المراجعة الدورية (F29)' : 'Spaced Review Queue (F29)'}</h3>
              <span class="badge badge-warning">${DATA.reviewQueue.length}</span>
            </div>
            <div class="stack-sm">
              ${DATA.reviewQueue.map((r) => `
                <div class="card" style="padding:0.75rem;background:var(--surface-subtle);">
                  <div class="flex-between">
                    <span class="badge badge-neutral">${r.course}</span>
                    <span class="text-xs fw-bold" style="color:var(--warning);">${L(r.due)}</span>
                  </div>
                  <div class="text-sm fw-bold" style="margin:0.35rem 0;">${r.lesson}</div>
                  <button type="button" class="btn btn-sm" data-nav="lesson">${ar ? 'مراجعة سريعة' : 'Quick Review'}</button>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="card">
            <h3 class="card-title" style="margin-bottom:0.5rem;">${IC("progress", true)} ${ar ? 'ملخص الأسبوع الماضي' : 'Last Week Summary'}</h3>
            <div class="stack-sm text-sm">
              <div class="flex-between"><span>${ar ? 'الوقت النشط المسجل' : 'Active Study Time'}</span><strong>5h 40m</strong></div>
              <div class="flex-between"><span>${ar ? 'التكليفات المجتازة (متحقق)' : 'Verified Tasks Passed'}</span><strong>11</strong></div>
              <div class="flex-between"><span>${ar ? 'دروس مُعلنة (إقرار ذاتي)' : 'Self-Reported Lessons'}</span><strong>16</strong></div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderProgress() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'الشفافية والأدلة المنفصلة (PRD §6 & §17)' : 'Transparent Progress & Evidence (PRD §6 & §17)'}</div>
          <h1>${ar ? 'تحليل التقدم وأدلة المهارات' : 'Progress Analytics & Skill Evidence'}</h1>
          <p>${ar ? 'نميّز بوضوح بين التقدم البسيط والمرجح، وبين التعلم المكتمل والإكمال البديل وتجاوز Placement والإقرار الذاتي.' : 'Clear separation between simple vs weighted completion, learned vs alternative vs placement bypass vs self-reported.'}</p>
        </div>
        <span class="badge badge-neutral">${ar ? `النسخة النشطة: ${STATE.contentVersion}` : `Active Version: ${STATE.contentVersion}`}</span>
      </div>

      <div class="grid-4" style="margin-bottom:1.25rem;">
        <div class="card">
          <div class="text-xs muted">${ar ? 'Core Track (الأساسية)' : 'Core Track (Main)'}</div>
          <div style="font-size:1.75rem;font-weight:900;color:var(--accent);">68%</div>
          <div class="text-xs muted">237 / 327 ${ar ? 'عنصرًا' : 'items'}</div>
        </div>
        <div class="card">
          <div class="text-xs muted">${ar ? 'Full Track (الكامل)' : 'Full Track (All 8)'}</div>
          <div style="font-size:1.75rem;font-weight:900;color:var(--info);">54%</div>
          <div class="text-xs muted">272 / 431 ${ar ? 'درسًا' : 'lessons'}</div>
        </div>
        <div class="card">
          <div class="text-xs muted">${ar ? 'التقدم المرجّح Weighted' : 'Weighted Progress'}</div>
          <div style="font-size:1.75rem;font-weight:900;color:var(--purple);">61%</div>
          <div class="text-xs muted">${ar ? 'أوزان المشاريع أعلى' : 'Projects weighted higher'}</div>
        </div>
        <div class="card">
          <div class="text-xs muted">${ar ? 'إقرار تعلم سابق (منفصل)' : 'Prior Self-Reported'}</div>
          <div style="font-size:1.75rem;font-weight:900;color:var(--muted);">14</div>
          <div class="text-xs muted">${ar ? 'لا يُضاف للمعتمد' : 'Excluded from verified'}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">${IC("shield", true)} ${ar ? 'مصفوفة أدلة المهارات لكل مرحلة' : 'Per-Stage Skill Evidence Matrix'}</h3>
          <span class="text-xs muted">${ar ? 'لا نعرض نسبة إتقان مزعومة بلا أدلة كافية' : 'No mastery score claimed without verified evidence'}</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>${ar ? 'الكورس' : 'Course'}</th>
                <th>${ar ? 'التصنيف' : 'Type'}</th>
                <th>${ar ? 'الحالة' : 'Status'}</th>
                <th>${ar ? 'مستوى الدليل' : 'Evidence Level'}</th>
                <th>${ar ? 'الدرجة / النطاق' : 'Score / Scope'}</th>
              </tr>
            </thead>
            <tbody>
              ${DATA.courses.map((c) => `
                <tr>
                  <td><strong>${L(c.name)}</strong></td>
                  <td><span class="badge ${c.classification === 'main' ? 'badge-accent' : 'badge-neutral'}">${c.classification === 'main' ? 'Main' : 'Extra'}</span></td>
                  <td>${statusBadge(c.status)}</td>
                  <td class="text-xs mono">${c.evidence}</td>
                  <td class="text-xs">${c.placementScore ? `${c.placementScore.total}% (T:${c.placementScore.theory} / P:${c.placementScore.practical})` : `${c.passedAssignments}/${c.assignments} ${ar ? 'تكليف' : 'tasks'}`}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderAchievements() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'التحفيز المتوازن بدون تلاعب (PRD §8 & §22.2)' : 'Balanced Gamification (PRD §8 & §22.2)'}</div>
          <h1>${ar ? 'الإنجازات وسجل XP والشارات' : 'Achievements, XP Ledger & Badges'}</h1>
        </div>
        <span class="badge badge-accent" style="font-size:0.9rem;padding:0.4rem 0.9rem;">${IC("bolt", true)} 1,240 XP • ${ar ? 'المستوى 7' : 'Level 7'}</span>
      </div>

      <div class="grid-main-side">
        <div class="stack-md">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("award", true)} ${ar ? 'الشارات ومعالم المسار (10 / 25 / 50 / 100%)' : 'Badges & Milestones (10/25/50/100%)'}</h3>
              <span class="text-xs muted">${ar ? '5 من 6 مكتسبة' : '5 of 6 Earned'}</span>
            </div>
            <div class="grid-3">
              ${DATA.badges.map((b) => `
                <div class="card" style="text-align:center;opacity:${b.earned ? 1 : 0.55};background:${b.earned ? 'var(--surface-subtle)' : 'var(--bg)'};">
                  <div style="margin:0 auto 0.5rem;width:44px;height:44px;border-radius:12px;background:var(--md-sys-color-primary-container);color:var(--md-sys-color-on-primary-container);display:grid;place-items:center;">${IC(b.icon)}</div>
                  <strong class="text-sm" style="display:block;">${L(b.name)}</strong>
                  <div class="text-xs muted" style="margin:0.25rem 0 0.5rem;">${L(b.desc)}</div>
                  <span class="badge ${b.earned ? 'badge-success' : 'badge-neutral'}">${b.earned ? b.date : (ar ? 'مقفولة' : 'Locked')}</span>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">${IC("book", true)} ${ar ? 'سجل XP غير القابل للتعديل (Immutable Ledger)' : 'Immutable XP Ledger'}</h3>
                <p class="card-subtitle">${ar ? 'كل مكافأة مرتبطة بحدث فريد ونسخة؛ التصحيح يتم بقيد عكسي شفاف.' : 'Every award is idempotent & versioned; corrections appear as transparent reversals.'}</p>
              </div>
            </div>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr><th>ID</th><th>${ar ? 'الحدث' : 'Event'}</th><th>${ar ? 'التاريخ' : 'Date'}</th><th>XP</th></tr>
                </thead>
                <tbody>
                  ${DATA.xpLedger.map((row) => `
                    <tr>
                      <td class="mono text-xs">${row.id}</td>
                      <td>
                        <div class="fw-bold text-sm">${L(row.event)}</div>
                        <div class="text-xs mono muted">${row.source} • ${row.version}</div>
                      </td>
                      <td class="text-xs muted">${row.date}</td>
                      <td>
                        <span class="badge ${row.amount > 0 ? 'badge-success' : row.amount < 0 ? 'badge-danger' : 'badge-neutral'}">
                          ${row.amount > 0 ? `+${row.amount}` : row.amount} XP
                        </span>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="stack-md">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("flame", true)} ${ar ? 'سلسلة الأيام (Streak)' : 'Daily Streak'}</h3>
              <span class="badge badge-warning">9 ${ar ? 'أيام' : 'Days'}</span>
            </div>
            <p class="text-xs muted" style="margin:0 0 0.85rem;">${ar ? 'سماح 12 ساعة (00:00–11:59 بتوقيت Africa/Cairo): يمكنك إسناد نشاط مؤهل واحد لليوم السابق الناقص دون مضاعفته، وانقطاع السلسلة لا يخصم XP أبدًا.' : '12-hour grace (00:00–11:59 Africa/Cairo): Attribute one qualifying activity to a missed yesterday without double-counting. Breaking streak never deducts XP.'}</p>
            <button type="button" class="btn btn-soft btn-sm" style="width:100%;" data-action="toast" data-msg="${ar ? 'مثال السماح: تم توثيق آلية إسناد نشاط 01:00 لليوم السابق (يوم واحد فقط)' : 'Grace demo: 01:00 activity attributed to prior day (single-day rule)'}">' + IC('planner', true) + ' ${ar ? 'معاينة قاعدة سماح 12 ساعة' : 'Preview 12h Grace Rule'}</button>
          </div>

          <div class="card" style="background:var(--surface-subtle);">
            <strong class="text-sm">${IC("bookmark", true)} ${ar ? 'لماذا لا توجد عملات أو متجر؟' : 'Why No Coins or Store?'}</strong>
            <p class="text-xs muted" style="margin:0.35rem 0 0;">${ar ? 'تلتزم المنصة بقرار PRD (F51): XP والشارات فقط لتحفيز التعلم الحقيقي دون تشتيت.' : 'Per PRD (F51): XP and Badges only — keeping focus on real learning.'}</p>
          </div>
        </div>
      </div>
    `;
  }

  function renderCommunity() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'المجتمع الاختياري بالاسم المستعار (PRD §22.3 & AC-22)' : 'Opt-In Pseudonymous Community (PRD §22.3 & AC-22)'}</div>
          <h1>${ar ? 'المجتمع ولوحة الترتيب ومعرض المشاريع' : 'Community, Leaderboard & Project Showcase'}</h1>
        </div>
        <div class="tabs">
          <button type="button" class="tab-btn ${!STATE.communityEligible ? 'active' : ''}" data-action="comm-gate" data-val="false">${ar ? 'قبل 50% (49.9%)' : 'Before 50% (49.9%)'}</button>
          <button type="button" class="tab-btn ${STATE.communityEligible ? 'active' : ''}" data-action="comm-gate" data-val="true">${ar ? 'بعد 50% (54%)' : 'After 50% (54%)'}</button>
        </div>
      </div>

      ${!STATE.communityEligible ? `
        <div class="card" style="max-width:640px;margin:2rem auto;text-align:center;padding:2.25rem;">
          <div style="font-size:2.5rem;margin-bottom:0.65rem;">${IC("sparkle", true)}</div>
          <h2 style="margin:0 0 0.45rem;">${ar ? 'مساحة تعلم هادئة بدون ضغط منافسة' : 'Calm Learning Space — No Competitive Pressure'}</h2>
          <p class="text-sm muted" style="margin:0 0 1.25rem;">${ar ? 'تقدمك في Full Track حاليًا 49.9%. وفق سياسة المنصة (AC-22)، لا تظهر دعوة الاشتراك في لوحة الترتيب قبل إتمام 50% من المسار الكامل.' : 'Your Full Track completion is 49.9%. Per AC-22, leaderboard invitations only appear once you reach 50% Full Track completion.'}</p>
          <div class="progress-track lg" style="max-width:360px;margin:0 auto 1rem;"><div class="progress-fill" style="width:49.9%;"></div></div>
          <button type="button" class="btn btn-primary" data-nav="roadmap">${ar ? 'إكمال 0.1% المتبقية' : 'Complete Remaining 0.1%'}</button>
        </div>
      ` : !STATE.communityOptedIn ? `
        <div class="card" style="max-width:620px;margin:1.5rem auto;padding:1.75rem;">
          <span class="badge badge-success" style="margin-bottom:0.5rem;">${IC("target", true)} ${ar ? 'مؤهل (54% Full Track)' : 'Eligible (54% Full Track)'}</span>
          <h2 style="margin:0 0 0.4rem;">${ar ? 'دعوة اختيارية للانضمام إلى المجتمع' : 'Optional Invitation to Join Community'}</h2>
          <p class="text-sm muted" style="margin:0 0 1rem;">${ar ? 'الانضمام اختياري بالكامل وباسم مستعار فقط. لا يظهر اسمك الحقيقي أو بريدك أبدًا، ويمكنك الانسحاب في أي لحظة.' : 'Joining is 100% optional using a pseudonym. Your real name & email stay hidden, and you can withdraw anytime.'}</p>
          <label class="field-label">${ar ? 'اختر اسمًا مستعارًا فريدًا' : 'Choose a Unique Pseudonym'}</label>
          <input type="text" class="input mono" id="pseudo-input" value="${STATE.pseudonym}" style="margin-bottom:1rem;" />
          <button type="button" class="btn btn-primary" data-action="comm-optin">${ar ? 'أوافق وأريد الانضمام باسم مستعار' : 'Consent & Join with Pseudonym'}</button>
        </div>
      ` : `
        <div class="banner" style="margin-bottom:1.25rem;">
          <div class="text-sm">
            <strong>${IC("user", true)} ${ar ? `أنت مشارك بالاسم المستعار: ${STATE.pseudonym}` : `Participating as Pseudonym: ${STATE.pseudonym}`}</strong>
            <span class="muted"> — ${ar ? 'بيانات Google/GitHub مخفية بالكامل' : 'OAuth identity completely hidden'}</span>
          </div>
          <button type="button" class="btn btn-danger btn-sm" data-action="comm-withdraw">${ar ? 'انسحاب وإخفاء ظهوري فورًا' : 'Withdraw & Hide Profile'}</button>
        </div>

        <div class="grid-main-side">
          <div class="stack-md">
            <div class="card">
              <div class="card-header">
                <h3 class="card-title">${IC("achievements", true)} ${ar ? 'لوحة الترتيب (أسماء مستعارة فقط)' : 'Opt-In Leaderboard (Pseudonyms Only)'}</h3>
                <span class="badge badge-neutral">≥ 50% Full Track</span>
              </div>
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr><th>#</th><th>${ar ? 'الاسم المستعار' : 'Alias'}</th><th>Level</th><th>Full Track</th><th>XP</th></tr>
                  </thead>
                  <tbody>
                    ${DATA.leaderboard.map((u) => `
                      <tr style="${u.isMe ? 'background:var(--accent-soft);font-weight:700;' : ''}">
                        <td>#${u.rank}</td>
                        <td class="mono">${u.alias} ${u.isMe ? `<span class="badge badge-accent">${ar ? 'أنت' : 'You'}</span>` : ''}</td>
                        <td>Lv.${u.level}</td>
                        <td>${u.fullPct}%</td>
                        <td class="fw-bold">${u.xp.toLocaleString()} XP</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>

            <div class="card">
              <div class="card-header">
                <h3 class="card-title">${IC("folder", true)} ${ar ? 'معرض مشاريع الطلاب (نشر اختياري)' : 'Student Project Showcase (Opt-In)'}</h3>
                <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'فتح نموذج نشر مشروع جديد من ملفك' : 'Opened publish project dialog'}">+ ${ar ? 'نشر مشروع' : 'Share Project'}</button>
              </div>
              <div class="grid-3">
                ${DATA.showcase.map((p) => `
                  <div class="card" style="background:var(--surface-subtle);padding:0.9rem;">
                    <div class="flex-between" style="margin-bottom:0.4rem;">
                      <span class="mono text-xs muted">@${p.alias}</span>
                      ${statusBadge(p.status)}
                    </div>
                    <strong class="text-sm" style="display:block;margin-bottom:0.45rem;">${L(p.title)}</strong>
                    <div class="flex-between text-xs">
                      <span>${p.skills.join(' • ')}</span>
                      <button type="button" class="btn btn-sm" style="padding:0.15rem 0.45rem;" data-action="toast" data-msg="${ar ? 'تم تسجيل البلاغ لمراجعة المشرف' : 'Report sent to community moderator'}">${IC("flag", true)}</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>

          <div class="stack-md">
            <div class="card">
              <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("community", true)} ${ar ? 'الأصدقاء (بطلب وقبول)' : 'Friends (Request & Accept)'}</h3>
              <div class="stack-sm">
                <div class="flex-between" style="padding:0.6rem;border:1px solid var(--border);border-radius:10px;">
                  <div>
                    <div class="mono text-sm fw-bold">cairo_gridder</div>
                    <div class="text-xs muted">${ar ? 'طلب صداقة جديد' : 'Incoming request'}</div>
                  </div>
                  <div class="flex-center">
                    <button type="button" class="btn btn-primary btn-sm" data-action="toast" data-msg="${ar ? 'تم قبول طلب الصداقة' : 'Friend request accepted'}">✓</button>
                    <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'تم حظر المستخدم' : 'User blocked'}">${IC("block", true)}</button>
                  </div>
                </div>
              </div>
              <div class="divider"></div>
              <div class="text-xs muted">ⓘ ${ar ? 'لا توجد مجموعات مذاكرة أو تعليقات داخل الدروس وفق نطاق المنتج (F35).' : 'No study groups or lesson comments per product scope (F35).'}</div>
            </div>
          </div>
        </div>
      `}
    `;
  }

  function renderCertificate() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'شهادة واحدة لنهاية Full Track فقط (PRD §22.3)' : 'Single Full-Track Certificate Only (PRD §22.3)'}</div>
          <h1>${ar ? 'الشهادة الداخلية وصفحة التحقق العامة' : 'Internal Certificate & Public Verifier'}</h1>
        </div>
        <div class="tabs">
          <button type="button" class="tab-btn ${!STATE.certUnlockedPreview ? 'active' : ''}" data-action="cert-mode" data-val="false">${ar ? 'حالة غير مكتمل (Core فقط)' : 'Locked (Core Only)'}</button>
          <button type="button" class="tab-btn ${STATE.certUnlockedPreview ? 'active' : ''}" data-action="cert-mode" data-val="true">${ar ? 'معاينة بعد 100% Full Track' : '100% Full Track Preview'}</button>
        </div>
      </div>

      ${!STATE.certUnlockedPreview ? `
        <div class="card" style="max-width:600px;margin:1.5rem auto;text-align:center;padding:2rem;">
          <div style="font-size:2.4rem;margin-bottom:0.5rem;">${IC("lock", true)}</div>
          <h2 style="margin:0 0 0.4rem;">${ar ? 'الشهادة تتطلب إتمام Full Track بالكامل (AC-23)' : 'Certificate Requires 100% Full Track (AC-23)'}</h2>
          <p class="text-sm muted">${ar ? 'إتمام Core Track وحده لا يصدر شهادة Full Track. أكمل المهارات الإضافية (Jest, TypeScript, SASS) لإصدار شهادتك.' : 'Finishing Core Track alone does not issue a certificate. Complete all Extra skills to unlock.'}</p>
        </div>
      ` : `
        <div class="grid-main-side">
          <div class="cert-frame">
            <div class="cert-seal">E</div>
            <div style="font-size:0.8rem;font-weight:800;letter-spacing:0.1em;color:#146348;text-transform:uppercase;">ELZERO LEARNING COMPANION</div>
            <h2 style="margin:0.5rem 0 0.25rem;font-size:1.7rem;">${ar ? 'شهادة إتمام المسار الكامل (Full Track)' : 'Full Track Completion Certificate'}</h2>
            <p style="margin:0 0 1.25rem;color:#475b53;font-size:0.9rem;">${ar ? 'يُشهد بأن المتعلم أتم جميع متطلبات مسار Front-End (الأساسية والإضافية) — الإصدار v1.2' : 'This certifies that the learner completed all Front-End Main & Extra Track requirements — Edition v1.2'}</p>
            <div style="font-size:1.85rem;font-weight:900;color:#13221d;margin-bottom:1.1rem;border-bottom:2px solid #c8d2cc;display:inline-block;padding:0 1.5rem 0.35rem;">Eslam Bahaa</div>
            <div class="flex-between" style="max-width:460px;margin:1rem auto;font-size:0.8rem;color:#475b53;">
              <span><strong>${ar ? 'تاريخ الإصدار:' : 'Issued:'}</strong> 2026-11-20</span>
              <span class="mono"><strong>ID:</strong> ELC-9F4A-72B1-88C0</span>
            </div>
            <div style="margin-top:1rem;padding:0.6rem 0.9rem;background:#fef3dc;color:#7c4705;border-radius:8px;font-size:0.76rem;font-weight:700;">
              ⓘ شهادة إكمال غير رسمية، وليست صادرة من أكاديمية الزيرو — Unofficial Completion Certificate, Not Issued by Elzero Web School
            </div>
          </div>

          <div class="stack-md">
            <div class="card">
              <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("download", true)} ${ar ? 'التنزيل والمشاركة الاختيارية' : 'Download & Optional Sharing'}</h3>
              <button type="button" class="btn btn-primary" style="width:100%;margin-bottom:0.85rem;" data-action="toast" data-msg="${ar ? 'جارٍ تنزيل ملف PDF واحد فريد للشهادة (محاكاة)' : 'Downloading unique PDF certificate (simulated)'}">' + IC('note', true) + ' ${ar ? 'تنزيل الشهادة PDF' : 'Download PDF Certificate'}</button>
              <div class="flex-between">
                <div>
                  <div class="text-sm fw-bold">${ar ? 'تفعيل رابط التحقق العام' : 'Enable Public Verify Link'}</div>
                  <div class="text-xs muted">${ar ? 'يمكنك إيقافه في أي وقت' : 'Revocable anytime'}</div>
                </div>
                <button type="button" class="switch" role="switch" aria-checked="${STATE.certPublicLink}" data-action="toggle-cert-link"><span class="switch-thumb"></span></button>
              </div>
            </div>

            <div class="card" style="background:var(--surface-subtle);">
              <h3 class="card-title" style="margin-bottom:0.5rem;">${IC("search", true)} ${ar ? 'معاينة صفحة التحقق العامة' : 'Public Verifier Preview'}</h3>
              ${STATE.certPublicLink ? `
                <div class="stack-sm text-xs">
                  <div class="flex-between"><span>${ar ? 'الحالة:' : 'Status:'}</span><span class="badge badge-success">${ar ? 'صالحة ✓' : 'Valid ✓'}</span></div>
                  <div class="flex-between"><span>${ar ? 'الاسم المعروض:' : 'Display Name:'}</span><strong>Eslam Bahaa</strong></div>
                  <div class="flex-between"><span>${ar ? 'الإصدار:' : 'Edition:'}</span><strong>Front-End Full Track v1.2</strong></div>
                  <div class="divider"></div>
                  <div class="muted">${IC("lock", true)} ${ar ? 'خصوصية محمية: لا تظهر الصفحة البريد الإلكتروني أو الدرجات التفصيلية أو إجمالي XP.' : 'Privacy-safe: Never exposes email, detailed grades, or total XP.'}</div>
                </div>
              ` : `<p class="text-xs muted" style="margin:0;">${ar ? 'رابط التحقق العام معطّل حاليًا.' : 'Public verification link is currently disabled.'}</p>`}
            </div>
          </div>
        </div>
      `}
    `;
  }

  function renderProfile() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'ملف خاص افتراضيًا (PRD §10 & F07)' : 'Private by Default (PRD §10 & F07)'}</div>
          <h1>${ar ? 'الملف الشخصي وأدلة المهارات' : 'Private Profile & Portfolio'}</h1>
        </div>
        <span class="badge badge-success">${IC("lock", true)} ${ar ? 'البروفايل خاص' : 'Profile Private'}</span>
      </div>
      <div class="grid-main-side">
        <div class="stack-md">
          <div class="card flex-between">
            <div class="flex-center" style="gap:1rem;">
              <div class="avatar" style="width:62px;height:62px;font-size:1.4rem;">إب</div>
              <div>
                <h2 style="margin:0;">${ar ? 'إسلام بهاء' : 'Eslam Bahaa'}</h2>
                <div class="text-sm muted">${ar ? 'حساب OAuth خاص — البريد مخفي ولا يُنشر أبدًا' : 'Private OAuth Account — Email hidden & never published'}</div>
                <div class="flex-center" style="margin-top:0.4rem;">
                  <span class="badge badge-accent">Level 7 • 1,240 XP</span>
                  <span class="badge badge-neutral mono">Alias: ${STATE.pseudonym}</span>
                </div>
              </div>
            </div>
            <button type="button" class="btn btn-sm" data-nav="settings">${ar ? 'تعديل الإعدادات' : 'Edit Settings'}</button>
          </div>

          <div class="card">
            <h3 class="card-title" style="margin-bottom:0.85rem;">${IC("briefcase", true)} ${ar ? 'مشاريع الـ Portfolio' : 'Portfolio Projects'}</h3>
            <div class="grid-2">
              <div class="card" style="background:var(--surface-subtle);">
                <div class="flex-between" style="margin-bottom:0.4rem;">
                  <strong>HTML/CSS Responsive Store</strong>
                  ${statusBadge('reviewed_passed')}
                </div>
                <p class="text-xs muted" style="margin:0;">${ar ? 'تمت المراجعة وفق Rubric معتمد • +60 XP' : 'Reviewed against official Rubric • +60 XP'}</p>
              </div>
              <div class="card" style="background:var(--surface-subtle);">
                <div class="flex-between" style="margin-bottom:0.4rem;">
                  <strong>JS DOM Expense Tracker</strong>
                  ${statusBadge('self_reported')}
                </div>
                <p class="text-xs muted" style="margin:0;">${ar ? 'رابط GitHub مسلّم (الرابط وحده لا يثبت الجودة)' : 'GitHub link submitted (Link alone does not verify quality)'}</p>
              </div>
            </div>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("shield", true)} ${ar ? 'الأدلة الموثقة' : 'Verified Evidence'}</h3>
          <div class="stack-sm text-sm">
            <div class="card" style="background:var(--surface-subtle);padding:0.8rem;">
              <div class="flex-between"><strong>CSS Placement</strong><span class="badge badge-purple">platform_verified</span></div>
              <div class="text-xs muted" style="margin-top:0.25rem;">87% (T:82% / P:90%) • 2026-11-12</div>
            </div>
            <div class="card" style="background:var(--surface-subtle);padding:0.8rem;">
              <div class="flex-between"><strong>HTML Stage</strong><span class="badge badge-success">learned_completed</span></div>
              <div class="text-xs muted" style="margin-top:0.25rem;">37/37 Lessons • 47/47 Tasks</div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderSettings() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'التفضيلات والخصوصية وإدارة النسخ' : 'Preferences, Privacy & Content Versions'}</div>
          <h1>${ar ? 'الإعدادات' : 'Settings'}</h1>
        </div>
      </div>

      <div class="grid-2">
        <div class="card stack-md">
          <h3 class="card-title">${IC("palette", true)} ${ar ? 'العرض والوصولية (WCAG 2.2 AA)' : 'Display & Accessibility (WCAG 2.2 AA)'}</h3>
          <div class="flex-between">
            <div><strong class="text-sm">${ar ? 'اللغة والاتجاه' : 'Language & Direction'}</strong><div class="text-xs muted">RTL / LTR</div></div>
            <button type="button" class="btn btn-sm" data-action="toggle-lang">${isAr() ? 'التبديل إلى English (LTR)' : 'Switch to العربية (RTL)'}</button>
          </div>
          <div class="flex-between">
            <div><strong class="text-sm">${ar ? 'المظهر (فاتح / داكن)' : 'Theme (Light / Dark)'}</strong><div class="text-xs muted">${ar ? 'يحفظ بين الجلسات' : 'Persists across sessions'}</div></div>
            <button type="button" class="btn btn-sm" data-action="toggle-theme">${STATE.theme === 'light' ? '' + IC('moon', true) + ' Dark' : '' + IC('sun', true) + ' Light'}</button>
          </div>
          <div class="flex-between">
            <div><strong class="text-sm">${ar ? 'تقليل الحركة (Reduced Motion)' : 'Reduced Motion'}</strong><div class="text-xs muted">${ar ? 'إيقاف الانتقالات والـ Confetti' : 'Disables animations & confetti'}</div></div>
            <button type="button" class="switch" role="switch" aria-checked="${STATE.reducedMotion}" data-action="toggle-motion"><span class="switch-thumb"></span></button>
          </div>
          <div class="flex-between">
            <div><strong class="text-sm">${ar ? 'إظهار رفيق التعلم (Mascot)' : 'Show Learning Mascot (F41)'}</strong><div class="text-xs muted">${ar ? 'اختياري ويمكن إخفاؤه بالكامل' : 'Optional & completely hideable'}</div></div>
            <button type="button" class="switch" role="switch" aria-checked="${STATE.showMascot}" data-action="toggle-mascot"><span class="switch-thumb"></span></button>
          </div>
        </div>

        <div class="card stack-md">
          <h3 class="card-title">${IC("lock", true)} ${ar ? 'نسخة المحتوى والبيانات والخصوصية' : 'Content Version & Data Privacy'}</h3>
          <div class="flex-between">
            <div>
              <strong class="text-sm">${ar ? `نسخة المسار الحالية: ${STATE.contentVersion}` : `Active Track Version: ${STATE.contentVersion}`}</strong>
              <div class="text-xs muted">${ar ? 'الانتقال للنسخة الجديدة اختياري بموافقتك (AC-26)' : 'Migration is opt-in with full Diff preview (AC-26)'}</div>
            </div>
            <button type="button" class="btn btn-soft btn-sm" data-action="open-migration-modal">${ar ? 'فحص التحديث v1.3' : 'Inspect v1.3 Diff'}</button>
          </div>
          <div class="divider"></div>
          <div class="flex-between">
            <div>
              <strong class="text-sm">${ar ? 'تصدير بياناتك' : 'Export Your Data'}</strong>
              <div class="text-xs muted">${ar ? 'ملف JSON قابل للقراءة (تقدم، ملاحظات، XP)' : 'Readable JSON export (progress, notes, XP)'}</div>
            </div>
            <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'تم تجهيز ملف تصدير بياناتك (elzero-export.json)' : 'Prepared your data export (elzero-export.json)'}">⬇ JSON</button>
          </div>
          <div class="flex-between">
            <div>
              <strong class="text-sm" style="color:var(--danger);">${ar ? 'حذف الحساب نهائيًا' : 'Delete Account Permanently'}</strong>
              <div class="text-xs muted">${ar ? 'يزيل بيانات الحساب والملاحظات والظهور المجتمعي' : 'Removes account, notes & community visibility'}</div>
            </div>
            <button type="button" class="btn btn-danger btn-sm" data-action="open-delete-modal">${ar ? 'طلب الحذف' : 'Delete'}</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderAdmin() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'لوحة الإدارة والصلاحيات (Role-Gated • PRD §9.2 & §10)' : 'Role-Gated Admin Console (PRD §9.2 & §10)'}</div>
          <h1>${ar ? 'إدارة نسخ المحتوى وقائمة المراجعة البشرية' : 'Content Versioning & Manual Review Queue'}</h1>
        </div>
        <span class="badge badge-purple">${IC("lock", true)} Role: Publisher & Reviewer</span>
      </div>

      <div class="grid-2" style="margin-bottom:1.25rem;">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">${IC("folder", true)} ${ar ? 'مقترح إصدار محتوى v1.3 (Diff Review)' : 'Draft Content Release v1.3 (Diff Review)'}</h3>
            <span class="badge badge-warning">${ar ? 'بانتظار اعتماد الناشر' : 'Awaiting Publisher'}</span>
          </div>
          <div class="stack-sm" style="margin-bottom:1rem;">
            <div class="diff-add">+ [Reactjs] Lesson #15: Custom Hooks & Data Fetching (Verified Link ✓)</div>
            <div class="diff-add">+ [Reactjs] Lesson #16: React Router Basics (Verified Link ✓)</div>
            <div class="diff-mod">~ [HTML] Assignments 1–5 source URL canonicalized (Copyright Checked ✓)</div>
          </div>
          <div class="flex-between">
            <button type="button" class="btn btn-primary btn-sm" data-action="toast" data-msg="${ar ? 'تم نشر v1.3 مع تسجيل Audit Event دون تعديل تقدم الطلاب صامتًا' : 'Published v1.3 with Audit Event; learner progress preserved'}">' + IC('rocket', true) + ' ${ar ? 'اعتماد ونشر v1.3' : 'Approve & Publish v1.3'}</button>
            <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'تفعيل التراجع الآمن كنسخة جديدة v1.2.1' : 'Safe Rollback triggered as new version v1.2.1'}">↺ ${ar ? 'تراجع آمن Rollback' : 'Safe Rollback'}</button>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">${IC("note", true)} ${ar ? 'سجل التدقيق (Audit Log)' : 'Privileged Audit Log'}</h3>
          </div>
          <div class="stack-sm text-xs mono">
            <div class="card" style="padding:0.6rem;background:var(--surface-subtle);">2026-11-20 14:02 • content.diff.reviewed • by editor_01</div>
            <div class="card" style="padding:0.6rem;background:var(--surface-subtle);">2026-11-18 16:05 • submission.rubric.approved • SUB-410</div>
            <div class="card" style="padding:0.6rem;background:var(--surface-subtle);">2026-11-17 11:20 • xp.ledger.reversal • XP-901</div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">${IC("user", true)} ${ar ? 'قائمة المراجعة البشرية (Submissions & Placement Practicals)' : 'Manual Review Queue (Submissions & Placement Practicals)'}</h3>
          <span class="badge badge-info">SLA: 24h</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>ID</th><th>${ar ? 'المتعلم (مستعار)' : 'Learner (Alias)'}</th><th>${ar ? 'النوع' : 'Type'}</th><th>${ar ? 'نتيجة الفحص الآلي' : 'Auto Check'}</th><th>${ar ? 'الحالة' : 'Status'}</th><th>${ar ? 'إجراء' : 'Action'}</th></tr>
            </thead>
            <tbody>
              ${DATA.adminQueue.map((q) => `
                <tr>
                  <td class="mono text-xs">${q.id}</td>
                  <td class="mono">${q.alias}</td>
                  <td>${q.type}</td>
                  <td class="text-xs">${q.autoScore}</td>
                  <td>${statusBadge(q.status)}</td>
                  <td>
                    <button type="button" class="btn btn-primary btn-sm" data-action="toast" data-msg="${ar ? `تم اعتماد ${q.id} وتسجيل النتيجة ذريًا` : `Approved ${q.id} atomically`}">${ar ? 'اعتماد' : 'Approve'}</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderDesignSystem() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> Design System & UI Kit</div>
          <h1>${ar ? 'نظام التصميم الكامل — Elzero Learning Companion' : 'Complete Design System — Elzero Learning Companion'}</h1>
          <p>${ar ? 'مرجع الألوان والخطوط والشارات وحالات التفاعل المبني على هوية Emerald Forest في المستودع الحالي مع دعم RTL/LTR وLight/Dark وWCAG 2.2 AA.' : 'Color tokens, typography, per-skill badges, status pills & components built on the repo’s Emerald Forest palette.'}</p>
        </div>
      </div>

      <div class="stack-md">
        <div class="card">
          <h3 class="card-title" style="margin-bottom:0.85rem;">${IC("palette", true)} ${ar ? 'ألوان المهارات الثمانية (F40 — مع أيقونة وتسمية نصية)' : '8 Per-Skill Color & Icon Tokens (F40)'}</h3>
          <div class="grid-4">
            ${DATA.courses.map((c) => `
              <div class="card" style="padding:0.85rem;display:flex;align-items:center;gap:0.65rem;">
                <span style="width:48px;height:48px;border-radius:14px;background:${c.color};color:#fff;display:grid;place-items:center;flex-shrink:0;">${c.icon}</span>
                <div>
                  <div class="fw-bold text-sm">${L(c.name)}</div>
                  <div class="text-xs muted">${c.classification.toUpperCase()} • ${c.lessons}L/${c.assignments}A</div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <h3 class="card-title" style="margin-bottom:0.85rem;">${IC("bookmark", true)} ${ar ? 'شارات الحالات الدلالية' : 'Semantic Status Badges'}</h3>
            <div class="flex-center" style="flex-wrap:wrap;gap:0.5rem;">
              ${statusBadge('completed_learning')}
              ${statusBadge('completed_alternative')}
              ${statusBadge('bypassed_placement')}
              ${statusBadge('in_progress')}
              ${statusBadge('available')}
              ${statusBadge('locked')}
              ${statusBadge('manual_pending')}
              ${statusBadge('self_reported')}
              ${statusBadge('failed')}
            </div>
          </div>

          <div class="card">
            <h3 class="card-title" style="margin-bottom:0.85rem;">${IC("focus", true)} ${ar ? 'الأزرار والتفاعل' : 'Buttons & Interactive Controls'}</h3>
            <div class="flex-center" style="flex-wrap:wrap;gap:0.5rem;">
              <button type="button" class="btn btn-primary">${ar ? 'زر أساسي Primary' : 'Primary Action'}</button>
              <button type="button" class="btn btn-soft">${ar ? 'زر ناعم Soft' : 'Soft Accent'}</button>
              <button type="button" class="btn">${ar ? 'زر ثانوي Default' : 'Secondary'}</button>
              <button type="button" class="btn btn-danger">${ar ? 'إجراء خطر Danger' : 'Danger'}</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  return {
    planner: renderPlanner,
    progress: renderProgress,
    achievements: renderAchievements,
    community: renderCommunity,
    certificate: renderCertificate,
    profile: renderProfile,
    settings: renderSettings,
    admin: renderAdmin,
    designSystem: renderDesignSystem
  };
};
