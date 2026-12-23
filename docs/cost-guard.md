# Cost guard

Every service this project uses is on its **free tier**, and none of them can charge anything unless the owner adds a payment card or upgrades a plan (#42, part 42d). This page lists, per provider, where a charge could come from and the setting that caps it or alerts on it, so the owner can check it once and then after any plan change. Read from the providers' own pages on 2026-12-23; plan names and settings change, so check them again on the billing page itself.

## Per provider

| Provider                      | Plan used                | Can it charge?                                                                                                                                                        | The guard                                                                                                                                                                                                                                                   |
| ----------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel                        | Hobby (web app)          | No. Hobby is free; over a limit, the feature stops until 30 days pass. Only a Pro team (with a card) is billed.                                                       | Stay on Hobby; do not start a Pro trial on this project. On Pro, **Spend Management** (Settings → Billing) sets a monthly amount with alerts and can pause projects at it.                                                                                  |
| Render                        | Free web service (API)   | The free service's 750 hours are free; over them the service is suspended, not billed. With a card on file, extra outbound bandwidth and build minutes can be billed. | Keep **no payment method** on the Render workspace: then extra bandwidth suspends the free services and extra build minutes stop new builds, with no charge. With a card, set the build-minutes **spend limit** (Billing) and watch Monthly Included Usage. |
| Supabase                      | Free (database and Auth) | No: the free plan is never charged. A Pro organisation is billed for its plan, compute and anything over its quotas.                                                  | Stay on Free. On Pro, keep the **Spend Cap** on (Organization → Billing → Cost Control): usage over the quota is then restricted instead of billed. It does not cover compute or paid add-ons (backups, PITR).                                              |
| GitHub                        | Free, public repository  | No: Actions on standard runners and Issues are free for a public repository.                                                                                          | Keep the repository public while it uses Actions; with a card on file, keep the Actions **budget** at $0 with "stop usage" on (Settings → Billing and licensing → Budgets and alerts).                                                                      |
| Google Cloud (Google sign-in) | OAuth client only        | No: an OAuth client for sign-in is free and needs no billing account.                                                                                                 | Do not enable billing or paid APIs on that Google Cloud project.                                                                                                                                                                                            |

A card is never needed for this project. If a provider asks for one, stop and decide on purpose: that is the moment a charge becomes possible.

## Owner checklist

Check each row once, and again after any plan change.

- [ ] Vercel: the project's team is on **Hobby**; no Pro trial started.
- [ ] Render: the workspace has **no payment method**, or, if it has one, the build-minutes spend limit is set; the API is the **Free** instance type.
- [ ] Supabase: the organisation is on the **Free** plan, or, if upgraded, the **Spend Cap** is on; no paid add-ons.
- [ ] GitHub: no payment method, or an Actions budget of $0 with "stop usage" on.
- [ ] Google Cloud: billing is off on the OAuth client's project.
- [ ] The uptime schedule, if turned on, is infrequent enough for Render's 750 hours (see `docs/monitoring.md`).
