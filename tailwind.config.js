/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef6ff',
          100: '#d8eaff',
          200: '#b9daff',
          300: '#89c3ff',
          400: '#52a1ff',
          500: '#2a7cff',
          600: '#135cf5',
          700: '#0d47e1',
          800: '#113ab6',
          900: '#14358f',
          950: '#0f235c',
        },
      },
    },
  },
  plugins: [],
};
