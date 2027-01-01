/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        green: { DEFAULT: '#0F4D3A', soft: '#3F6457' },
        yellow: { DEFAULT: '#FFD23F', pale: '#FFF3C4', ink: '#6B4E00', light: '#FFE680' },
        // soft: food bought from sellers, on the Week budget bar. buy: text of the "Buy it" tag.
        red: { DEFAULT: '#EF4130', pale: '#FDE4E1', ink: '#A4231A', soft: '#F7A08F', buy: '#A3281A' },
        leaf: '#3E9B5F',
        onion: '#B5487F',
        fill: '#F1F5F3',
        line: { DEFAULT: '#E3EAE6', strong: '#C9D6D0', dash: '#B9CBC3' },
        bowl: '#DCE8E2',
        done: '#8AA399',
        backdrop: '#E9EFEC',
        // Delivery pilot screens: page background, text and muted text.
        page: '#E9F1ED',
        ink: '#101C18',
        muted: '#4B5C55',
      },
      fontFamily: {
        sans: ['"Bricolage Grotesque"', 'system-ui', 'sans-serif'],
        dm: ['"DM Sans"', 'system-ui', 'sans-serif'], // delivery pilot screens only
      },
      letterSpacing: {
        heading: '-0.02em',
        tightest: '-0.03em',
        number: '-0.04em',
      },
      height: { btn: '60px' },
      borderRadius: { pill: '9999px' },
    },
  },
  plugins: [],
}
