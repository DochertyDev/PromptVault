/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './*.tsx', './components/**/*.tsx'],
  theme: {
    extend: {
      colors: {
        black: {
          DEFAULT: '#000000',
          100: '#0c0c0c',
          200: '#18181b',
          300: '#27272a',
          400: '#3f3f46',
        },
        accent: {
          DEFAULT: 'hsl(81, 67%, 44%)',
          hover: 'hsl(81, 67%, 38%)',
          light: 'hsla(81, 67%, 44%, 0.15)',
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
};
