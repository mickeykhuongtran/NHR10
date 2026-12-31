/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './index.html',
    './index.tsx',
    './App.tsx',
    './components/**/*.{ts,tsx}',
    './hooks/**/*.{ts,tsx}',
    './services/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      // Keep the component utilities and their hover/opacity variants theme-aware.
      ringColor: { blue: { 500: 'rgb(10 130 118 / <alpha-value>)' } },
      backgroundColor: {
        white: 'var(--surface)',
        slate: { 50: 'rgb(var(--tint-rgb) / <alpha-value>)', 100: 'var(--inset)' },
        blue: { 50: 'rgb(var(--tint-rgb) / <alpha-value>)', 600: 'var(--action)' },
        amber: { 50: 'var(--warn-bg)' },
        red: { 50: 'var(--error-bg)' },
        emerald: { 50: 'rgb(var(--success-tint) / <alpha-value>)' },
      },
      textColor: {
        slate: { 400: 'var(--muted)', 500: 'var(--muted)', 600: 'var(--muted)', 700: 'var(--ink)', 800: 'var(--navy)', 900: 'var(--navy)' },
        blue: { 600: 'var(--blue)', 700: 'var(--blue)', 900: 'var(--navy)' },
        amber: { 700: 'var(--warn)', 900: 'var(--warn)' },
        emerald: { 600: 'var(--success)', 700: 'var(--success)', 800: 'var(--success)' },
        red: { 600: 'var(--error)', 700: 'var(--error)' },
      },
      borderColor: {
        slate: { 100: 'var(--line)', 200: 'var(--line)' },
        blue: { 100: 'var(--line)', 200: 'var(--control-line)', 500: 'var(--sky)' },
        amber: { 200: 'color-mix(in srgb, var(--warn) 40%, var(--surface))' },
        red: { 200: 'color-mix(in srgb, var(--error) 40%, var(--surface))' },
        emerald: { 200: 'color-mix(in srgb, var(--success) 40%, var(--surface))' },
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', 'SF Pro Text', 'Inter', 'sans-serif'],
        mono: ['SFMono-Regular', 'SF Mono', 'Roboto Mono', 'Roboto', 'monospace'],
      },
      colors: {
        ui: {
          bg: '#F9FAFB',
          card: '#FFFFFF',
          cardHover: '#F3F4F6',
          border: '#E2E8F0',
          text: '#0F172A',
          subtext: '#64748B',
        },
      },
      boxShadow: {
        soft: '0 4px 6px -1px rgba(0, 0, 0, 0.05), 0 2px 4px -1px rgba(0, 0, 0, 0.03)',
        'soft-lg': '0 10px 15px -3px rgba(0, 0, 0, 0.05), 0 4px 6px -2px rgba(0, 0, 0, 0.025)',
      },
    },
  },
  plugins: [],
};
