import { SEED_EXERCISES } from './seed';

export interface CatalogExercise {
  name: string;
  muscle: string;
  equipment?: string;
  aliases?: string[];
}

/** Searchable library of well-known exercises. The seed list is a subset that starts in "My exercises". */
const EXTRA: CatalogExercise[] = [
  // Chest
  { name: 'Incline Bench Press', muscle: 'Chest', equipment: 'Barbell' },
  { name: 'Decline Bench Press', muscle: 'Chest', equipment: 'Barbell' },
  { name: 'Dumbbell Bench Press', muscle: 'Chest', equipment: 'Dumbbell' },
  { name: 'Close-Grip Bench Press', muscle: 'Triceps', equipment: 'Barbell', aliases: ['cgbp'] },
  { name: 'Smith Machine Bench Press', muscle: 'Chest', equipment: 'Machine' },
  { name: 'Chest Press Machine', muscle: 'Chest', equipment: 'Machine' },
  { name: 'Pec Deck', muscle: 'Chest', equipment: 'Machine', aliases: ['machine fly', 'butterfly'] },
  { name: 'Low-to-High Cable Fly', muscle: 'Chest', equipment: 'Cable' },
  { name: 'Landmine Press', muscle: 'Shoulders', equipment: 'Barbell' },
  { name: 'Svend Press', muscle: 'Chest', equipment: 'Plate' },
  { name: 'Weighted Dips', muscle: 'Chest', equipment: 'Bodyweight' },
  // Back
  { name: 'Chin-up', muscle: 'Back', equipment: 'Bodyweight' },
  { name: 'Weighted Pull-up', muscle: 'Back', equipment: 'Bodyweight' },
  { name: 'Neutral-Grip Pull-up', muscle: 'Back', equipment: 'Bodyweight' },
  { name: 'Assisted Pull-up', muscle: 'Back', equipment: 'Machine' },
  { name: 'Close-Grip Lat Pulldown', muscle: 'Back', equipment: 'Cable' },
  { name: 'Straight-Arm Pulldown', muscle: 'Back', equipment: 'Cable', aliases: ['lat pullover'] },
  { name: 'Single-Arm Dumbbell Row', muscle: 'Back', equipment: 'Dumbbell', aliases: ['one arm row'] },
  { name: 'Chest-Supported Row', muscle: 'Back', equipment: 'Dumbbell', aliases: ['incline row'] },
  { name: 'T-Bar Row', muscle: 'Back', equipment: 'Barbell' },
  { name: 'Pendlay Row', muscle: 'Back', equipment: 'Barbell' },
  { name: 'Seal Row', muscle: 'Back', equipment: 'Barbell' },
  { name: 'Machine Row', muscle: 'Back', equipment: 'Machine' },
  { name: 'Meadows Row', muscle: 'Back', equipment: 'Barbell' },
  { name: 'Inverted Row', muscle: 'Back', equipment: 'Bodyweight' },
  { name: 'Rack Pull', muscle: 'Back', equipment: 'Barbell' },
  { name: 'Sumo Deadlift', muscle: 'Back', equipment: 'Barbell' },
  { name: 'Trap Bar Deadlift', muscle: 'Back', equipment: 'Barbell', aliases: ['hex bar'] },
  { name: 'Barbell Shrug', muscle: 'Back', equipment: 'Barbell', aliases: ['traps'] },
  { name: 'Dumbbell Shrug', muscle: 'Back', equipment: 'Dumbbell', aliases: ['traps'] },
  { name: 'Back Extension', muscle: 'Back', equipment: 'Bodyweight', aliases: ['hyperextension'] },
  { name: 'Good Morning', muscle: 'Back', equipment: 'Barbell' },
  // Shoulders
  { name: 'Seated Dumbbell Press', muscle: 'Shoulders', equipment: 'Dumbbell' },
  { name: 'Arnold Press', muscle: 'Shoulders', equipment: 'Dumbbell' },
  { name: 'Push Press', muscle: 'Shoulders', equipment: 'Barbell' },
  { name: 'Machine Shoulder Press', muscle: 'Shoulders', equipment: 'Machine' },
  { name: 'Cable Lateral Raise', muscle: 'Shoulders', equipment: 'Cable', aliases: ['side raise'] },
  { name: 'Machine Lateral Raise', muscle: 'Shoulders', equipment: 'Machine' },
  { name: 'Front Raise', muscle: 'Shoulders', equipment: 'Dumbbell' },
  { name: 'Rear Delt Fly', muscle: 'Shoulders', equipment: 'Dumbbell', aliases: ['reverse fly'] },
  { name: 'Reverse Pec Deck', muscle: 'Shoulders', equipment: 'Machine', aliases: ['rear delt machine'] },
  { name: 'Upright Row', muscle: 'Shoulders', equipment: 'Barbell' },
  { name: 'Y-Raise', muscle: 'Shoulders', equipment: 'Dumbbell' },
  // Arms
  { name: 'EZ-Bar Curl', muscle: 'Biceps', equipment: 'Barbell' },
  { name: 'Incline Dumbbell Curl', muscle: 'Biceps', equipment: 'Dumbbell' },
  { name: 'Preacher Curl', muscle: 'Biceps', equipment: 'Barbell' },
  { name: 'Concentration Curl', muscle: 'Biceps', equipment: 'Dumbbell' },
  { name: 'Cable Curl', muscle: 'Biceps', equipment: 'Cable' },
  { name: 'Bayesian Curl', muscle: 'Biceps', equipment: 'Cable' },
  { name: 'Spider Curl', muscle: 'Biceps', equipment: 'Dumbbell' },
  { name: 'Reverse Curl', muscle: 'Biceps', equipment: 'Barbell', aliases: ['forearm'] },
  { name: 'Wrist Curl', muscle: 'Other', equipment: 'Dumbbell', aliases: ['forearm'] },
  { name: 'Overhead Tricep Extension', muscle: 'Triceps', equipment: 'Dumbbell' },
  { name: 'Cable Overhead Tricep Extension', muscle: 'Triceps', equipment: 'Cable' },
  { name: 'Rope Pushdown', muscle: 'Triceps', equipment: 'Cable' },
  { name: 'Tricep Kickback', muscle: 'Triceps', equipment: 'Dumbbell' },
  { name: 'Bench Dips', muscle: 'Triceps', equipment: 'Bodyweight' },
  { name: 'JM Press', muscle: 'Triceps', equipment: 'Barbell' },
  // Legs
  { name: 'Front Squat', muscle: 'Legs', equipment: 'Barbell' },
  { name: 'Goblet Squat', muscle: 'Legs', equipment: 'Dumbbell' },
  { name: 'Hack Squat', muscle: 'Legs', equipment: 'Machine' },
  { name: 'Smith Machine Squat', muscle: 'Legs', equipment: 'Machine' },
  { name: 'Pendulum Squat', muscle: 'Legs', equipment: 'Machine' },
  { name: 'Belt Squat', muscle: 'Legs', equipment: 'Machine' },
  { name: 'Box Squat', muscle: 'Legs', equipment: 'Barbell' },
  { name: 'Walking Lunge', muscle: 'Legs', equipment: 'Dumbbell' },
  { name: 'Reverse Lunge', muscle: 'Legs', equipment: 'Dumbbell' },
  { name: 'Step-up', muscle: 'Legs', equipment: 'Dumbbell' },
  { name: 'Dumbbell Romanian Deadlift', muscle: 'Legs', equipment: 'Dumbbell', aliases: ['rdl'] },
  { name: 'Stiff-Leg Deadlift', muscle: 'Legs', equipment: 'Barbell' },
  { name: 'Seated Leg Curl', muscle: 'Legs', equipment: 'Machine', aliases: ['hamstring curl'] },
  { name: 'Lying Leg Curl', muscle: 'Legs', equipment: 'Machine', aliases: ['hamstring curl'] },
  { name: 'Nordic Curl', muscle: 'Legs', equipment: 'Bodyweight', aliases: ['hamstring'] },
  { name: 'Sissy Squat', muscle: 'Legs', equipment: 'Bodyweight' },
  { name: 'Seated Calf Raise', muscle: 'Legs', equipment: 'Machine' },
  { name: 'Standing Calf Raise', muscle: 'Legs', equipment: 'Machine' },
  { name: 'Hip Adduction', muscle: 'Legs', equipment: 'Machine', aliases: ['adductor'] },
  { name: 'Tibialis Raise', muscle: 'Legs', equipment: 'Bodyweight' },
  // Glutes
  { name: 'Glute Bridge', muscle: 'Glutes', equipment: 'Barbell' },
  { name: 'Hip Abduction', muscle: 'Glutes', equipment: 'Machine', aliases: ['abductor'] },
  { name: 'Cable Kickback', muscle: 'Glutes', equipment: 'Cable' },
  { name: 'Cable Pull-Through', muscle: 'Glutes', equipment: 'Cable' },
  { name: 'Kettlebell Swing', muscle: 'Glutes', equipment: 'Kettlebell' },
  { name: 'Single-Leg RDL', muscle: 'Glutes', equipment: 'Dumbbell' },
  // Core
  { name: 'Ab Wheel Rollout', muscle: 'Core', equipment: 'Other' },
  { name: 'Russian Twist', muscle: 'Core', equipment: 'Bodyweight' },
  { name: 'Pallof Press', muscle: 'Core', equipment: 'Cable' },
  { name: 'Side Plank', muscle: 'Core', equipment: 'Bodyweight' },
  { name: 'Dead Bug', muscle: 'Core', equipment: 'Bodyweight' },
  { name: 'Crunch', muscle: 'Core', equipment: 'Bodyweight', aliases: ['sit-up'] },
  { name: 'Decline Sit-up', muscle: 'Core', equipment: 'Bodyweight' },
  { name: 'Woodchopper', muscle: 'Core', equipment: 'Cable' },
  { name: "Captain's Chair Leg Raise", muscle: 'Core', equipment: 'Machine' },
  // Full body
  { name: 'Power Clean', muscle: 'Full body', equipment: 'Barbell' },
  { name: 'Clean and Jerk', muscle: 'Full body', equipment: 'Barbell' },
  { name: 'Snatch', muscle: 'Full body', equipment: 'Barbell' },
  { name: 'Thruster', muscle: 'Full body', equipment: 'Barbell' },
  { name: "Farmer's Walk", muscle: 'Full body', equipment: 'Dumbbell', aliases: ['carry'] },
  { name: 'Burpee', muscle: 'Full body', equipment: 'Bodyweight' },
  { name: 'Turkish Get-up', muscle: 'Full body', equipment: 'Kettlebell' },
  { name: 'Sled Push', muscle: 'Full body', equipment: 'Other' },
  { name: 'Battle Ropes', muscle: 'Full body', equipment: 'Other' },
];

export const CATALOG: CatalogExercise[] = [...SEED_EXERCISES, ...EXTRA];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Every word of the query must match the start of a word in the name, muscle, equipment or an alias. */
export function searchCatalog(query: string, muscle?: string | null): CatalogExercise[] {
  const words = norm(query).split(' ').filter(Boolean);
  return CATALOG.filter((e) => !muscle || e.muscle === muscle).filter((e) => {
    if (!words.length) return true;
    const hay = norm([e.name, e.muscle, e.equipment ?? '', ...(e.aliases ?? [])].join(' ')).split(' ');
    return words.every((w) => hay.some((h) => h.startsWith(w)));
  });
}
