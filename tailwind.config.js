/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        cream: {
          50: '#FFFCF7',
          100: '#FDF8EF',
          200: '#F7EDE0',
          300: '#EFE0CE',
        },
        ink: {
          DEFAULT: '#4A4540',
          soft: '#7A736C',
          faint: '#A9A099',
        },
        mint: {
          50: '#F0FAF5',
          100: '#DFF2E8',
          300: '#A8D8C0',
          500: '#7FC9A8',
          600: '#5EAE8D',
        },
        peach: {
          50: '#FFF4F1',
          100: '#FCE4DD',
          300: '#F5BDB2',
          500: '#EE9E90',
          600: '#D98273',
        },
        butter: {
          50: '#FFFAEB',
          100: '#FBF0CE',
          300: '#F3DE9B',
          500: '#E9C96F',
          600: '#D2AE4A',
        },
        lilac: {
          50: '#F7F4FC',
          100: '#EDE6F7',
          300: '#D3C4EA',
          500: '#BBA5DC',
          600: '#9E86C7',
        },
        sky: {
          50: '#F1F8FC',
          100: '#E0EFF7',
          300: '#B9D9EA',
          500: '#90C1DA',
          600: '#6FA5C2',
        },
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          'sans-serif',
        ],
      },
      boxShadow: {
        soft: '0 2px 12px -2px rgba(90, 75, 60, 0.06)',
        card: '0 8px 30px -12px rgba(90, 75, 60, 0.14)',
        lift: '0 12px 36px -16px rgba(90, 75, 60, 0.22)',
      },
      borderRadius: {
        '2xl': '1.15rem',
        '3xl': '1.6rem',
      },
    },
  },
  plugins: [],
}
