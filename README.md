# Training-app — COMPanion 🏋️

A fast, no-nonsense workout logger focused on what matters at the gym: **exercises, sets, reps and weight** — and seeing exactly what you lifted last time.

Runs as an installable web app (PWA) on your phone. Works offline. All data stays on your device.

## Features

- **Workout sessions with optional timing** – enable or disable the timer during a workout. When timing is enabled, finishing all sets for an exercise starts a skippable 5-minute transition timer; completed exercises collapse automatically. Replace a planned exercise with another exercise for the same muscle group when equipment is unavailable; the logged sets move to the replacement for this session only. If no weight or rep changes are made, choose whether to reuse the previous values or finish without logging sets. Add an optional workout note at finish.
- **Daily checklist** – Today opens a Monday–Sunday overview; browse weeks and select a day to view or update its tasks. A workout can be started from today's checklist, and an active workout stays accessible from the overview. Track morning weight, five meals, scheduled gym and cardio, steps and a personal task. Meal selections and completion are saved by date; displayed tasks and schedules use the current checklist and plan, including for past dates. Completed tasks move into a dropdown under the progress counter. Drag to reorder, rename, hide or remove tasks and add your own; edits auto-save and carry over to future days.
- **"What did I lift last time?"** – every exercise shows your last session (`Last 3 days ago: 80×8, 80×8, 80×6`), and each set row has a *Previous* column for reference.
- **Manual workout planning** – set a target rep range for each set and drop stage in a workout or plan; unset targets use the exercise default (normally 8–12). Log actual reps separately. New exercise sets start blank; previous session results stay visible for reference.
- **Custom exercises** – create exercises with a muscle group and optionally choose a specific targeted muscle or body part; the selected area appears on the exercise and is included in muscle reports.
- **Workout plans** – create workouts in **My Plans → My Workouts** from scratch or start with an editable upper-body, lower-body, or full-body suggestion. Add and order exercises, choose variations, link neighboring exercises as supersets, and plan working, warm-up, and drop stages. Missing exercises from a suggestion are added to your exercise list only when you save it. These can also be edited in an active workout: tap a set number to remove it or add drop stages. Superset groups stay together when reordered. Each drop stage is logged and counted as its own set. Save an active workout to My Workouts, including its set targets; logged weights and reps are not copied.
- **My Plans** – manage saved workouts independently in **My Workouts**, and set up training and nutrition separately in their own sections, or enter a plan provided by a coach. Schedule saved gym workouts and cardio by weekday in **Training plan**. Deleting a workout removes it from scheduled days. In **Nutrition plan**, set meals per day and add reusable options with ingredients, quantities, units, and preparation instructions. Choose that day's meals on Today. Replaced plans are available in a history dropdown; daily completion resets without changing the schedule.
- **Nutrition planning** – optionally set daily calorie, protein, carbohydrate and fat goals; add editable meal suggestions or basic foods to meal options. Enter per-100 g values for your own products, such as whey, and adjust quantities in grams. The plan estimate uses one selected option per meal, not the choices logged on Today; incomplete estimates exclude ingredients without all four values and a numeric gram amount. Basic food data is adapted from [Livsmedelsverket's food composition database](https://www.livsmedelsverket.se/om-oss/psidata/livsmedelsdatabasen), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (accessed 26 December 2026). Values are stored locally and are estimates; preparation and brands may differ.
- **Personal records** – 🏆 on any set that beats your heaviest weight, best estimated 1RM, or most reps at that weight, with a pop-up when it happens.
- **Plate calculator** – barbell exercises show which plates to load per side (bar weight in Settings).
- **Notes & effort** – a note per exercise per workout (shown next time), plus an optional per-set note and RPE (tap the set number).
- **Rest timer** – starts automatically when you complete a set (configurable; beeps on iPhone, vibrates on Android).
- **Warm-up sets** – tap the set number to mark a set as warm-up (excluded from PRs and volume).
- **Exercise history & progress** – per-exercise history table, heaviest set, best estimated 1RM, and a progress chart (top weight / est. 1RM / volume).
- **Example videos** – attach YouTube Shorts or Instagram Reels to any exercise and watch them inline, right from the workout screen (▶ button).
  - Optional in-app **YouTube Shorts search** with a free YouTube Data API key (Settings).
  - Or tap *YouTube* / *Instagram* to search there, then paste the link back.
- **Discover** – search 130+ exercises (or anything you type), watch quick demo Shorts or longer *explained* tutorials, then add the exercise to your list or ★ favorites with one tap — the chosen video is saved with it.
- **Favorites** – starred exercises sit at the top of your list and the workout picker, with a ★ Favorites filter.
- **Stats** – exercise-filtered gym progression (estimated 1RM, top weight or volume), body-measurement progression filtered by body part, weekly average morning-weight progression, rolling 7-day average morning weight and steps, plus expandable strength estimated-maxes and recent-PR menus. Completing the steps task without entering a count uses that day's step goal for Stats.
- **Weekly report** – available throughout the current week so you can update your check-in as you go and share it with your coach whenever you choose. It includes notes from this week's finished workouts, splits time into gym training and completed scheduled cardio (hours and minutes), shows improvements (estimated 1RM gains and PRs), and lets you create or change the current coach form (arm, chest, waist, hips, thigh or glutes), including a question-only form and custom-named measurements. Add your coach's check-in questions; write free-text answers with a character count, save them per week, and share the check-in with your coach. Questions remain with the form from week to week until you edit it. Stats keeps one merged measurement entry per week. Changing the form replaces the previous version, which is not saved; recorded measurements and check-in answers remain with their weekly entries.
- **Coach notes** – voluntarily save your coach's feedback with a weekly report. Notes are saved by week and included in app backups; they do not update your plan, so apply any changes manually later.
- **Workout history** – individual workout logs remain stored for reports, stats, and previous-session references.
- **Season profiles** – save named On prep, Reverse and Off season setups from **Settings → Choose your season**. Each profile keeps its own Today checklist and weekly plan; edits made while it is active are saved to it. Deactivate a phase to return to independent manual settings. On prep asks for a competition date and shows a day/week countdown on Today and the weekly report; Reverse has a chosen duration that can be extended.
- **Appearance** – new installs use Light mode. Choose Light, Dark or Liquid Glass in Settings; your choice is remembered on this device.
- **Local storage & backups** – everything stays on the phone (no cloud). Automatic in-app snapshots (daily, after each workout, before deletes/restores) let you undo mistakes; a reminder nudges you to save `DsBodyFitSplit-backup.json` to Files, and a fresh install offers to restore it. Restoring from a file shows a preview and can **merge** (keeps what's on the phone; exercises are matched by name, so a new phone doesn't get duplicates) or **replace**. If Files is awkward, *Copy as text* / *Paste backup text* works through Notes.
- **Celebrations** – sets pop when ticked, PRs fire confetti, the rest timer counts down and shouts GO, finishing a workout shows a trophy screen, and completing the daily checklist triggers a celebration. Respects Reduce Motion.
- kg or lb.

## Coach plan files

In **My Plans**, use **Import from Coach** and select a version 1 `.coachplan` JSON file. Its top-level fields are `format: "training-app-coach-plan"`, `version: 1`, `section` (`"training"` or `"nutrition"`), `name`, and `data`. Training data contains `workouts` (with `id`, `name`, `exerciseIds`, and `setLayouts`), matching exercise details (`id`, `name`, `muscle`, and optional target reps), `gymDays`, and `cardioDays`; workout exercise IDs must match the exercise details, and scheduled workout IDs must match a workout. Nutrition data contains `mealSlots` with reusable options and complete ingredient amounts and units. Exercise IDs are matched using exercise name and muscle group; missing exercises are added to the local catalog. The app previews the import and replaces only the selected plan section.

For a nutrition import, review the automatic food matches and gram weights before importing. Search the local Swedish food database to match unknown ingredients, or enter all four nutrition values per 100 g manually from the product label. Units such as portions or millilitres require a weight in grams. Every option needs at least one ingredient, and every ingredient needs complete nutrition values and a gram weight. The preview can add whole-meal or ingredient alternatives with approximately similar kcal and macros; original coach options remain unchanged. Review their ingredients and allergens, since substitutions are not automatically checked for suitability. Calculations are estimates and use the exact raw/cooked food selected. The local food dataset contains values per 100 g from [Livsmedelsverket's Livsmedelsdatabas version 2026-07-01](https://www.livsmedelsverket.se/om-oss/psidata/livsmedelsdatabasen), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); coach data is not sent to the API.

## Install on iPhone

1. Open the app's hosted URL in **Safari** on your iPhone.
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Launch *COMPanion* from the home screen. It runs full-screen, works offline and keeps the screen awake during a workout.

> Always use it from the home-screen icon: Safari can clear data for websites you haven't opened in a while, but home-screen apps are exempt. Data is stored on the phone (IndexedDB). Removing the home-screen app deletes its data, including in-app snapshots, so keep a Files backup: **Settings → Backup & storage → Save backup → Save to Files**, choosing the same folder each time to replace the previous file. The app reminds you weekly (or after every workout, or never).

> **One-tap iCloud backups:** create a Shortcut named *Save D's BodyFit Split backup*. Turn on *Show in Share Sheet* with Files as the input. Add one *Save File* action with *Ask Where to Save* off, the folder set to `iCloud Drive/D's BodyFit Split`, and *Overwrite If File Exists* on. Then tap **Save backup** and pick that Shortcut. Step-by-step instructions are in **Settings → Backup & storage**.

Also works on Android (Chrome → ⋮ → Install app) and desktop browsers.

## Develop

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # logic tests (vitest + fake-indexeddb)
npm run build
```

Tech: React + TypeScript + Vite, Dexie (IndexedDB), vite-plugin-pwa. The included GitHub Actions workflow can deploy this copy to GitHub Pages.

## YouTube API key (optional)

With a key, opening an exercise that has no video automatically finds a YouTube Short and saves it (one search per exercise, then it's stored).

1. Go to <https://console.cloud.google.com/>, create a project, and enable **YouTube Data API v3**.
2. *APIs & Services → Credentials → Create credentials → API key*.
3. Restrict the key to your own hosted app domain under *Application restrictions → Websites*; *API restrictions → YouTube Data API v3*.
4. Paste it in the app under **Settings → YouTube search** and tap **Test key**. It's stored only on your device and never included in backups.

Free quota is 10,000 units/day; a search costs 100, so ~100 searches a day — far more than needed.
