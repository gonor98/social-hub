import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#f4f1ea",
          500: "#c08a4b",
          700: "#9b5b2f",
          900: "#0d0f0e",
        },
      },
    },
  },
  plugins: [],
};

export default config;
