// Minimal dark theme for the console (a proper @rwa/theme package comes later).
export const colors = {
  background: '#0a0e14',
  panel: '#151d28',
  panelElevated: '#1a2432',
  border: '#1e2a3a',
  textPrimary: '#e8edf4',
  textSecondary: '#8b9cb3',
  textMuted: '#5c6d82',
  accent: '#3d8fd1',
  accentText: '#ffffff',
  positive: '#3dba7a',
  negative: '#e05252',
  warning: '#d4a017',
  amenity: '#c78a3b',
  inputBg: '#0d1219',
} as const;

export const spacing = (n: number) => n * 8;

export const radius = { sm: 4, md: 8, lg: 12 } as const;
