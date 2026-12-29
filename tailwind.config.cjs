/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './*.tsx', './components/**/*.tsx'],
  theme: {
    extend: {
      colors: {
        black: {
          DEFAULT: '#191a1e',
          100: '#131417',
          200: '#222328',
          300: '#323339',
          400: '#46474f',
        },
        accent: {
          DEFAULT: '#bcb4ff',
          hover: '#cfc9ff',
          light: '#333045',
        }
      },
      fontFamily: {
        sans: ['DM Sans', 'system-ui', 'sans-serif'],
      },
    },
  },
};
