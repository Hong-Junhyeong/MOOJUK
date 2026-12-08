/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        logo: '#ED701B',
        primary: '#27272A',
        'primary-dark': '#18181B',
        ink: '#18181B',
        muted: '#71717A',
        canvas: '#F7F8FA',
        panel: '#FFFFFF',
        success: '#27876E',
        error: '#C24141',
        warm: '#F4E7DB',
      },
      borderRadius: {
        '2xl': '0.75rem',
        '3xl': '0.75rem',
      },
      boxShadow: { card: 'none' },
    },
  },
  plugins: [],
}
