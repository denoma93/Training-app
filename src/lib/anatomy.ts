/** Muscle "heads"/regions per muscle group, and which exercises emphasise them. */

export interface Head {
  key: string;
  muscle: string;
  label: string;
  /** Why/how to train it — shown with recommendations. */
  tip: string;
}

export const HEADS: Head[] = [
  { key: 'triceps.long', muscle: 'Triceps', label: 'Long head', tip: 'Trained best with the arm overhead (stretched): overhead extensions, skull crushers.' },
  { key: 'triceps.lateral', muscle: 'Triceps', label: 'Lateral head', tip: 'Hit hardest by pushdowns, dips and close-grip pressing.' },
  { key: 'triceps.medial', muscle: 'Triceps', label: 'Medial head', tip: 'Works in every extension; reverse-grip and rope pushdowns emphasise it.' },
  { key: 'biceps.long', muscle: 'Biceps', label: 'Long head (outer)', tip: 'Emphasised with the arm behind the body: incline and Bayesian curls.' },
  { key: 'biceps.short', muscle: 'Biceps', label: 'Short head (inner)', tip: 'Emphasised with the arm in front of the body: preacher, concentration, spider curls.' },
  { key: 'biceps.brachialis', muscle: 'Biceps', label: 'Brachialis', tip: 'Neutral or overhand grip: hammer and reverse curls. Adds arm thickness.' },
  { key: 'shoulders.front', muscle: 'Shoulders', label: 'Front delts', tip: 'Overhead pressing and front raises (also worked by bench press).' },
  { key: 'shoulders.side', muscle: 'Shoulders', label: 'Side delts', tip: 'Lateral raises: the key to wider-looking shoulders.' },
  { key: 'shoulders.rear', muscle: 'Shoulders', label: 'Rear delts', tip: 'Face pulls and reverse flyes; often undertrained, good for shoulder health.' },
  { key: 'chest.upper', muscle: 'Chest', label: 'Upper chest', tip: 'Incline pressing and low-to-high flyes.' },
  { key: 'chest.middle', muscle: 'Chest', label: 'Mid chest', tip: 'Flat pressing and flyes.' },
  { key: 'chest.lower', muscle: 'Chest', label: 'Lower chest', tip: 'Dips, decline pressing and high-to-low cable flyes.' },
  { key: 'back.lats', muscle: 'Back', label: 'Lats', tip: 'Vertical pulls: pull-ups and pulldowns (width).' },
  { key: 'back.upper', muscle: 'Back', label: 'Upper back', tip: 'Horizontal rows (thickness, posture).' },
  { key: 'back.lower', muscle: 'Back', label: 'Lower back', tip: 'Deadlifts, back extensions, good mornings.' },
  { key: 'back.traps', muscle: 'Back', label: 'Traps', tip: 'Shrugs and heavy carries.' },
  { key: 'legs.quads', muscle: 'Legs', label: 'Quads', tip: 'Squats, leg press, lunges, leg extensions.' },
  { key: 'legs.hamstrings', muscle: 'Legs', label: 'Hamstrings', tip: 'Hip hinges (RDLs) and leg curls; train both.' },
  { key: 'legs.calves', muscle: 'Legs', label: 'Calves', tip: 'Standing (gastrocnemius) and seated (soleus) calf raises.' },
  { key: 'legs.adductors', muscle: 'Legs', label: 'Adductors', tip: 'Adduction machine, wide-stance squats.' },
  { key: 'glutes.max', muscle: 'Glutes', label: 'Glute max', tip: 'Hip thrusts, bridges, deep squats and hinges.' },
  { key: 'glutes.med', muscle: 'Glutes', label: 'Glute med', tip: 'Hip abduction and single-leg work (hip stability).' },
  { key: 'core.abs', muscle: 'Core', label: 'Abs', tip: 'Crunches, leg raises, rollouts, planks.' },
  { key: 'core.obliques', muscle: 'Core', label: 'Obliques', tip: 'Anti-rotation and rotation: Pallof press, woodchoppers, side planks.' },
];

export const HEAD_BY_KEY = new Map(HEADS.map((h) => [h.key, h]));
export const headsOfMuscle = (muscle: string) => HEADS.filter((h) => h.muscle === muscle);

const MAP: Record<string, string[]> = {
  // Triceps
  'tricep pushdown': ['triceps.lateral', 'triceps.medial'],
  'rope pushdown': ['triceps.lateral', 'triceps.medial'],
  'overhead tricep extension': ['triceps.long'],
  'cable overhead tricep extension': ['triceps.long'],
  'skull crusher': ['triceps.long', 'triceps.lateral'],
  dips: ['triceps.lateral', 'triceps.medial', 'chest.lower'],
  'bench dips': ['triceps.lateral', 'triceps.medial'],
  'close-grip bench press': ['triceps.lateral', 'triceps.medial'],
  'tricep kickback': ['triceps.lateral', 'triceps.long'],
  'jm press': ['triceps.lateral', 'triceps.medial'],
  // Biceps
  'barbell curl': ['biceps.short', 'biceps.long'],
  'ez-bar curl': ['biceps.short', 'biceps.long'],
  'dumbbell curl': ['biceps.long', 'biceps.short'],
  'cable curl': ['biceps.long', 'biceps.short'],
  'hammer curl': ['biceps.brachialis'],
  'reverse curl': ['biceps.brachialis'],
  'incline dumbbell curl': ['biceps.long'],
  'bayesian curl': ['biceps.long'],
  'preacher curl': ['biceps.short'],
  'concentration curl': ['biceps.short'],
  'spider curl': ['biceps.short'],
  // Shoulders
  'overhead press': ['shoulders.front'],
  'dumbbell shoulder press': ['shoulders.front', 'shoulders.side'],
  'seated dumbbell press': ['shoulders.front', 'shoulders.side'],
  'arnold press': ['shoulders.front', 'shoulders.side'],
  'push press': ['shoulders.front'],
  'machine shoulder press': ['shoulders.front'],
  'landmine press': ['shoulders.front', 'chest.upper'],
  'front raise': ['shoulders.front'],
  'lateral raise': ['shoulders.side'],
  'cable lateral raise': ['shoulders.side'],
  'machine lateral raise': ['shoulders.side'],
  'upright row': ['shoulders.side', 'back.traps'],
  'y-raise': ['shoulders.side', 'shoulders.rear'],
  'face pull': ['shoulders.rear', 'back.upper'],
  'rear delt fly': ['shoulders.rear'],
  'reverse pec deck': ['shoulders.rear'],
  // Chest
  'bench press': ['chest.middle'],
  'dumbbell bench press': ['chest.middle'],
  'smith machine bench press': ['chest.middle'],
  'chest press machine': ['chest.middle'],
  'dumbbell fly': ['chest.middle'],
  'pec deck': ['chest.middle'],
  'push-up': ['chest.middle'],
  'svend press': ['chest.middle'],
  'incline bench press': ['chest.upper'],
  'incline dumbbell press': ['chest.upper'],
  'low-to-high cable fly': ['chest.upper'],
  'decline bench press': ['chest.lower'],
  'cable crossover': ['chest.lower', 'chest.middle'],
  'weighted dips': ['chest.lower', 'triceps.lateral'],
  // Back
  'pull-up': ['back.lats'],
  'chin-up': ['back.lats'],
  'weighted pull-up': ['back.lats'],
  'neutral-grip pull-up': ['back.lats'],
  'assisted pull-up': ['back.lats'],
  'lat pulldown': ['back.lats'],
  'close-grip lat pulldown': ['back.lats'],
  'straight-arm pulldown': ['back.lats'],
  'single-arm dumbbell row': ['back.lats', 'back.upper'],
  'barbell row': ['back.upper', 'back.lats'],
  'seated cable row': ['back.upper'],
  'chest-supported row': ['back.upper'],
  't-bar row': ['back.upper'],
  'pendlay row': ['back.upper'],
  'seal row': ['back.upper'],
  'machine row': ['back.upper'],
  'meadows row': ['back.upper', 'back.lats'],
  'inverted row': ['back.upper'],
  deadlift: ['back.lower', 'legs.hamstrings', 'glutes.max'],
  'rack pull': ['back.lower', 'back.traps'],
  'sumo deadlift': ['back.lower', 'glutes.max', 'legs.adductors'],
  'trap bar deadlift': ['back.lower', 'legs.quads', 'glutes.max'],
  'back extension': ['back.lower'],
  'good morning': ['back.lower', 'legs.hamstrings'],
  'barbell shrug': ['back.traps'],
  'dumbbell shrug': ['back.traps'],
  // Legs
  'back squat': ['legs.quads', 'glutes.max'],
  'front squat': ['legs.quads'],
  'goblet squat': ['legs.quads'],
  'hack squat': ['legs.quads'],
  'smith machine squat': ['legs.quads'],
  'pendulum squat': ['legs.quads'],
  'belt squat': ['legs.quads'],
  'box squat': ['legs.quads', 'glutes.max'],
  'leg press': ['legs.quads'],
  'leg extension': ['legs.quads'],
  'walking lunge': ['legs.quads', 'glutes.max'],
  'reverse lunge': ['legs.quads', 'glutes.max'],
  'bulgarian split squat': ['legs.quads', 'glutes.max'],
  'step-up': ['legs.quads', 'glutes.max'],
  'sissy squat': ['legs.quads'],
  'romanian deadlift': ['legs.hamstrings', 'glutes.max'],
  'dumbbell romanian deadlift': ['legs.hamstrings', 'glutes.max'],
  'stiff-leg deadlift': ['legs.hamstrings'],
  'leg curl': ['legs.hamstrings'],
  'seated leg curl': ['legs.hamstrings'],
  'lying leg curl': ['legs.hamstrings'],
  'nordic curl': ['legs.hamstrings'],
  'calf raise': ['legs.calves'],
  'standing calf raise': ['legs.calves'],
  'seated calf raise': ['legs.calves'],
  'hip adduction': ['legs.adductors'],
  'tibialis raise': ['legs.calves'],
  // Glutes
  'hip thrust': ['glutes.max'],
  'glute bridge': ['glutes.max'],
  'cable kickback': ['glutes.max'],
  'cable pull-through': ['glutes.max'],
  'kettlebell swing': ['glutes.max', 'legs.hamstrings'],
  'single-leg rdl': ['glutes.max', 'glutes.med'],
  'hip abduction': ['glutes.med'],
  // Core
  plank: ['core.abs'],
  'hanging leg raise': ['core.abs'],
  'cable crunch': ['core.abs'],
  'ab wheel rollout': ['core.abs'],
  'dead bug': ['core.abs'],
  crunch: ['core.abs'],
  'decline sit-up': ['core.abs'],
  "captain's chair leg raise": ['core.abs'],
  'russian twist': ['core.obliques'],
  'side plank': ['core.obliques'],
  'pallof press': ['core.obliques'],
  woodchopper: ['core.obliques'],
};

/** Heads an exercise emphasises. A manually selected target overrides name-based guesses. */
export function headsForExercise(name: string, targetHead?: string): string[] {
  if (targetHead && HEAD_BY_KEY.has(targetHead)) return [targetHead];
  return MAP[name.trim().toLowerCase()] ?? [];
}

/** Catalog exercise names that emphasise a head (primary head first). */
export function exercisesForHead(headKey: string): string[] {
  const primary: string[] = [];
  const secondary: string[] = [];
  for (const [name, heads] of Object.entries(MAP)) {
    if (heads[0] === headKey) primary.push(name);
    else if (heads.includes(headKey)) secondary.push(name);
  }
  return [...primary, ...secondary];
}
