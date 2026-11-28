/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './ui/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      // Every colour is a theme token defined in ui/index.css, so light and dark stay in step.
      colors: {
        paper: token('paper'),
        surface: token('surface'),
        sunken: token('sunken'),
        ink: token('ink'),
        'ink-2': token('ink-2'),
        'ink-3': token('ink-3'),
        rule: token('rule'),
        accent: token('accent'),
        'accent-ink': token('accent-ink'),
        // Signal colours carry state only: stop, hold, go. They are never decoration.
        stop: token('stop'),
        hold: token('hold'),
        go: token('go'),
        // Third series colour for charts (control is grey, the first challenger is the accent).
        plum: token('plum'),
        term: token('term'),
        'term-ink': token('term-ink'),
      },
      fontFamily: {
        display: ['"Archivo Variable"', '"Arial Narrow"', 'Arial', 'sans-serif'],
        sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'Menlo', 'Consolas', 'monospace'],
      },
      fontSize: {
        // One scale, used everywhere.
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
        xs: ['0.75rem', { lineHeight: '1.125rem' }],
        sm: ['0.8125rem', { lineHeight: '1.25rem' }],
        base: ['0.9375rem', { lineHeight: '1.5rem' }],
        lg: ['1.0625rem', { lineHeight: '1.625rem' }],
        xl: ['1.25rem', { lineHeight: '1.75rem' }],
        '2xl': ['1.5rem', { lineHeight: '1.875rem' }],
        '3xl': ['2rem', { lineHeight: '2.25rem' }],
        '4xl': ['2.75rem', { lineHeight: '2.875rem' }],
        '5xl': ['3.75rem', { lineHeight: '3.75rem' }],
        '6xl': ['4.75rem', { lineHeight: '4.625rem' }],
      },
      maxWidth: {
        page: '82rem',
        // Landing page: half the side margin of the console at any width.
        landing: 'min(100%, calc((100vw + 82rem) / 2))',
        prose: '38rem',
      },
    },
  },
  plugins: [],
};
