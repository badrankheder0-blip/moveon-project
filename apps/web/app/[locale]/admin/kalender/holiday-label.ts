const ARABIC_HOLIDAYS: Readonly<Record<string, string>> = {
  Neujahr: "رأس السنة الميلادية",
  Karfreitag: "الجمعة العظيمة",
  Ostermontag: "إثنين الفصح",
  "Tag der Arbeit": "عيد العمال",
  "Christi Himmelfahrt": "عيد الصعود",
  Pfingstmontag: "إثنين العنصرة",
  Fronleichnam: "عيد القربان",
  "Tag der Deutschen Einheit": "يوم الوحدة الألمانية",
  Allerheiligen: "عيد جميع القديسين",
  "1. Weihnachtstag": "اليوم الأول من عيد الميلاد",
  "2. Weihnachtstag": "اليوم الثاني من عيد الميلاد",
};

export function holidayLabel(name: string, locale: string) {
  return locale === "ar" ? ARABIC_HOLIDAYS[name] ?? name : name;
}
