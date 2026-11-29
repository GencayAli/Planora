/** Presentation-only tokens for the three Phase 1 sample compositions. */
export const prototypeTokens = {
  control: { minimumTarget: 44 },
  modern: {
    background: '#F8FBF8',
    surface: '#FFFFFF',
    ink: '#18352A',
    muted: '#6A7C73',
    accent: '#267B5D',
    line: '#E4ECE5',
  },
  planner: {
    background: '#FCF8EF',
    surface: '#F5EFE3',
    ink: '#3F392F',
    muted: '#8B8070',
    accent: '#9A5F55',
    line: '#E2D8C8',
  },
  workspace: {
    background: '#F1F5F9',
    surface: '#FFFFFF',
    ink: '#162C49',
    muted: '#65788E',
    accent: '#2F66A3',
    line: '#D9E2EC',
  },
} as const;
