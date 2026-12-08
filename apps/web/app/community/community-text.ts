// Shared by the server page and the client view, so it is not a client module.
export const communityText = {
  en: {
    signIn: 'Sign in to see the community.',
    error: 'The community could not be loaded.',
    locked: 'The community opens when you complete 50% of the Full Track.',
    attribution:
      'Independent and unofficial companion. Not affiliated with or issued by Elzero Web School.',
    inviteTitle: 'You are invited to the community',
    inviteBody:
      'You reached 50% of the Full Track. Joining is optional. You appear only under a pseudonym, with your rank and Full Track %. Your name, email and accounts are never shown.',
    stepConsent: 'Step 1: Opt in',
    consentLabel: 'I choose to appear on the community leaderboard',
    stepAlias: 'Step 2: Choose a pseudonym',
    aliasLabel: 'Pseudonym',
    aliasHint:
      '3 to 20 characters: a to z, 0 to 9 and _, starting with a letter. Do not use your name or email.',
    join: 'Join the community',
    memberTitle: 'You are a member',
    memberAs: 'You appear as',
    hiddenAs: 'Your reserved pseudonym',
    change: 'Change pseudonym',
    withdraw: 'Leave and hide me',
    withdrawHint:
      'Leaving hides you from the leaderboard at once. Your progress stays private and is kept.',
    board: 'Leaderboard',
    rank: 'Rank',
    alias: 'Pseudonym',
    pct: 'Full Track %',
    empty: 'Nobody has joined yet.',
    boardError: 'The leaderboard could not be loaded.',
    notices: {
      joined: 'You joined the community.',
      left: 'You left the community and are hidden from the leaderboard.',
      aliasChanged: 'Your pseudonym was changed.',
    },
    errors: {
      invalid_alias: 'Choose another pseudonym that follows the rules.',
      alias_taken: 'This pseudonym is taken. Try another one.',
      below_threshold:
        'The community opens when you complete 50% of the Full Track.',
      already_joined: 'You already joined the community.',
      not_joined: 'Join the community first.',
      unauthenticated: 'Sign in again to continue.',
      unavailable: 'The community service is unavailable.',
      failed: 'That did not work. Try again.',
    } as Record<string, string>,
  },
  ar: {
    signIn: 'سجّل الدخول لرؤية المجتمع.',
    error: 'تعذّر تحميل المجتمع.',
    locked: 'يُفتح المجتمع عندما تُكمل 50% من المسار الكامل.',
    attribution:
      'رفيق تعلم مستقل وغير رسمي، غير تابع لأكاديمية الزيرو ولا صادر عنها.',
    inviteTitle: 'أنت مدعو للانضمام إلى المجتمع',
    inviteBody:
      'وصلت إلى 50% من المسار الكامل. الانضمام اختياري. تظهر باسم مستعار فقط مع ترتيبك ونسبة المسار الكامل، ولا يظهر اسمك أو بريدك أو حساباتك أبدًا.',
    stepConsent: 'الخطوة 1: الموافقة',
    consentLabel: 'أوافق على الظهور في لوحة صدارة المجتمع',
    stepAlias: 'الخطوة 2: اختر اسمًا مستعارًا',
    aliasLabel: 'الاسم المستعار',
    aliasHint:
      'من 3 إلى 20 حرفًا: a إلى z و0 إلى 9 و_، ويبدأ بحرف. لا تستخدم اسمك أو بريدك.',
    join: 'انضم إلى المجتمع',
    memberTitle: 'أنت عضو في المجتمع',
    memberAs: 'تظهر باسم',
    hiddenAs: 'اسمك المستعار المحجوز',
    change: 'تغيير الاسم المستعار',
    withdraw: 'مغادرة وإخفائي',
    withdrawHint:
      'المغادرة تخفيك من لوحة الصدارة فورًا. يبقى تقدمك خاصًا ومحفوظًا.',
    board: 'لوحة الصدارة',
    rank: 'الترتيب',
    alias: 'الاسم المستعار',
    pct: 'نسبة المسار الكامل',
    empty: 'لم ينضم أحد بعد.',
    boardError: 'تعذّر تحميل لوحة الصدارة.',
    notices: {
      joined: 'انضممت إلى المجتمع.',
      left: 'غادرت المجتمع، وأصبحت مخفيًا من لوحة الصدارة.',
      aliasChanged: 'تم تغيير اسمك المستعار.',
    },
    errors: {
      invalid_alias: 'اختر اسمًا مستعارًا آخر يتبع القواعد.',
      alias_taken: 'هذا الاسم المستعار مستخدم. جرّب اسمًا آخر.',
      below_threshold: 'يُفتح المجتمع عندما تُكمل 50% من المسار الكامل.',
      already_joined: 'أنت منضم إلى المجتمع بالفعل.',
      not_joined: 'انضم إلى المجتمع أولًا.',
      unauthenticated: 'سجّل الدخول مرة أخرى للمتابعة.',
      unavailable: 'خدمة المجتمع غير متاحة حاليًا.',
      failed: 'لم تنجح العملية. حاول مرة أخرى.',
    } as Record<string, string>,
  },
} as const;
