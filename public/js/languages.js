// The same question, eleven times. `stamp` is the word a bank clerk would stamp.
export const LANGUAGES = [
  { code: "kn-IN", stamp: "ಜಮಾ", question: "ಜಮಾ ಆಯ್ತಾ?", name: "ಕನ್ನಡ", font: "Anek Kannada", checked: true },
  { code: "hi-IN", stamp: "जमा", question: "जमा हुआ?", name: "हिन्दी", font: "Anek Devanagari", checked: true },
  { code: "en-IN", stamp: "DEPOSITED", question: "Was it deposited?", name: "English", font: "Anek Latin", checked: true },
  { code: "ta-IN", stamp: "வரவு", question: "பணம் வந்துச்சா?", name: "தமிழ்", font: "Anek Tamil" },
  { code: "te-IN", stamp: "జమ", question: "జమ అయ్యిందా?", name: "తెలుగు", font: "Anek Telugu" },
  { code: "ml-IN", stamp: "വരവ്", question: "പൈസ വന്നോ?", name: "മലയാളം", font: "Anek Malayalam" },
  { code: "mr-IN", stamp: "जमा", question: "जमा झाले का?", name: "मराठी", font: "Anek Devanagari" },
  { code: "bn-IN", stamp: "জমা", question: "জমা হয়েছে?", name: "বাংলা", font: "Anek Bangla" },
  { code: "gu-IN", stamp: "જમા", question: "જમા થયા?", name: "ગુજરાતી", font: "Anek Gujarati" },
  { code: "pa-IN", stamp: "ਜਮ੍ਹਾਂ", question: "ਜਮ੍ਹਾਂ ਹੋਏ?", name: "ਪੰਜਾਬੀ", font: "Anek Gurmukhi" },
  { code: "od-IN", stamp: "ଜମା", question: "ଜମା ହେଲା?", name: "ଓଡ଼ିଆ", font: "Anek Odia" },
];

export const languageOf = (code) => LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[2];
