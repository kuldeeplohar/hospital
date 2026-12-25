/**
 * Product name, logo and colours in one place. Change here to rebrand.
 * Colours are also exposed as CSS variables in src/app/globals.css.
 */
export const brand = {
  name: "Clinic Setu",
  shortName: "Setu",
  tagline: { en: "Simple software for clinics and hospitals", hi: "क्लिनिक और अस्पताल के लिए आसान सॉफ़्टवेयर" },
  logoPath: "/brand/logo.svg",
  colors: {
    accent: "#0f766e",
    accentForeground: "#ffffff",
  },
  supportEmail: "support@example.com",
} as const;
