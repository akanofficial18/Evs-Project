import { AppLanguage } from '../types/bhumi';

export const LANGUAGE_LABELS: Record<AppLanguage, string> = {
  en: 'English',
  hi: 'हिन्दी',
  mr: 'मराठी',
};

export interface UiStrings {
  nav: {
    home: string;
    myFarm: string;
    simulator: string;
    cropHealth: string;
    assistant: string;
  };
  home: {
    badge: string;
    heading: string;
    openSimulator: string;
    manageFarm: string;
    checkHealth: string;
    askAssistant: string;
    todayTasksTitle: string;
    weatherTitle: string;
    irrigationReminderTitle: string;
    suggestionsTitle: string;
    healthAlertTitle: string;
  };
  myFarm: {
    heading: string;
    saveButton: string;
    browseLibrary: string;
    calendarTitle: string;
  };
  simulator: {
    heading: string;
    play: string;
    pause: string;
    reset: string;
    browseLibrary: string;
  };
  cropHealth: {
    heading: string;
    uploadPrompt: string;
    analyzeBtn: string;
  };
  assistant: {
    heading: string;
    placeholder: string;
    sendBtn: string;
  };
}

const TRANSLATIONS: Record<AppLanguage, UiStrings> = {
  en: {
    nav: {
      home: 'Home',
      myFarm: 'My Farm',
      simulator: '3D Farm Simulator',
      cropHealth: 'Crop Health',
      assistant: 'Farming Assistant',
    },
    home: {
      badge: "Today's Farm Guide",
      heading: 'Daily Farm Care & Decisions',
      openSimulator: 'Open 3D Simulator',
      manageFarm: 'Edit My Farm',
      checkHealth: 'Check Crop Health',
      askAssistant: 'Ask Assistant',
      todayTasksTitle: "Today's & Upcoming Activities",
      weatherTitle: 'Local Weather & Rain Outlook',
      irrigationReminderTitle: 'Irrigation & Moisture Reminder',
      suggestionsTitle: 'Practical Suggestions for Today',
      healthAlertTitle: 'Crop Health Notice',
    },
    myFarm: {
      heading: 'My Farm Profile and Crop Calendar',
      saveButton: 'Save Farm Profile',
      browseLibrary: 'Browse Crop Library',
      calendarTitle: 'Crop Calendar & Reminders',
    },
    simulator: {
      heading: '3D Farm Simulator',
      play: 'Play Days',
      pause: 'Pause',
      reset: 'Reset',
      browseLibrary: 'Crop Library',
    },
    cropHealth: {
      heading: 'Crop Health Photo Check',
      uploadPrompt: 'Upload or Take a Leaf / Crop Photo',
      analyzeBtn: 'Check Crop Problem',
    },
    assistant: {
      heading: 'Smart Farming Assistant',
      placeholder: 'Ask about watering, soil care, weather, or crop symptoms...',
      sendBtn: 'Ask',
    },
  },
  hi: {
    nav: {
      home: 'होम',
      myFarm: 'मेरा खेत',
      simulator: '3D सिम्युलेटर',
      cropHealth: 'फसल स्वास्थ्य',
      assistant: 'खेती सहायक',
    },
    home: {
      badge: 'आज की खेती मार्गदर्शिका',
      heading: 'दैनिक खेत देखभाल और निर्णय',
      openSimulator: '3D सिम्युलेटर खोलें',
      manageFarm: 'खेत विवरण बदलें',
      checkHealth: 'फसल जांचें',
      askAssistant: 'सहायक से पूछें',
      todayTasksTitle: 'आज और आगामी कार्य',
      weatherTitle: 'स्थानीय मौसम और बारिश अनुमान',
      irrigationReminderTitle: 'सिंचाई और नमी सुझाव',
      suggestionsTitle: 'आज के उपयोगी सुझाव',
      healthAlertTitle: 'फसल स्वास्थ्य सूचना',
    },
    myFarm: {
      heading: 'मेरा खेत विवरण और फसल कैलेंडर',
      saveButton: 'खेत विवरण सहेजें',
      browseLibrary: 'फसल सूची देखें',
      calendarTitle: 'फसल कैलेंडर और रिमाइंडर',
    },
    simulator: {
      heading: '3D खेत सिम्युलेटर',
      play: 'दिन चलाएं',
      pause: 'रोकें',
      reset: 'रीसेट',
      browseLibrary: 'फसल सूची',
    },
    cropHealth: {
      heading: 'फसल रोग व कीट फोटो जांच',
      uploadPrompt: 'पत्ते या फसल की साफ फोटो अपलोड करें',
      analyzeBtn: 'फसल समस्या जांचें',
    },
    assistant: {
      heading: 'स्मार्ट खेती सहायक',
      placeholder: 'सिंचाई, मिट्टी, खाद, मौसम या फसल समस्या पूछें...',
      sendBtn: 'पूछें',
    },
  },
  mr: {
    nav: {
      home: 'मुख्यपृष्ठ',
      myFarm: 'माझे शेत',
      simulator: '3D सिम्युलेटर',
      cropHealth: 'पीक आरोग्य',
      assistant: 'शेती सहाय्यक',
    },
    home: {
      badge: 'आजचे शेती मार्गदर्शन',
      heading: 'दैनिक शेती कामकाज व सल्ला',
      openSimulator: '3D सिम्युलेटर उघडा',
      manageFarm: 'शेत माहिती बदला',
      checkHealth: 'पीक तपासणी',
      askAssistant: 'सहाय्यकाला विचारा',
      todayTasksTitle: 'आजची व आगामी कामे',
      weatherTitle: 'स्थानिक हवामान व पाऊस अंदाज',
      irrigationReminderTitle: 'सिंचन व ओलावा सूचना',
      suggestionsTitle: 'आजसाठी उपयुक्त सल्ले',
      healthAlertTitle: 'पीक आरोग्य सूचना',
    },
    myFarm: {
      heading: 'माझे शेत व पीक दिनदर्शिका',
      saveButton: 'शेत माहिती जतन करा',
      browseLibrary: 'पीक लायब्ररी पहा',
      calendarTitle: 'पीक दिनदर्शिका व स्मरणपत्रे',
    },
    simulator: {
      heading: '3D शेत सिम्युलेटर',
      play: 'दिवस पुढे न्या',
      pause: 'थांबवा',
      reset: 'रीसेट',
      browseLibrary: 'पीक लायब्ररी',
    },
    cropHealth: {
      heading: 'पीक रोग व कीड फोटो तपासणी',
      uploadPrompt: 'पानाचा किंवा पिकाचा स्पष्ट फोटो निवडा',
      analyzeBtn: 'पीक समस्या तपासा',
    },
    assistant: {
      heading: 'स्मार्ट शेती सहाय्यक',
      placeholder: 'पाणी, माती, खत, हवामान किंवा पीक लक्षणांबद्दल विचारा...',
      sendBtn: 'विचारा',
    },
  },
};

export function getUiStrings(lang: AppLanguage): UiStrings {
  return TRANSLATIONS[lang] ?? TRANSLATIONS.en;
}
