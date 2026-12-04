export const UNIVERSAL_SUBJECTS: readonly string[] = [
  'General',
  'Computer Science',
  'Programming (Python / Java / C++ / JS)',
  'Database Systems',
  'Algorithms',
  'Operating Systems',
  'Software Engineering',
  'English Grammar & Writing',
  'English Literature',
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'General Knowledge',
  'Pakistan Studies',
  'Islamic Studies',
  'History & Geography',
  'Economics & Business',
  'Social Sciences',
];

export const ASSISTANT_STARTERS: ReadonlyArray<{
  label: string;
  prompt: string;
  subject: string;
  mode:
    | 'standard'
    | 'simple'
    | 'beginner'
    | 'step_by_step'
    | 'examples'
    | 'detailed'
    | 'short'
    | 'summarize'
    | 'urdu'
    | 'english'
    | 'exam_prep';
}> = [
  {
    label: 'Biology (Simple)',
    subject: 'Biology',
    mode: 'simple',
    prompt: 'What is photosynthesis and why is chlorophyll essential? Explain in simple words.',
  },
  {
    label: 'English Grammar',
    subject: 'English Grammar & Writing',
    mode: 'examples',
    prompt: 'Explain the difference between a noun and a pronoun with clear example sentences.',
  },
  {
    label: 'Python Algorithm',
    subject: 'Programming (Python / Java / C++ / JS)',
    mode: 'step_by_step',
    prompt: 'Write binary search in Python and explain how each step works.',
  },
  {
    label: 'Urdu Explanation',
    subject: 'Physics',
    mode: 'urdu',
    prompt: "Explain Newton's three laws of motion in Urdu with everyday examples.",
  },
  {
    label: 'General Knowledge',
    subject: 'General Knowledge',
    mode: 'short',
    prompt: 'What are the major climate zones on Earth and what defines each one?',
  },
  {
    label: 'Summarize Uploaded File',
    subject: 'All Subjects',
    mode: 'summarize',
    prompt: 'Summarize the key concepts and takeaways from my uploaded lecture document.',
  },
];
