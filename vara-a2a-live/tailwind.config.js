/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        vara: {
          accent: "#07f9c7",
          ink: "#050505",
          50: "#effffb",
          100: "#d8fff6",
          200: "#a8ffec",
          300: "#66ffdc",
          400: "#07f9c7",
          500: "#00d8ab",
          600: "#00ad8a",
          700: "#087d66",
          800: "#075746",
          900: "#083b32",
          950: "#031f1a"
        },
        ink: "#050505"
      },
      boxShadow: {
        glow: "0 20px 80px rgba(7, 249, 199, 0.22)",
        card: "0 18px 50px rgba(5, 5, 5, 0.07)"
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "SFMono-Regular", "Menlo", "monospace"]
      }
    },
  },
  plugins: [],
};
