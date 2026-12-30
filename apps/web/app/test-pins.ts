/**
 * Expected sha256 digests for the web tests' "unchanged" checks, in one place.
 *
 * Each value guards a file, folder, slice, copy table or rendered markup that
 * a test keeps byte-identical; the test computes the digest exactly as it did
 * before and compares it with the value here. Changing a value here is a
 * deliberate decision to accept a change to what it guards: re-take it only
 * when the change is intended, and say in the PR which pins moved and why.
 *
 * Test data only: imported by *.test.ts, never by product code. pages-wake's
 * apps/web/app/ tree digest leaves this file out, as it leaves out the tests.
 */

/**
 * Whole files, by path relative to apps/web/app/ (as the tests write it):
 * sha256 of the file read as UTF-8 text, i.e. sha(read(path)) with
 * read = readFileSync(url, 'utf8'). Pinned by the admin-*-restyle,
 * certificate-restyle, community-restyle, settings-view, dashboard-wake and
 * planner-view tests; one entry serves every test that pins that file.
 */
export const fileText = {
  '../../../packages/database/src/admin-actions.ts':
    '491a5fd3073d38cfcd31455cdc7513bcfa801cf7a4925b1079029a85b906dd9c',
  '../../../packages/database/src/admin-roles.ts':
    '84ff5462e594f162566060f47ff25524330732a96419289892d8b424ca67e475',
  '../../../packages/database/src/analytics.ts':
    '1aabf61cf998348a199be11506bfb80d3919e84e31c518c19fd9647a245678ca',
  '../../../packages/database/src/certificates.ts':
    '2b2552301b676e13d27d573bd97cc3f123436a110046f1080c16417cfbee8d59',
  '../../../packages/database/src/content-admin.ts':
    '42432bf6fd9186edfcc9cd69780084f2f46febd60b3cf192a83b59da59862b60',
  '../../../packages/database/src/manual-review.ts':
    '0634df9c1dd5acbac163a8c881aa4c0145e10b9bdc011174ff040643d995619e',
  // re-taken for #41 41b (check and review results)
  // re-taken for 0044 (code submissions)
  '../../../packages/database/src/review-queue.ts':
    '62492aa0aca57432825252a995932385cfb863847609cdd09039fc94a5e37565',
  '../../../packages/database/src/xp.ts':
    '8c34cea2d81d0a3e05ddc66f4c55c8efb51eaed730170325976006d51d5d2ec6',
  '../../../packages/shared/src/admin-actions.ts':
    'e73f6ab02878077285b02c4c76f1a9ab8de81f31fb5a9f3d4b6f9e65e9a93539',
  '../../../packages/shared/src/admin-roles.ts':
    '1d82e14e49930570052e1deb23a6ba4ebb1bd09cc9f2de9dd8e272609fe4dcca',
  '../../../packages/shared/src/analytics.ts':
    '8570dd8f79213551d67fd4aa122a165512f687859152d9ba9dd8431a2516b237',
  '../../../packages/shared/src/content-admin.ts':
    '24b8396865467fde7c578f1790ba973c0ee7f891338028ff1b7b27a8cb3eb942',
  '../../../packages/shared/src/manual-review.ts':
    '1392d03d208b7611d11c1974c670b974fbf47084361cad738785e6fe5d4a5dc2',
  // re-taken for #41 41b (check and review results)
  // re-taken for 0044 (code submissions)
  '../../../packages/shared/src/review-queue.ts':
    '04df275d69e4014a54d23b8f04934a5f34e8b48460eb876f8ffc5becb0fd4a49',
  '../../api/src/admin-actions.ts':
    '778254438d6bc262a1dc5129447df4b1e7af5f8b3dd02b8cd6292dec63206d40',
  '../../api/src/admin-roles.ts':
    'b2e1193b5b51665fe0ab20321dc81ea9e5176d8e4b93eae0ba0daa0d6fc51d11',
  '../../api/src/analytics.ts':
    '5e6fe11368261725af3be727656e6065c07b988dac105a74264d7ff73f5ed403',
  '../../api/src/content-admin.ts':
    '51caaa583e0c6c2e7a04dc4d35da9613369baf56416c646ba2ea143de2d80c00',
  '../../api/src/manual-review.ts':
    'bc44c87cfa2d1741422013ff683a8cc7edb64bf35842ac0433fdac1e399ea587',
  '../../api/src/review-queue.ts':
    'bc2bef6646279b67044ed03c1deef6e641631357c0b3a2615a2f3abb37d078f0',
  // re-taken for #112 112a: security headers and the cross-site write check
  '../middleware.ts':
    'd857c8218ab7c3d6f94f4c67c42b2d3959bf4db8e11e9d86346d8a7c832a76be',
  './admin/actions-copy.ts':
    '8031560ec9ad7b7854d07b7ccd9fac0b45eab5981cdcbc2e976494ce38e2c843',
  './admin/actions-refusal.tsx':
    'beb0f4140bd9537fe209816488fef77859ac9988fce7ae288b39c19cb67ab06a',
  './admin/actions.ts':
    '4ada9ac3b36657bb3e285d8c232cd662d419ff1a4fd57c8d5d0336a6f77c117d',
  './admin/admin-nav.tsx':
    '4de034cbe14f08a5633c74756ebe206f821c003b736632383f934bcdf32eb3c4',
  './admin/analytics-copy.ts':
    'a3775b10c7f91170a84a0c6b4b0b145e6b17a4a8a46c44a2acfdebdfb73dcbe5',
  './admin/certificates/actions.ts':
    '7ac3c35984d36f5c337939349c7acda49cb655f5ab256a98f33b1f3c3780c6b4',
  './admin/copy.ts':
    'e72eadbddfa718a00780f75add6d2c6071dd07f4a37622fe78a8ff3f0a1c7925',
  './admin/reason-field.tsx':
    '6252fcc4e5609fce75c6d9569121b922a5fdb22d2b7a1ed325828b6f1e4d343a',
  // re-taken for #41 41b (check and review results)
  // re-taken for 0044 (code submissions)
  './admin/reviews-copy.ts':
    '6c7eec4bc2237c749dcd006debc1b83f798487b33312690521b8463b7dd9593d',
  './admin/reviews/actions.ts':
    'fa66a6b11717a3dfeb3162bba08ed46b449e36584fd13a28c1bbae91da1ba0a5',
  './admin/reviews/refusal.tsx':
    '277befdd65dbfe70cd4df1e035abc26f73bfa9cfd6264c3f11e76f6e20bc7fe8',
  './admin/rewards/actions.ts':
    '3c2b3b618ab7fdca63f10a39acc9c6dc6394194eb1fc57d518c9c6675c1e9a0b',
  './admin/roles-copy.ts':
    '0a9070f0ed5a6c3e7fbcd8615050339d448b6d703b4d301fd88d4a2f8e03023d',
  './admin/roles/actions.ts':
    '091300acb1ec0202e27342277b684da42d93623cf8ad01d6b5343a39a567d2dd',
  // re-taken for 183d: contentAdminRequest tells unavailable from failed
  // re-taken for #41: the start comment of the placement draw
  './api-client.ts':
    '69763fe9664ba0e225fad8c3ea83e929a5c8489ce0091720b7c1d79bd0b16143',
  './api-preferences.ts':
    '5407e12530ceb8300bfcbc7077c9919886794446d4331939f3f6a223257e043a',
  './certificate/actions.ts':
    '69bfaa1cd1c24b2953f51909614cfae60a73a8b9272d090da92834b3a1b094b4',
  './certificate/print.ts':
    'e69847fbe9d7c0274d928d6eff4801d7cffd4bf4ac0a9480b1f67f71c7944f7f',
  './certificates/verify/actions.ts':
    'f382f46b8771cb975d5afbc900a3921e79d001237fe98ef936568c354b69023e',
  './certificates/verify/verify-limit.ts':
    '318cbeec13bebe9c8c6f8c13e7606503bc1b539461bcf9bd9d7ae5b552d6d928',
  './community/actions.ts':
    'ca20ad2b5933f24eb53bc762c8bcf295a69ef8ecf120e7572925462853b57a28',
  './content.ts':
    '9f7d782b31abf2fffe8f79d3b7ddb92f7e128562dc45bb41866bb74d66221682',
  './dashboard/actions.ts':
    'bcbd8eba490f02566a60ed3c7bf3f8577abf1a8abe7b63fb03400349c8b5452b',
  './dashboard/notifications-card.tsx':
    '685760750e42b79f1cfa91875ee62224bb4d46d0e03b18d2b1d4ab04d7507135',
  './dashboard/release-history.tsx':
    '16cbe784c7e8cf603364524969457fa7887c1b94806e11e482eba21d37626277',
  './notifications-view.ts':
    'b66f226d644610f84c4125480a965ac0d58590b080132e6db453bc7e4b60c6cd',
  './onboarding/actions.ts':
    'b5a4d63f3c8fea8ffcfd10f4994fcc88e943e079ea0d8bd03f388dcd897b9e95',
  './page-content.tsx':
    'd32f1ae20873a0e5fd46d3e710dfa4ce9ea09a2d8060c6fc16a16225ca20be67',
  './planner-timer.test.ts':
    '5b67e66e192e960959a3b6ca8ed0b206b8fe50769afd0a8b00346a1cd6f19052',
  './planner-timer.ts':
    'c2421567df90d8e17aba48050564e6f87ff8ec8968ac161398b67c73983c600c',
  './server-preferences.ts':
    'fb04fd4c06b2865c9a7d7537d20ffc5c535856b36c40724667095c6aab8c6631',
  // re-taken for #40 40c (language buttons named from their visible text)
  './shell.tsx':
    'a49c32f2d2eeb4a228738c86ccceafcc87a29a8f739b6e8532649ab2ba68c74f',
  './supabase-server.ts':
    '058c15ee4d8fb0dd2a24364b4af7178872bf320b16481a479694a194193b151a',
  './track-cards.tsx':
    '190f622b25589d9ec1a134e83e3c1f19fec6054f4d6e7e9fb841af47d9280947',
} as const;

/**
 * Whole files, by path relative to apps/web/app/: sha256 of the raw bytes,
 * i.e. sha(readFileSync(url)) (fileSha in pages-wake). Pinned by pages-wake,
 * profile-view and profile-wake. Kept apart from fileText because the helper
 * hashes a Buffer, not decoded text; for valid UTF-8 the two values agree.
 */
export const fileBytes = {
  // re-taken for #40 40b-40d (@playwright/test, @axe-core/playwright and
  // autocannon, the approved devDependencies; test:e2e and load:local)
  // re-taken for #41: the JavaScript exercises
  '../../../package.json':
    'a7957e97f02b474705c3c99084a00419eb5c1c9b2319d8cd7b89b950021635d1',
  '../../../packages/database/.env.example':
    '4977fb45040767d0eb79584c57854a96447c7608bb4ca7879c5a20b1617ee064',
  // re-taken for #125 125b: sucrase (the one approved new dependency)
  // re-taken for #40 40b-40d (the three approved devDependencies) and #112
  // 112d (drizzle-orm 0.45.2, the postcss override)
  // re-taken for pending-submit: the next@15.5.29 patch (React render-phase
  // ping fix) adds patchedDependencies and the patch hash
  // re-taken for #41: the JavaScript exercises
  // re-taken for #41: the React placement projects
  // re-taken for #41: the React placement projects
  '../../../pnpm-lock.yaml':
    'bcfc23a9df7659301bf22d2e97986c490221cb6390b2a8c85013f30d058e894b',
  '../../api/.env.example':
    '15f6fce8ea52742e2c553fcf708f73d19b662d10b458f38ad160ed81f34fbd1e',
  '../.env.example':
    '17cd2ebe8194f0986195591c7e0c9a221af4f7fa7accdfc1b181e2c33437953e',
  // re-taken for #112 112a: security headers and the cross-site write check
  '../middleware.ts':
    'd857c8218ab7c3d6f94f4c67c42b2d3959bf4db8e11e9d86346d8a7c832a76be',
  '../next.config.ts':
    '06be79247af6b1b2a2306219b25e7ca338c7e9c8091de007019e3df12ccdce1b',
  // re-taken for #125 125b: sucrase pinned to an exact version
  // re-taken for #41: the React placement projects
  // re-taken for #41: the React placement projects
  '../package.json':
    '570a8972b36bfea30ff08b3fc27a8be99859a0b9d378922e654c74122b7317f9',
  // re-taken for 183c
  './achievements/achievements-view.tsx':
    '3df760325f275a846b7420c9efea21dc11993c21bcaa86d71cb93c1eccecf21d',
  './achievements/loading.tsx':
    '124831b460e2ab6fb5511741a297f177774af140cfacf5e43a2affcfaa3d097e',
  // re-taken for 183d: contentAdminRequest tells unavailable from failed
  // re-taken for #41: the start comment of the placement draw
  './api-client.ts':
    '69763fe9664ba0e225fad8c3ea83e929a5c8489ce0091720b7c1d79bd0b16143',
  './api-preferences.ts':
    '5407e12530ceb8300bfcbc7077c9919886794446d4331939f3f6a223257e043a',
  './api-reachability.ts':
    '360f40e73ffbdb3122f67413b8330fe1bf23923177678609d97adba98e325e1f',
  './content.ts':
    '9f7d782b31abf2fffe8f79d3b7ddb92f7e128562dc45bb41866bb74d66221682',
  './dashboard/actions.ts':
    'bcbd8eba490f02566a60ed3c7bf3f8577abf1a8abe7b63fb03400349c8b5452b',
  './dashboard/dashboard-copy.ts':
    '3937ff4e3847a6ad33ce6443044de0f60ded03b7d71270e6253e4f99123e2fd0',
  './dashboard/dashboard-header.tsx':
    '5e66cf7a704adb909b1dc8f6c50f19bc79dae8f0298b71924dcb862799a3ba9b',
  './dashboard/dashboard-view.tsx':
    '96714f06f734adef24ea3c793d724068bddc0801793ccd1611e9627812db7213',
  './dashboard/loading.tsx':
    '95d796341915c03f8e1bc7875879c4a09738f21ce903a180caf46ca020ee970b',
  './dashboard/page.tsx':
    '2223d463afa37034d66873c5ed0b8c5ea8e05cd39a6d16d936ffe429282b30ac',
  './dashboard/retry-button.tsx':
    'dc2bdf6db234565ed876502655380b59b6d6980285811ee87883f5b965a33e9b',
  './habits-blocks.tsx':
    '90de7a58a3e05b1b83c77992fd8e13e4ba5b95abca28e68901c70d3f1970c4fb',
  // re-taken for 0044 (submission count labels)
  './habits-view.ts':
    '1ced780113c13dd0a207febb37eb4171a759688cb878039a7a2c045df6b3e8bd',
  './layout.tsx':
    'b36c3e6723baff32f02ffb73bd43fd98fe82ecd4ac7dfabc4cfd56414d31f198',
  './learn/[lesson]/actions.ts':
    '774ef30c14cff8938e8b8b5b159748fe6e7457d31d6be23693fb4a34c047ec8a',
  './learn/[lesson]/lesson-notes.tsx':
    '3de1a702ac0a90a8a1f2a943b27791b434e2d061566aa18db21ded7239288f4d',
  './learn/[lesson]/loading.tsx':
    'c42cda1c9de8161bd5cbe1deaf68133df3d9a9009da755a24de11e2dbda3a332',
  './page-content.tsx':
    'd32f1ae20873a0e5fd46d3e710dfa4ce9ea09a2d8060c6fc16a16225ca20be67',
  './preferences.ts':
    'a341ed07b8a6f218795eb9a7194cc9fc78beda387805317d90f4cd75e68a119e',
  './profile/loading.tsx':
    'dc30da77c4c521d4ba65c1f4592351c0010286366afdd97c5e480bb0dc0b4c67',
  './progress/loading.tsx':
    '6454cbb802f5090525bc66f262158a58bed32c0adfec02664e8bb02347853715',
  // re-taken for 183c
  './progress/progress-view.tsx':
    '68715bb467f180a292c2c073cf7a798fe8ebdf4a90d000da94059212cfa8c83d',
  './server-preferences.ts':
    'fb04fd4c06b2865c9a7d7537d20ffc5c535856b36c40724667095c6aab8c6631',
  './server-waking.tsx':
    '24742434dfadfdbd7ba3840a3e28141ec67f7f907243e36cbda7a59bd3c5e001',
  // re-taken for #40 40c (language buttons named from their visible text)
  './shell.tsx':
    'a49c32f2d2eeb4a228738c86ccceafcc87a29a8f739b6e8532649ab2ba68c74f',
  // re-taken for 183c, then for #117 117b after merging #204 (the placement
  // practical section, before the 183c section), then for 183d (the console
  // output section, last)
  // re-taken for #41 41b (check and review results) after merging #207
  // re-taken for #40 40c (the accessibility section, last), again for its
  // phone scroll padding below the sticky top bar (2.4.11, Shift+Tab)
  // re-taken for #41: the placement choices, link and unlock
  // re-taken for #41: the pictures of the placement questions
  './styles.css':
    '45e2e3da4b159b3415e3a2939214b373927661bbef7ee5b0f23e285dc9d55588',
  './supabase-server.ts':
    '058c15ee4d8fb0dd2a24364b4af7178872bf320b16481a479694a194193b151a',
  './track-cards.tsx':
    '190f622b25589d9ec1a134e83e3c1f19fec6054f4d6e7e9fb841af47d9280947',
  './waking-copy.ts':
    '4eadbe788b0dc756a20d8be8ff62956c8ad39325f1600c3d01330a122ea8756b',
} as const;

/** admin-analytics-restyle.test.ts */
export const adminAnalyticsRestyle = {
  /** page and view text once the allowed 86e edits are undone (restore()) */
  restored: {
    page: '64fbe46df9a5cb22a03f3dc2998f5624339a521d67baea58e0d80220206e19a0',
    view: '6002d474918955b5f90d5cd008f9e6b3e76b241402bb9997c2047d805ae99401',
  },
  /** styles.css before the 86e section, trailing whitespace trimmed */
  stylesBefore86e:
    'c6f5a69202912dd19b11b418e1f557f6b252d9789bd2bd4d2ae0c8981f9b1274',
} as const;

/** admin-restyle.test.ts */
export const adminRestyle = {
  /** canonical JSON of adminCopy without eyebrow (AC24) */
  adminCopyWithoutEyebrow:
    '4ad25ceaaf03525aeede71c6b9ca6ca04f930699b72d118dfbc37ee9bc0b0ea7',
  /** styles.css before the 86a section, trailing whitespace trimmed */
  stylesBefore86a:
    '3b8f9b0b43582eb96ecce2a5bac1128582c660d63a35c5cb799a088aebffe128',
} as const;

/** admin-reviews-restyle.test.ts */
export const adminReviewsRestyle = {
  /** sha of each between() slice, after its normal(), in table order */
  pieces: [
    // queue page: metadata, the one Promise.all, the reviewer check
    // re-taken for #117 117b: the placement practicals read
    '8e24f8847bcd3a56b26a9a82bed8b43e5a05ffd813b122ce6d9a575091812bf6',
    // queue page: sub-nav, refusal mapping and next, the view and its props
    // re-taken for #117 117b: the placement practicals list
    '00ae9d8285f99643147d91e01dd1488cc14226f8cc605fdbf86288b07654f198',
    // review page: reviewPath, metadata, params, the one Promise.all, the reviewer check
    '8abf25613ac23565712bad22f8ed8e0f3f694b31db290f608820cd7c86d1b809',
    // review page: sub-nav, refusal mapping and next, the view and its props
    '05c98517c273a940212f95ba9d0e42c04ac658db42e7ecf56669fb7ba53543b7',
    // queue view: exported action types
    '11bf367d2183083b1476e9d32674b2f35ef1f3c267041e656a60d82f0a20be4e',
    // queue view: AssignmentName, ShortId and Time
    '9f4d342cab07513ad66afcdb755d3ad50302fae67aa793c1b2234502b462bb4e',
    // queue view: props, state, refs, focus effect, failed-queue alert and run()
    'e4cf1414fc12baf3cce12104c0606349895e36f824d8533253185d465c1e4a2d',
    // queue view: the claim branches and the check row (variant aside)
    '4be8676dde7c7ef8df411a6c58b140a48cc4ca8f9f31b2d9170ce860613c693c',
    // queue view: the result line
    'fc7ab665c9153eca5cd5f75ec7c9b2e34cd9b4902ea18f24feef5d3c1366e29d',
    // queue view: the reviews table, empty text and "first 100" note
    '48cd96ad919b7396865bb92d0d5f0937d36561e02768a745fa37356c359350bc',
    // queue view: the checks table, empty text and "first 100" note
    'e1e704e42bc1e12795ec6bc4d3a4fe04a2c98971034281c597275bce7524dc39',
    // review view: action types, helpers and CriterionName
    '5d126c163222df081eeea549dbafc6c9e3c581c79287e9e538521678cf0463b1',
    // review view: props, state, refs and effects
    '175c759f4937ced37bd1aad55bdf6d5fa062b809716244b272869e565f7281e4',
    // review view: the time element
    'c95195897db577370586fb6f03f896b0f21aa180f7b0ff5b1e7b240e9651ff9b',
    // review view: computed values and every handler
    '2a5068124c8b3add072ab9ec97c1181306a0ac2bbe104936f9ea745ec1779fe1',
    // re-taken for #41 41b (check and review results), then for 0044
    // (code submissions)
    // review view: the facts, GitHub link, appeal and check notes
    '190a33a42a885e4e3dddb8770528101e4f3429779ba40815a3c1cdeae34567db',
    // review view: the status line and the error alert
    '65f6bd05472c84f6582e1af762d6fc04707a6154fedfebc4a48cb4504e9ab815',
    // review view: the finalized table and facts
    '2e55a94f99933f4e19cfd730fe9ae95968040ad525d69ebf9237694ccb901b3d',
    // review view: the field ids
    'f9688a4825decb8198115ce631046d0b40e472728537483128a001415f777773',
    // review view: the score form
    'de3303f3dca364128a63267afbd05a40e587cc188979fcb0ebddcfc45fa6a57e',
    // review view: the ModalDialog subtree
    '5f8ad26a8261d6769dc32451bcd40b9b16bf23c5d88fa0766d8462a134562351',
  ],
  /** styles.css before the 86b section, trailing whitespace trimmed */
  stylesBefore86b:
    'e238ff1607634725af5283b00a1ad094cd6b3a8e4964ef4358acd73e958cb85c',
} as const;

/** admin-rewards-restyle.test.ts */
export const adminRewardsRestyle = {
  /** each page and view once the allowed 86d edits are undone (restore()) */
  restored: {
    certificatesPage:
      '3e0acf390a21ccdebf3d7bc3d361612a6cb9bfd7522562fa9df301cdcbe5c62a',
    certificatesView:
      '1557b48fb43173a9da501ff0ec66c72cdb35e6706fcf3b20162545d0202b5234',
    rewardsPage:
      'bc748bc294df76634a1bf2f2f3e1808d68f912a0735a94d3c4a779269749791f',
    rewardsView:
      '4ebb0e3d98a5404524696f116b098423f70912f00c84b236b8fed68020d39b5e',
    rubricsPage:
      'd7e4c1cbcc2fa7fa3904e7e11b4dbec6ea9bbb91b376d135a67feabacf3ce9a7',
    rubricsView:
      '8fa96b4c709426fcac3afc3688b95399ad125112e641e60e3eecec99b8225263',
  },
  /** styles.css before the 86d section, trailing whitespace trimmed */
  stylesBefore86d:
    'e6e04454631d8920272cdbd905b5666a91b76d9f17f9b62c6c20f43dd39801a6',
} as const;

/** admin-roles-restyle.test.ts */
export const adminRolesRestyle = {
  /** sha of each between() slice, after its normal(), in table order */
  pieces: [
    // roles page: metadata, the one Promise.all, the admin check and holders
    'c8656b04d8bd82fb9a89e78fcbe281e5a4fb3f3086b6aabb579d5130ba1f9b68',
    // roles page: sub-nav, refusal mapping and next, the view and its props
    'dcf3a817ab4448cae3eabc39011873232f0b8722a7868875c3ed7e39be9c40cb',
    // audit page: metadata, searchParams, cursor, the one Promise.all, admin, feed and expired
    '69ae7983b05abe0d4b0ae26f97def6e7d057d1fb52e55a1a90e2c20f15e0ef4c',
    // audit page: sub-nav, refusal mapping and next, the view and its props
    '8d977e945c9fdced9702abfd65b4668cbd65e6872e48e9dfef1b42f0798eb4fb',
    // audit page: the page-level newest link (className aside) and the end
    '803cebcbf8589a4b9e0ace25b6cc15bacf8a3776064a4f3c80d12b0ddced0332',
    // roles view: types, helpers, ReasonCounter, Unavailable, props, state, refs and effects
    'dc73dca87afca2332a7bec641084affeb37894e6ff7dd476f0ff989b0546fb0d',
    // roles view: the granted date formatter (long date aside)
    'b1b4b35c575e5f5519e32685f343d3b74b62c4d9b8c707557696e9890f720545',
    // roles view: the unavailable branch, review, revokeFromRow, confirm, ids and closeDialog
    '4e5e0e793a892db9fdec3e96272e601c56bf735ef10ce1851dd3937a68a49eb1',
    // roles view: the holders table and empty text
    'eb4f96a5b37a1e465007bec32ee254a3dcd1841069b93503ad920cbdbe9d0434',
    // roles view: the change form
    '7827fdaa6d9c4dcc9f0ac5c8454643120527a249b1de75bc1d12b73668fe6d72',
    // roles view: the result line
    'dc53948c28485da8a346fd194feb15e66c5f0341f3a600074f7200ecdca056a9',
    // roles view: the ModalDialog subtree and the end
    '54042a67aad1583ec64d0fd0f35da0137576e5cce54e402898b459bdd91c084d',
    // audit view: props, the failed and expired alert
    '931e74a7695c51a392fd5960318ede619963b658510a03c9a576e5b62e884c5f',
    // audit view: the time formatter (long date aside)
    '0f881e348e0bb30ac9a6aa18c6ec2a8d312822b917108d7f8f691192286ca73f',
    // audit view: none, id, by, numbers, signed, short, details and review
    'ced89707dbf68e0323b141976bb70856aa43e693772c1c66b5def56c8311c096',
    // audit view: the empty text and the table
    'cafef2aef573c30d370f04db7b52e3532025cef8fbf4a80959087149a54ac121',
    // audit view: the pager
    '6efd202ad708e6c01aff9c6976a6e0c19fa57d4dfc83b6b52886b1c8c48ea678',
  ],
  /** styles.css before the 86c section, trailing whitespace trimmed */
  stylesBefore86c:
    'a58b45027283703d8a4ee5b43ff73eaafb0c901b334cef287a8485ec3807db6b',
} as const;

/** admin-unpublish.test.ts */
export const adminUnpublish = {
  /** canonical JSON of adminCopy without eyebrow and the unpublish keys */
  adminCopyWithoutEyebrow:
    '4ad25ceaaf03525aeede71c6b9ca6ca04f930699b72d118dfbc37ee9bc0b0ea7',
  /** canonical JSON of adminRolesCopy without the unpublish keys */
  adminRolesCopy:
    'c77da9e11abb179603cc7f9232ef2324996a90c8e0f9f88b34a96576f115393e',
} as const;

/** certificate-print.test.ts: the :root and dark token lines, joined by \n */
export const certificatePrint = {
  darkTheme: '8a09d518a8e0a33b9c8a0cc0933dceccf47309aef2ee9edf64d67d97a35037bd',
  lightTheme:
    'f9f243acde5533735dad5a497a01f09f65ddb1ad8cfc931fb5489aa314de3dea',
} as const;

/** certificate-share.test.ts: JSON of the existing certificate copy pairs (AC28) */
export const certificateShare = {
  existingCopy: {
    ar: 'b9dc7acb560b63bea78272fdff687c63de8dad404c4acd44c85cab123ed631ce',
    en: '352353e0ce2c17e0fc51d2f418510b4e6f6d6707eb37fbcc0247b40d3f1baf99',
  },
} as const;

/** community-restyle.test.ts */
export const communityRestyle = {
  /** canonical JSON of communityText without the added keys */
  communityText:
    '317c95ea87211abbfd0b7b24285130c6171f0f02903e8a3c69404938be5048c8',
  /** styles.css up to the 85c region */
  stylesPrefix:
    '77833e32b484a82c526c52fa49bdf5bb6784eb09f4ee82af16a221fbebb8bb3f',
  /** styles.css from the region's end (trimmed) */
  stylesSuffix:
    'f2dfaa3d36759d420a41aabb4aa3060874179ac83ec8b2afc9106cd870f8aa19',
} as const;

/** dashboard-wake.test.ts */
export const dashboardWake = {
  /** JSON of every other api-client.ts declaration */
  // re-taken for 183d: AdminResult takes the read error, contentAdminRequest
  // gains its overloads
  apiClientDeclarations:
    '620736226d23e0e82b419d02302d106a81e87599643fd5a6d90b83081b4e0566',
  /** JSON of the api-client.ts import names */
  apiClientImports:
    '9b91737936f23d187f4a3bac453d487500dfabb26e5319bb9003f2cb704d23a5',
  /** JSON of the en and ar dashboard entries without the added keys */
  dashboardText:
    'd01098232d684f68acb1365a955639fffb8ddff4425653e73de15eb828b7baf7',
  /** styles.css before the appended section, trailing whitespace trimmed */
  // re-taken for 183c
  stylesBeforeAppend:
    '384880c7cdff67e18c4e5de9a2851b7df185f77ba105ad04b288243b9dba3c8e',
} as const;

/** pages-wake.test.ts */
export const pagesWake = {
  /** JSON of the en and ar achievements entries without the added keys */
  achievementsText:
    '0d4d1ff44f4221c1626ac8b7c68ba0370c86a739797bf891d3cc4d4ad8066b74',
  /** styles.css before the 183c section, trailing whitespace trimmed (taken on c25bf99) */
  // re-taken for #117 117b after merging #204: the 117b section sits above it
  // re-taken for #41 41b (check and review results)
  // re-taken for #41: the placement choices, link and unlock
  // re-taken for #41: the pictures of the placement questions
  stylesBefore183c:
    '2ccc876eb39420c419f1d02a36ce10f9cd7e86ac617a14dc90eabb1e738951a2',
  /** gateShape(): the page source before and after its waking gate */
  gate: {
    achievements: {
      head: '489cae0991e0362fe0400ec81452e02817fe156ecd232074f5fcfbb528c9a103',
      // re-taken for 183c
      tail: 'fdabcafdb07542ad27d9f169988bb0427bc9ea101f82959a8cd7f9f658c35d10',
    },
    lesson: {
      head: '504ff3c5bb3375ec0a39a7caff1efe58e6b1e0bacae2c9cbf05941a287e2864c',
      tail: '4bf7cf4f2a16cf2e498fb74f745263089ef0ea190be9d6c696bd35ba9938a3e0',
    },
    progress: {
      head: 'd4554c309ac9d1e935c9c4957972f09c55c66b9406cec7ceae09c62722b4d907',
      // re-taken for 183c
      tail: '42f09a7d9a6234d80c2fc88552295f9a63d55fa0fcb972134e4d34ee30aa353a',
    },
  },
  /** LessonView rendered with the lesson-view.test.ts fixtures, ids normalised */
  lessonView: {
    ar: {
      failed:
        'e8dae5f485fd585c0afa9c8dd2081df92ba247eb1f013c89f52f7a5fe25745db',
      locked:
        'e3ece26762daa9a26134d34f4eb0173b26dc3730369a8303104e80040f7c3e15',
      notFound:
        '2e1f344310126182116fba231a67a7a24fa82960e648d41eaa8290d0e019c798',
      ok: '5c1d5ce5a7eb53a9b76c8624aff63a1da41b17ac0ed7eda43e443d1b360c2ecd',
      unauthenticated:
        '8b84982e4c8c3e42f056c22fd292463621ffb6e57788a752be179d58ee67ec6d',
      unavailable:
        '83c7902ad79b59df0cceeccc12aa2b0e6b7a7a04efbe2821cf8949cb49974bd2',
    },
    en: {
      failed:
        'b532bc429a7ac4aef13b1aab8183d159492d091850c16f0bba6bbf388aee5c2e',
      locked:
        'a5a4e3cbab05a5b53fe3650b79339671f15c636d5ffbcaad5f39c77e9be8d536',
      notFound:
        'a034cc828029934d34dfaa97c22b1ddffde1c24480a14dbbc386fcab4e479d8f',
      ok: '7b18ee826bfdfbcee8bcc97c4abccf7b797f743147a73e3980dbf789345e26e9',
      unauthenticated:
        '3c64a567760444d737875bd511d027d73b34d49269cf0ebcf0b04f1980e8992d',
      unavailable:
        '3727608c85d43fa073d78dd5af2cdeccff3dac0a9cfbb33e0e96b1f57d346c9e',
    },
  },
  /** lesson-view.tsx's text block without loadFailed* and onElzero */
  lessonViewText:
    '8cc484a6acf5effee11b63ffc361072d92d27529363a9f0d9466d410685aff1f',
  /** JSON of the en and ar progress entries without loadFailed* */
  // re-taken for 0044 (submission count labels)
  progressText:
    '148fb5143b4e177a2e9b51780dae6936e9da24430e8b82222736051609542400',
  /**
   * treeDigest(path): every git-tracked file under the folder (build output
   * aside), by relative path and bytes
   */
  trees: {
    // re-taken for #40 40b/40c (the new e2e workflow), again for its round-2
    // step that prints the failed tests' page snapshots, and again for its
    // actions pinned to commit SHAs; re-taken for #42 42c + 42e (uptime.yml,
    // beta-report.md issue template), again for the #42 round-2 fix
    // (uptime.yml actions pinned to commit SHAs); again for #40 round 3
    // (both merged, and the checks workflow's pnpm audit step); again for
    // #112 112e (history-scan.yml, the manual full-history secret scan)
    // re-taken for #41 (the CSS on-platform exercises)
    // re-taken for #41: the React exercises
    // re-taken for #41: the placement projects
    '../../../.github/':
      'cf72b1de738e67873a8ddafdd84394fe5c60ad5a13699db99206150a2b59ddba',
    // packages/ and apps/api/ re-taken for #187 187c (lesson instance);
    // packages/ again for the 187c review fix (stage check first); both
    // again for #125 125a (JavaScript exercises, 0041) after merging #206.
    // re-taken for #41 41b (check and review results), again for its
    // round-2 fix (check jobs answer 503 before 0042); both again for #125
    // 125b (react-render kind and React sample definitions in
    // packages/shared, React criterion test in apps/api) after merging #209;
    // again for #40 40f + #112 112c (data-export store, rls-catalog test,
    // migration 0043_public_sequence_grants and the journal follower lists);
    // again for its round-2 fix (export values as stored, practical
    // feedback, two-learner seed, a note on the catalog query's case);
    // again for #42 42a + 42c (official-claim check in the content inventory,
    // the health store and the /health/db response schema); again for the
    // #40 round-3 fix (export membership left to each community read) after
    // merging #212; again for #112 112d (drizzle-orm ^0.45.2 in
    // packages/database) after merging #213; again for #41 (the Reactjs
    // playlist tests in content-inventory.test.ts)
    // re-taken for #41 (the AC-09 test in placement-practical.test.ts)
    // re-taken for 0044 (code submissions)
    // re-taken for #41 (the CSS on-platform exercises)
    // re-taken for #41: the JavaScript exercises
    // re-taken for #41: the React exercises
    // re-taken for #41: the placement choices, link and unlock
    // re-taken for #41: the placement draw
    // re-taken for #41: the placement test in English
    // re-taken for the exercise wording review
    // re-taken for #41: the placement projects
    '../../../packages/':
      'b45d629c3ecdc5cdc54d2ed68d75a13c904105da7a229890e5b828430cb1560e',
    '../../../supabase/':
      '4bcc8e6cb20c752fa28e514617aac75b35f1084f64650eeb07d6c9c6b3c155c2',
    // apps/api/ re-taken for #112 112a + 112b (security hooks, log safety,
    // production env check), then for the 112ab review fix (safe failure
    // logs, B8); re-taken for #41 41b (check and review results), again for
    // its round-2 fix (check jobs answer 503 before 0042), and again after
    // merging #208 (41b round 3); again for #125 125b (React criterion
    // test) after merging #209; again for #40 + #112 (40a/40e/40f/112c:
    // GET /v1/me/export, route authz, log redaction, static guards); again
    // for #42 42b + 42c (GET /health/db and the ops script and docs tests);
    // again for the #42 round-2 fix (child environment, cleanup and SHA-pin
    // tests); again after merging #212 into #40 (both app.ts options,
    // GET /health/db in the route authz matrix); again for #40 round 3
    // (acceptance-map test: E2E spec evidence); again for #112 112e + #42
    // 42f (security-report-docs.test.ts: the report and release gate test);
    // again for its review round 1 (docs test link pattern and reviewed-list
    // check, planner.test.ts log check on learner fields only); again for
    // #41 (the Reactjs playlist in lesson-videos.ts and its lesson test)
    // re-taken for 0044 (code submissions)
    // re-taken for #41 (the CSS on-platform exercises)
    // re-taken for #41: the JavaScript exercises
    // re-taken for #41: the placement test in English
    // re-taken for #41 (the release gate test: migration 0046 is applied)
    // re-taken for #41: the placement projects
    '../../api/':
      '4e6068fbd88b4136b367d825cecab69d04a438412f274e62440a85380c1fbc72',
    './dashboard/':
      '9a27a2ae201c54854e3af981780b245bd3fbc9d536e726c57dccbc8b3bfa4c87',
    // re-taken for 0044 (submission count labels)
    './profile/':
      'c6ae61a7e8ff05e3b6c251b02d2168e927f1a84f29d20600df0e4d93141e9d4c',
  },
  /**
   * treeDigest('./', keep): apps/web/app/ minus *.test.ts(x), the six
   * changedFiles and this file (test-pins.ts is test data, kept out like the
   * tests, so a pin change never re-takes this digest). Re-taken for #125
   * 125a (js-check.ts and the check runner's JavaScript field).
   */
  // re-taken for 183c, then for 187c after merging #204, then for #117 117b
  // after merging #204 and #206 (the placement practical web files), then for
  // #125 125a after merging #203 (js-case-reason.tsx added), then for 183d
  // (the community and admin waking files, the nits)
  // re-taken for #41 41b (check and review results) after merging #207,
  // then for #125 125b after merging #209 (react-check.ts,
  // sandbox/react-runtime.generated.ts, js-check.ts and the check runner's
  // React path), then for #40 40f (data-export.ts, data-export-button.tsx,
  // data-export/route.ts and the settings export row), then for its round-2
  // fix (the export button keeps focus and shows failures as alerts)
  // re-taken for #40 40c (shell.tsx, styles.css, and the lesson and
  // assignment segment layouts that give those pages a title), again for
  // the 40c phone scroll padding in styles.css, again after merging #213;
  // again for #41 (page.tsx reads the lesson total from the inventory);
  // again for #125 (check-runner.tsx and code-draft-sync.ts: typed edits
  // reach the draft sync, and "Saved" needs the confirmed content); again
  // for #125 round 2 (check-runner.tsx, code-draft-sync.ts, code-editor.ts:
  // typed fields start on version 0, 'clear' drops the replaced copy)
  // re-taken for 0044 (code submissions), then for the editor workbench
  // (code-highlight.ts, check-runner.tsx, code-editor.tsx, its styles)
  // re-taken for #41 (the CSS on-platform exercises)
  // re-taken for #41: the JavaScript exercises
  // re-taken for #41: the React exercises
  // re-taken for #41: the placement choices, link and unlock
  // re-taken for #41: the placement draw
  // re-taken for #41: the placement test in English
  // re-taken for the exercise wording review
  // re-taken for #41: the CSS placement test and its pictures
  // re-taken for #41: the placement projects
  // re-taken for #41: the React placement projects
  // re-taken for #41: the JavaScript placement test (stage-catalog.ts)
  webTree: '372c7789aad69bb09a81bbe466d5282d1a329960c0b29d7839d4b903920e9107',
} as const;

/** planner-view.test.ts */
export const plannerView = {
  /** the timer block of planner/actions.ts (timerActions()) */
  timerActionsBlock:
    'd0160827c3234ffd9f10e1a244ae9d554d994cfd8d6e5ebd916b384a0d4a8568',
} as const;

/** profile-view.test.ts */
export const profileView = {
  /** dirDigest(path): the tracked files directly in the folder, by name and bytes */
  dirs: {
    // re-taken for 183c
    './achievements/':
      'e84e2c64c7aad1cb72b33f743278aeea3c39b8a44e547893f392e139423ff60b',
    // re-taken for 183c
    './certificate/':
      '7477dcd02506bca4bbe97ea66c641018d83cb4315780cbf610eb977dc5e0cb2d',
    // re-taken for 183d (the waking gate and community/waking-copy.ts)
    './community/':
      '302bc2917b307d506fdf426ecd28f3d0cfaafc30890417f210fb619ac190f107',
    // re-taken for 183c
    // re-taken for 0044 (submission count labels)
    './progress/':
      '4f921bb26b027fb590f6b34737bc926f00fa990df053026c34d31697add9e7f0',
    // re-taken for 183c, then for #40 40f (the export button and the
    // export and deletion copy)
    './settings/':
      '623ba2b1f16819e63215ef63ef6e193c7c73d93bb8818dea685bf0ddc2bc3e42',
  },
  /** styles.css up to '\nbody {' (:root and the dark tokens) */
  stylesTokens:
    '4761c4954ef3ff76238a2da581ee930dad4aa6080dce7b5502129d123f835cb5',
} as const;

/** profile-wake.test.ts */
export const profileWake = {
  /** DashboardWaking rendered in each language, ids normalised */
  dashboardWaking: {
    ar: '303c5cf3b440a719a46e5acf8843de8fddbfe3c6bdae2e9f5d60356d28cf0c6a',
    en: 'b7ece81b16fba3a1e54324afcd8481f1f31daa68d92da0a9b7530ae8dd1ca744',
  },
  /** JSON of the en and ar profile entries without the added keys */
  // re-taken for 0044 (submission count labels)
  profileText:
    '621b2d30352550fd59572450a83d94a0e3626e4059fb078053ccfe7d306ec009',
  /** treeDigest(path): every git-tracked file under the folder, by relative path and bytes */
  trees: {
    // re-taken for #117 117b: the placement practicals list and review page,
    // then for 183d (admin-waking.tsx, waking-copy.ts and the page gates)
    // re-taken for #41 41b (check and review results) after merging #207
    // re-taken for 0044 (code submissions)
    // re-taken for #41: the placement test in English
    // re-taken for #41: the placement projects
    './admin/':
      'b843023259700cfaabb503959b8e8b80d2befe06ca4b05b4dffa57583d2327c3',
    // re-taken for #40 40c (learn/[lesson]/layout.tsx, the page title)
    './learn/':
      '757477080fb3b36d655c476240faf029bb6b1b8d86da869a4d42d612e03b5c17',
    // re-taken for #41: the placement choices, link and unlock
    './onboarding/':
      '35c28c47f62a552bbdb3bf4f5c5a613611040b71e1b47e7edffe75876b4a1246',
    // re-taken for 183c
    './planner/':
      'a43130d2c40c7e3644e610c43492c6b450af88bb4446094d91f644470fb5a8f8',
  },
  /** logic() of server-waking.tsx (code lines of the #179 waking logic) */
  wakingLogic:
    'fb41e94c598d0ffe72893357a4fb1e0db1335497ddb5f609ee8d69e9d3f5a37a',
} as const;
