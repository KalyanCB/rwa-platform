// Lansum Etania brand theme — warm clay + cream, matching the branded sign-in card.
// (Flipped from the old dark console palette; every screen pulls from here.)
export const colors = {
  background: '#f4efe7',     // warm cream page
  panel: '#ffffff',          // cards & top bar
  panelElevated: '#faf7f1',  // subtly tinted surfaces (headers, inset rows)
  border: '#e7dcc9',         // warm hairline
  textPrimary: '#2a2320',    // ink
  textSecondary: '#6f6456',  // warm grey — body/secondary
  textMuted: '#9a8f7d',      // light warm grey — hints/meta
  accent: '#a85f32',         // clay — buttons, links, active states
  accentText: '#ffffff',
  positive: '#2f8f5b',       // green that reads on a light surface
  negative: '#c0392b',       // brand error red (matches sign-in)
  warning: '#b7791f',        // ochre
  amenity: '#b07a3c',        // warm gold
  inputBg: '#faf7f1',        // warm input field
} as const;

export const spacing = (n: number) => n * 8;

export const radius = { sm: 4, md: 8, lg: 12 } as const;
