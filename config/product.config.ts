/**
 * ===========================================================
 *  קובץ ההגדרות המרכזי של המוצר
 *  כל מה שעסקי (שם, צבעים, מגבלות תוכניות, פרטיות) נמצא כאן.
 *  שינוי כאן + הפעלה מחדש (start) = השינוי בתוקף.
 * ===========================================================
 */

export const product = {
  /** שם המוצר (שם זמני). מוצג בכל הממשק, בכותרות ובמיילים. */
  name: "Hibur",
  /** שם בעברית (אם רוצים שונה מהאנגלית) */
  nameHe: "חיבור",
  /** צבע מותג ראשי (מוזן ל-Tailwind כמשתנה CSS) */
  brandColor: "#0f365f",
  /** כתובת מייל לתמיכה (מוצג בממשק ובמדיניות הפרטיות) */
  supportEmail: "support@example.com",
} as const;

export type PlanId = "free" | "pro";

export interface PlanLimits {
  /** משך פגישה מרבי בדקות (null = ללא הגבלה) */
  maxMeetingMinutes: number | null;
  /** מספר משתתפים מרבי בפגישה (כולל המארח) */
  maxParticipants: number;
  /** האם מותר להקליט */
  recording: boolean;
  /** האם מותר תמלול וסיכום אוטומטי */
  transcription: boolean;
  /** האם מותר מיתוג אישי (לוגו וצבע בדף הפגישה) */
  branding: boolean;
  /** מחיר חודשי בשקלים (לתצוגה בלבד; החיוב עצמו בשכבת התשלומים) */
  priceMonthlyIls: number;
}

/** מגבלות לכל תוכנית. המגבלות של בעל הפגישה (המארח) קובעות לכל הפגישה. */
export const plans: Record<PlanId, PlanLimits> = {
  free: {
    maxMeetingMinutes: 45,
    maxParticipants: 15,
    recording: false,
    transcription: false,
    branding: false,
    priceMonthlyIls: 0,
  },
  pro: {
    maxMeetingMinutes: null,
    maxParticipants: 100,
    recording: true,
    transcription: true,
    branding: true,
    priceMonthlyIls: 49,
  },
};

export const meetingSettings = {
  /** כמה דקות לפני סוף הזמן להציג אזהרה */
  warnBeforeEndMinutes: 5,
  /** כמה משבצות וידאו להציג בעמוד אחד בתצוגת גלריה */
  galleryPageSize: 25,
  /** אורך מזהה הפגישה בקישור (תווים אקראיים; 12 = כ-60 ביט, אי אפשר לנחש) */
  meetingIdLength: 12,
  /** אחרי כמה שניות חדר ריק נסגר */
  emptyRoomTimeoutSeconds: 300,
};

export const security = {
  /** הגבלת קצב: מספר ניסיונות כניסה/הרשמה לדקה לכל כתובת IP */
  authRequestsPerMinute: 10,
  /** הגבלת קצב: מספר בקשות הצטרפות לפגישה לדקה לכל כתובת IP */
  joinRequestsPerMinute: 30,
  /** הגבלת קצב כללית ל-API */
  apiRequestsPerMinute: 120,
  /** תוקף התחברות (ימים) */
  sessionDays: 14,
};

export const privacy = {
  /** אחרי כמה ימים למחוק הקלטות אוטומטית (null = לא למחוק) */
  recordingRetentionDays: 90 as number | null,
  /** אחרי כמה ימים למחוק תמלולים וסיכומים */
  transcriptRetentionDays: 365 as number | null,
};

export const i18n = {
  locales: ["he", "en"] as const,
  defaultLocale: "he" as const,
  rtlLocales: ["he"] as readonly string[],
};

export type Locale = (typeof i18n.locales)[number];

export function getPlan(plan: string | null | undefined): PlanLimits {
  return plans[(plan as PlanId) in plans ? (plan as PlanId) : "free"];
}
