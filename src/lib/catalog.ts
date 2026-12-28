export interface SelectOption {
  value: string;
  label: string;
}

export const VEHICLE_OPTIONS: readonly SelectOption[] = [
  { value: "", label: "همه خودروها (بدون فیلتر خودرو)" },
  { value: "پراید", label: "پراید (۱۳۱، ۱۳۲، ۱۱۱، صبا)" },
  { value: "تیبا", label: "تیبا (صندوقدار و تیبا ۲)" },
  { value: "کوییک", label: "کوییک (S، R، اتوماتیک)" },
  { value: "ساینا", label: "ساینا (EX و S)" },
  { value: "شاهین", label: "شاهین سایپا" },
  { value: "پژو 405", label: "پژو ۴۰۵ (GLX و SLX)" },
  { value: "پژو پارس", label: "پژو پارس (ساده، TU5، ELX)" },
  { value: "پژو 206", label: "پژو ۲۰۶ (تیپ ۲ و تیپ ۵)" },
  { value: "پژو 207", label: "پژو ۲۰۷" },
  { value: "سمند", label: "سمند (LX، EF7، سورن)" },
  { value: "دنا", label: "دنا و دنا پلاس" },
  { value: "رانا", label: "رانا و رانا پلاس" },
  { value: "تارا", label: "تارا ایران‌خودرو" },
  { value: "ال 90", label: "تندر ۹۰ (ال ۹۰)" },
  { value: "نیسان", label: "نیسان وانت (زامیاد)" },
  { value: "پیکان", label: "پیکان و پیکان وانت" },
  { value: "ام وی ام", label: "ام‌وی‌ام (MVM)" },
  { value: "جک", label: "جک (JAC)" },
];

export const BRAND_OPTIONS: readonly SelectOption[] = [
  { value: "", label: "همه برندها و انواع قطعه" },
  { value: "شرکتی", label: "شرکتی" },
  { value: "ایساکو", label: "ایساکو (ISACO)" },
  { value: "عظام", label: "عظام (Ezam)" },
  { value: "اصلی", label: "اصلی / اورجینال" },
  { value: "سایپا", label: "سایپا یدک" },
  { value: "کروز", label: "کروز (Crouse)" },
  { value: "والئو", label: "والئو (Valeo)" },
  { value: "متفرقه", label: "متفرقه" },
];

export interface QuickPartPreset {
  part: string;
  car?: string;
  brand?: string;
  label: string;
}

export const QUICK_PART_PRESETS: readonly QuickPartPreset[] = [
  { part: "لنت ترمز جلو", car: "پراید", label: "لنت ترمز جلو پراید" },
  { part: "دیسک و صفحه کلاچ", car: "پژو 405", label: "دیسک و صفحه پژو ۴۰۵" },
  {
    part: "تسمه تایم",
    car: "پژو 206",
    brand: "ایساکو",
    label: "تسمه تایم ۲۰۶ ایساکو",
  },
  { part: "شمع موتور", car: "سمند", label: "شمع موتور سمند" },
  { part: "کمک فنر جلو", car: "تیبا", label: "کمک فنر جلو تیبا" },
  { part: "پمپ بنزین", car: "نیسان", label: "پمپ بنزین نیسان" },
  { part: "واتر پمپ", car: "پیکان", label: "واتر پمپ پیکان" },
  { part: "کویل موتور", car: "پژو پارس", label: "کویل پژو پارس" },
];
