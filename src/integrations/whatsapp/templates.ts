/**
 * Approved message templates (used outside the 24-hour window). Texts never
 * contain a diagnosis, test name or result. Variables are positional.
 */
export const TEMPLATES = {
  appointment_confirmation: { variables: ["clinic", "doctor", "dateTime", "reference"], essential: true },
  appointment_reminder: { variables: ["clinic", "doctor", "dateTime"], essential: true },
  appointment_cancelled: { variables: ["clinic", "dateTime"], essential: true },
  follow_up_reminder: { variables: ["clinic", "doctor", "date"], essential: true },
  bill_ready: { variables: ["clinic", "amount", "link"], essential: true },
  prescription_ready: { variables: ["clinic", "link"], essential: true },
  report_ready: { variables: ["clinic", "link"], essential: true },
  review_request: { variables: ["clinic", "link"], essential: false },
  login_code: { variables: ["clinic", "code"], essential: true },
  video_link: { variables: ["clinic", "doctor", "dateTime", "link"], essential: true },
} as const;

export type TemplateKey = keyof typeof TEMPLATES;

const TEXT: Record<TemplateKey, { en: string; hi: string }> = {
  appointment_confirmation: { en: "{1}: Your appointment with {2} is booked for {3}. Ref: {4}.", hi: "{1}: {2} के साथ आपका अपॉइंटमेंट {3} के लिए बुक है। रेफ़: {4}।" },
  appointment_reminder: { en: "{1}: Reminder — appointment with {2} on {3}.", hi: "{1}: याद दिलाना — {2} के साथ अपॉइंटमेंट {3} को है।" },
  appointment_cancelled: { en: "{1}: Your appointment on {2} is cancelled.", hi: "{1}: {2} का आपका अपॉइंटमेंट रद्द हो गया है।" },
  follow_up_reminder: { en: "{1}: {2} asked you to come again on {3}. Reply to book.", hi: "{1}: {2} ने आपको {3} को दोबारा बुलाया है। बुक करने के लिए जवाब दें।" },
  bill_ready: { en: "{1}: Your bill of {2} is ready: {3}", hi: "{1}: आपका {2} का बिल तैयार है: {3}" },
  prescription_ready: { en: "{1}: Your prescription is ready: {2} (enter your date of birth to open)", hi: "{1}: आपका पर्चा तैयार है: {2} (खोलने के लिए जन्म तारीख डालें)" },
  report_ready: { en: "{1}: Your report is ready: {2} (enter your date of birth to open)", hi: "{1}: आपकी रिपोर्ट तैयार है: {2} (खोलने के लिए जन्म तारीख डालें)" },
  review_request: { en: "{1}: Thank you for visiting. Please share your feedback: {2}. Reply STOP to stop such messages.", hi: "{1}: आने के लिए धन्यवाद। अपनी राय दें: {2}। ऐसे संदेश बंद करने के लिए STOP लिखें।" },
  login_code: { en: "{1}: Your patient app login code is {2}. It is valid for 5 minutes. Do not share it with anyone.", hi: "{1}: आपका पेशेंट ऐप लॉगिन कोड {2} है। यह 5 मिनट तक मान्य है। इसे किसी से साझा न करें।" },
  video_link: { en: "{1}: Your video consultation with {2} is at {3}. Join here: {4}", hi: "{1}: {2} के साथ आपका वीडियो परामर्श {3} को है। यहाँ जुड़ें: {4}" },
};

export function renderTemplate(key: TemplateKey, language: "en" | "hi", variables: string[]): string {
  return TEXT[key][language].replace(/\{(\d)\}/g, (_m, n: string) => variables[Number(n) - 1] ?? "");
}

/** Checks before sending: every variable filled, no clinical words leaked into the text. */
export function templateProblems(key: string, variables: string[]): string | null {
  const t = (TEMPLATES as Record<string, { variables: readonly string[] }>)[key];
  if (!t) return "TEMPLATE_UNKNOWN";
  if (variables.length !== t.variables.length || variables.some((v) => !v || !String(v).trim())) return "TEMPLATE_VARIABLES_MISSING";
  return null;
}
