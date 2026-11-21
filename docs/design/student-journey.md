# Elzero Learning Companion — End-to-End Student Journey

**Status:** Approved UX Flow Reference · **PRD Reference:** PRD v1.2 (§4, §5, §6, §7, §8, §22)  
**Companion Docs:** `docs/design/screens-spec.md` · `docs/design/design-system.md`

This document maps the complete student lifecycle from first visit to Full Track graduation, including alternate paths (Prior Experience via Placement, Returning After a Break, and Content Migration) for Codex and Claude Code implementation.

---

## 1. Macro Lifecycle Flow

```mermaid
flowchart LR
  A[1. Discover & Sign In<br/>/ & /login] --> B[2. Onboarding<br/>/onboarding]
  B -->|Beginner| C[3. Daily Loop<br/>Dashboard → Roadmap → Lesson]
  B -->|Prior Experience| P[Placement Exam<br/>/placement/stage]
  P -->|Pass: Total≥80 T≥60 P≥70| C
  P -->|Fail: 24h Cooldown + Hints| C
  C --> D[4. Practice & Verify<br/>Assignments / Rubric / Official or Alt]
  D --> E[5. Habits & Progress<br/>Timer • Streak 12h • Core/Full %]
  E -->|Full Track ≥ 50%| F[6. Optional Community<br/>Opt-in Pseudonym • Showcase]
  E -->|Full Track = 100%| G[7. Graduation<br/>1 Unofficial PDF Cert + Verifier]
```

---

## 2. Stage-by-Stage Student Journey Map

| Stage | Route(s) | Student Goal | Key Actions | System Behavior & Guardrails (PRD v1.2) |
| :--- | :--- | :--- | :--- | :--- |
| **1. Discovery & Auth** | `/`, `/login` | Understand value & start safely | Browse roadmap as guest or sign in via Google / GitHub OAuth | Explicit unofficial & free notice; OAuth identity never exposed publicly; guest has no cloud sync |
| **2. Onboarding** | `/onboarding` | Personalize pace & starting point | Set Language (AR/EN), Theme, Timezone, Dual Daily Goal (Active Mins + Tasks), and entry path | Skipping gives 0 progress; logging prior learning is strictly `self_reported` (no stage unlock, no XP) |
| **3. Orientation & Roadmap** | `/dashboard`, `/roadmap`, `/roadmap/[stage]` | Know exact next step & track structure | Click "Continue Learning", switch List ↔ Skill Tree (DAG), preview locked stages | Main skills unlock by real DAG prerequisites; Extra skills are flexible; locked preview is read-only (AC-02) |
| **4. Lesson Learning** | `/learn/[lesson]` | Watch, take private notes, mark done | Watch official YouTube embed (or fallback link), use Focus Mode, write notes, flag for review | **0 XP** for playback or self-reported completion (YouTube policy); notes auto-save + offline draft + 2-device conflict resolver (AC-03, AC-12) |
| **5. Practice & Assessment** | `/assignments/[id]`, `/assessments/[id]` | Apply skills & earn verified progress | Solve in sandboxed editor or submit GitHub repo; take official Elzero test or Alternative Policy | GitHub URL = `submitted` (not `passed`); grader outage ≠ fail; external scores = `self_reported`; verified pass awards atomic XP once (AC-04–AC-07, AC-10) |
| **6. Placement Bypass (Optional)** | `/placement/[stage]` | Skip already-known stage fairly | Complete Theory (≥60%) + Practical (≥70%) with Overall ≥80% | Atomic unlock + `platform_verified` + 30 XP (exam only, no XP for skipped lessons); fail triggers 24h server cooldown + review hints; manual review stays `pending_review` (AC-08, AC-09, AC-18–AC-20) |
| **7. Habits, Streak & Review** | `/planner`, `/progress`, `/achievements` | Stay consistent without burnout | Start explicit Focus Timer, clear Spaced Review Queue, track Core vs Full Track & XP Ledger | Time never counted passively; 12h Streak grace (single-day rule, no XP lost on break); Weekly Challenge XP only on verified pass (AC-13, AC-21) |
| **8. Opt-In Community** | `/community` | Connect & share projects safely | Unlocked invitation at **≥ 50% Full Track** → choose unique pseudonym → Leaderboard, Friends, Showcase | No invite before 50% Full Track (AC-22); instant withdrawal hides public presence while keeping private progress (AC-14, AC-25); no study groups or lesson comments (F35) |
| **9. Content Updates** | `/dashboard`, `/settings` | Stay current without losing work | Review v1.2 → v1.3 Diff modal and choose whether to migrate | Published versions are immutable; student progress never changes silently; migration is opt-in (AC-11, AC-26) |
| **10. Full Track Graduation** | `/certificate`, `/certificates/verify/[token]` | Download & optionally share proof | Complete 100% of **Full Track** (Main + Extra) → download single PDF + toggle public verify link | Core Track alone does NOT issue certificate (AC-23); single idempotent PDF with unofficial disclaimer; verifier hides email, XP & detailed grades (AC-24) |

---

## 3. Alternate Journeys & Edge Paths

1. **Experienced Learner Path:** `/` → `/onboarding` → chooses Placement → `/placement/html` & `/placement/css` → passes both → lands on `/roadmap/javascript` with `platform_verified` badges and 0 fake lesson completions.
2. **Returning Learner After Break (F28):** Opens `/dashboard` after inactivity → sees non-punitive Welcome Back banner (all historical XP & progress intact) → clicks light 15-min recovery session in `/planner`.
3. **Privacy / Account Exit Path (AC-16):** `/settings` → Export readable JSON → Request Account Deletion with explicit impact preview → removes profile, notes, and public community presence.
