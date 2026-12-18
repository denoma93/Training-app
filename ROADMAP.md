# D's BodyFit Split — Improvement plan

## Where the app is today

An offline-first logger (React + Dexie PWA) with progressive-overload suggestions, PRs, plate calculator, RPE,
a Stats tab and weekly report, Discover search, form videos, and backups (Files + automatic snapshots).

Main gap before this round: it felt functional but flat. Ticking a set or hitting a PR gave little feedback,
and finishing a workout just dropped you on the history page.

## Phase 1 — Fun animations ✅ (this change)

- **Ticking a set**: the check pops with a spring, a green wave sweeps the row, light haptic on Android.
- **PRs**: the existing PR detection now fires gold confetti from the check button, a bouncing gold toast and a glowing row.
- **Exercise complete**: the card pulses and gets a ✓ badge when every set is ticked.
- **Rest timer**: springs in, turns orange and ticks in the last 5 s, then bursts into "💪 GO!" and slides away.
- **Finish celebration**: full-screen trophy, confetti cannons, stats that count up (minutes, sets, volume), a list of the PRs from that workout, and how many workouts you did in the last 7 days.
- **Ambient motion**: page transitions, staggered card entrances, tab icons hop, the start button shimmers, the Finish button breathes once every set is done, header stats bump when they change, sheets slide out when closed.
- **Off switch**: Settings → *Fun animations*. The phone's *Reduce Motion* setting is also respected.

## Backup fixes ✅ (this change)

- iPhone: the share sheet now opens reliably (the file is prepared before the tap). A failed share no longer counts as "backed up".
- Restore works with files iOS used to grey out. Files are checked and repaired, and you get a preview first.
- **Merge** restore (keeps this phone's data and matches exercises by name, so a new phone doesn't get duplicates) or **Replace**. Both are snapshotted, so they can be undone.
- *Copy as text* / *Paste backup text* as a fallback when files are awkward.

## Exercise variations ✅ (this change)

- Each exercise card in a workout has variation chips: **Attachment** (straight bar, rope, V-handle, D-handle, lat bar, EZ bar, MAG grip, ankle strap), **Grip** (overhand, underhand, neutral, mixed, hook), **Width**, **Bench** angle, cable **Pulley** height, **Stance**, **Position** and **Sides** (single-arm/leg, alternating).
- Which chips show is guessed from the equipment and name (cables get attachment + grip, squats get stance…). Change it per exercise via ⋯ → *Variations* or the edit form. *Add your own…* in any picker saves a custom option.
- The variation is saved per session and carries over to next time. "Last time", the progression target and PRs compare against sessions done the same way; switching variation before ticking a set re-fills the weights from that variation's last session.
- The exercise page can filter its stats, chart and history by variation.

## Phase 2 — Automatic form videos (YouTube API key)

Already built: with a key set, opening an exercise's ▶ panel auto-finds a YouTube Short and saves it.
Setup steps are in the README (*YouTube API key*). Next steps once the key is in:

1. **Bulk prefetch**: a Settings button "Find videos for all exercises" that fills in every exercise without one. About 30 searches, roughly 3,000 of the 10,000 free daily units.
2. **Better queries**: try `"<exercise> how to proper form"` first, and fall back to the `#shorts` query.
3. **Thumbnails** on the exercise list and in the workout card, so you can see at a glance which exercises have a video.
4. **"Another one"** button that swaps to the next search result without spending another search (keep the result list cached on the exercise).

## Phase 3 — Motivation and training features

- Weekly goal ring (e.g. 3 workouts/week) with a streak counter on the start screen.
- PR timeline on the exercise page (badges for each record).
- Routines/templates (named workouts you can start from), and supersets.
- Exercise types: bodyweight (reps only), timed (planks), and cardio (distance/time).

## Phase 4 — Polish and safety

- Undo toast for deleting sets/exercises/workouts, instead of `confirm()` dialogs.
- Swipe-to-delete sets and drag to reorder exercises.
- Optional sound effects (set tick, PR fanfare), using the same audio unlock as the rest timer.
