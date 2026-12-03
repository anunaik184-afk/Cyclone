export type CycloneHistoryLanguage = 'en' | 'hi' | 'kn' | 'ml' | 'ta' | 'te';
export type CycloneBasin = 'Bay of Bengal' | 'Arabian Sea';

export type LocalizedCycloneText = Record<CycloneHistoryLanguage, string>;

export interface CycloneHistoryRecord {
  id: string;
  name: string;
  year: number;
  startDate: string;
  endDate: string;
  states: string[];
  basin: CycloneBasin;
  landfall: string;
  landfallState: string;
  category: string;
  maxWindSpeed: string | null;
  summary: LocalizedCycloneText;
  impacts: LocalizedCycloneText;
  sourceUrl: string;
}

export const cycloneHistoryRecords: CycloneHistoryRecord[] = [
  {
    id: 'phailin-2013',
    name: 'Phailin',
    year: 2013,
    startDate: '2013-10-08',
    endDate: '2013-10-14',
    states: ['Odisha'],
    basin: 'Bay of Bengal',
    landfall: 'Gopalpur',
    landfallState: 'Odisha',
    category: 'Very Severe Cyclonic Storm',
    maxWindSpeed: '200-210 km/h at landfall',
    summary: {
      en: 'Very Severe Cyclonic Storm Phailin crossed Odisha near Gopalpur on 12 October 2013.',
      hi: 'अत्यंत गंभीर चक्रवाती तूफान फाइलिन ने 12 अक्टूबर 2013 को गोपालपुर के पास ओडिशा तट पार किया।',
      kn: 'ಅತಿ ತೀವ್ರ ಚಂಡಮಾರುತ ಫೈಲಿನ್ 2013ರ ಅಕ್ಟೋಬರ್ 12ರಂದು ಗೋಪಾಲಪುರದ ಬಳಿ ಒಡಿಶಾ ಕರಾವಳಿಯನ್ನು ದಾಟಿತು.',
      ml: 'അതിതീവ്ര ചുഴലിക്കാറ്റായ ഫൈലിൻ 2013 ഒക്ടോബർ 12-ന് ഗോപാൽപൂരിന് സമീപം ഒഡീഷ തീരം കടന്നു.',
      ta: 'மிகக் கடுமையான புயலான ஃபைலின் 2013 அக்டோபர் 12 அன்று கோபால்பூருக்கு அருகே ஒடிசா கரையைக் கடந்தது.',
      te: 'అత్యంత తీవ్రమైన తుఫాను ఫైలిన్ 2013 అక్టోబర్ 12న గోపాల్‌పూర్ సమీపంలో ఒడిశా తీరాన్ని దాటింది.',
    },
    impacts: {
      en: 'IMD reported very heavy rain, flooding, structural damage and coastal inundation in Odisha.',
      hi: 'IMD ने ओडिशा में बहुत भारी वर्षा, बाढ़, संरचनात्मक क्षति और तटीय जलभराव दर्ज किया।',
      kn: 'ಒಡಿಶಾದಲ್ಲಿ ಅತಿ ಭಾರೀ ಮಳೆ, ಪ್ರವಾಹ, ಕಟ್ಟಡ ಹಾನಿ ಮತ್ತು ಕರಾವಳಿ ಮುಳುಗಡೆಯನ್ನು IMD ವರದಿ ಮಾಡಿದೆ.',
      ml: 'ഒഡീഷയിൽ അതിശക്തമായ മഴ, വെള്ളപ്പൊക്കം, കെട്ടിടനാശം, തീരപ്രദേശങ്ങളിലെ വെള്ളക്കെട്ട് എന്നിവ IMD റിപ്പോർട്ട് ചെയ്തു.',
      ta: 'ஒடிசாவில் மிக கனமழை, வெள்ளம், கட்டமைப்பு சேதம் மற்றும் கடலோர வெள்ளப்பெருக்கு ஏற்பட்டதாக IMD தெரிவித்தது.',
      te: 'ఒడిశాలో అతి భారీ వర్షం, వరదలు, నిర్మాణ నష్టం, తీర ప్రాంత ముంపు నమోదైనట్లు IMD తెలిపింది.',
    },
    sourceUrl:
      'https://rsmcnewdelhi.imd.gov.in/download.php?path=uploads/report/26/26_38a1d4_phailin.pdf',
  },
  {
    id: 'hudhud-2014',
    name: 'Hudhud',
    year: 2014,
    startDate: '2014-10-07',
    endDate: '2014-10-14',
    states: ['Andhra Pradesh', 'Odisha'],
    basin: 'Bay of Bengal',
    landfall: 'Visakhapatnam',
    landfallState: 'Andhra Pradesh',
    category: 'Very Severe Cyclonic Storm',
    maxWindSpeed: '180 km/h',
    summary: {
      en: 'Hudhud reached very severe intensity and crossed the north Andhra Pradesh coast near Visakhapatnam on 12 October 2014.',
      hi: 'हुदहुद अत्यंत गंभीर चक्रवाती तूफान बना और 12 अक्टूबर 2014 को विशाखापत्तनम के पास उत्तरी आंध्र प्रदेश तट पार किया।',
      kn: 'ಹುದ್‌ಹುದ್ ಅತಿ ತೀವ್ರ ಚಂಡಮಾರುತವಾಗಿ 2014ರ ಅಕ್ಟೋಬರ್ 12ರಂದು ವಿಶಾಖಪಟ್ಟಣದ ಬಳಿ ಉತ್ತರ ಆಂಧ್ರಪ್ರದೇಶ ಕರಾವಳಿಯನ್ನು ದಾಟಿತು.',
      ml: 'ഹുദ്ഹുദ് അതിതീവ്ര ചുഴലിക്കാറ്റായി 2014 ഒക്ടോബർ 12-ന് വിശാഖപട്ടണത്തിന് സമീപം വടക്കൻ ആന്ധ്രാപ്രദേശ് തീരം കടന്നു.',
      ta: 'ஹுத்ஹுத் மிகக் கடுமையான புயலாக வலுப்பெற்று 2014 அக்டோபர் 12 அன்று விசாகப்பட்டினம் அருகே வட ஆந்திரக் கரையைக் கடந்தது.',
      te: 'హుద్‌హుద్ అత్యంత తీవ్రమైన తుఫానుగా మారి 2014 అక్టోబర్ 12న విశాఖపట్నం సమీపంలో ఉత్తర ఆంధ్ర తీరాన్ని దాటింది.',
    },
    impacts: {
      en: 'IMD documented extreme rain, strong-wind damage and storm surge in north Andhra Pradesh and adjoining south Odisha.',
      hi: 'IMD ने उत्तरी आंध्र प्रदेश और दक्षिण ओडिशा के आसपास अत्यधिक वर्षा, तेज़ हवा से क्षति और तूफानी ज्वार दर्ज किया।',
      kn: 'ಉತ್ತರ ಆಂಧ್ರಪ್ರದೇಶ ಮತ್ತು ದಕ್ಷಿಣ ಒಡಿಶಾದಲ್ಲಿ ಅತಿ ಭಾರೀ ಮಳೆ, ಬಲವಾದ ಗಾಳಿಯಿಂದ ಹಾನಿ ಮತ್ತು ಚಂಡಮಾರುತದ ಅಲೆಗಳನ್ನು IMD ದಾಖಲಿಸಿದೆ.',
      ml: 'വടക്കൻ ആന്ധ്രാപ്രദേശിലും തെക്കൻ ഒഡീഷയിലും അതിശക്തമായ മഴ, കാറ്റുമൂലമുള്ള നാശം, കൊടുങ്കാറ്റ് തിരമാലകൾ എന്നിവ IMD രേഖപ്പെടുത്തി.',
      ta: 'வட ஆந்திரா மற்றும் தெற்கு ஒடிசாவில் மிக கனமழை, பலத்த காற்றுச் சேதம், புயல் அலை ஆகியவற்றை IMD பதிவு செய்தது.',
      te: 'ఉత్తర ఆంధ్రప్రదేశ్, దక్షిణ ఒడిశాలో భారీ వర్షం, బలమైన గాలుల నష్టం, తుఫాను అలలను IMD నమోదు చేసింది.',
    },
    sourceUrl:
      'https://rsmcnewdelhi.imd.gov.in/download.php?path=uploads/report/26/26_fac6af_hud.pdf',
  },
  {
    id: 'vardah-2016',
    name: 'Vardah',
    year: 2016,
    startDate: '2016-12-06',
    endDate: '2016-12-13',
    states: ['Tamil Nadu'],
    basin: 'Bay of Bengal',
    landfall: 'Near Chennai',
    landfallState: 'Tamil Nadu',
    category: 'Very Severe Cyclonic Storm',
    maxWindSpeed: '130 km/h peak; 110 km/h at landfall',
    summary: {
      en: 'Vardah reached very severe intensity and crossed the north Tamil Nadu coast near Chennai on 12 December 2016.',
      hi: 'वरदा अत्यंत गंभीर चक्रवाती तूफान बना और 12 दिसंबर 2016 को चेन्नई के पास उत्तरी तमिलनाडु तट पार किया।',
      kn: 'ವರ್ದಾ ಅತಿ ತೀವ್ರ ಚಂಡಮಾರುತವಾಗಿ 2016ರ ಡಿಸೆಂಬರ್ 12ರಂದು ಚೆನ್ನೈ ಸಮೀಪ ಉತ್ತರ ತಮಿಳುನಾಡು ಕರಾವಳಿಯನ್ನು ದಾಟಿತು.',
      ml: 'വർദ അതിതീവ്ര ചുഴലിക്കാറ്റായി 2016 ഡിസംബർ 12-ന് ചെന്നൈയ്ക്ക് സമീപം വടക്കൻ തമിഴ്‌നാട് തീരം കടന്നു.',
      ta: 'வர்தா மிகக் கடுமையான புயலாக வலுப்பெற்று 2016 டிசம்பர் 12 அன்று சென்னைக்கு அருகே வட தமிழ்நாட்டுக் கரையைக் கடந்தது.',
      te: 'వర్ధా అత్యంత తీవ్రమైన తుఫానుగా మారి 2016 డిసెంబర్ 12న చెన్నై సమీపంలో ఉత్తర తమిళనాడు తీరాన్ని దాటింది.',
    },
    impacts: {
      en: 'The IMD report includes the cyclone track and an impact assessment; consult the source for district-level details.',
      hi: 'IMD रिपोर्ट में चक्रवात का मार्ग और प्रभाव आकलन शामिल है; ज़िला-स्तरीय विवरण के लिए स्रोत देखें।',
      kn: 'IMD ವರದಿಯಲ್ಲಿ ಚಂಡಮಾರುತದ ಪಥ ಮತ್ತು ಪರಿಣಾಮಗಳ ಮೌಲ್ಯಮಾಪನವಿದೆ; ಜಿಲ್ಲಾವಾರು ವಿವರಗಳಿಗೆ ಮೂಲ ವರದಿಯನ್ನು ನೋಡಿ.',
      ml: 'IMD റിപ്പോർട്ടിൽ ചുഴലിക്കാറ്റിന്റെ പാതയും ആഘാത വിലയിരുത്തലും ഉൾപ്പെടുന്നു; ജില്ലാതല വിവരങ്ങൾക്ക് ഉറവിടം കാണുക.',
      ta: 'IMD அறிக்கையில் புயல் பாதையும் தாக்க மதிப்பீடும் உள்ளன; மாவட்ட விவரங்களுக்கு அதிகாரப்பூர்வ அறிக்கையைப் பார்க்கவும்.',
      te: 'IMD నివేదికలో తుఫాను మార్గం, ప్రభావాల అంచనా ఉన్నాయి; జిల్లా వివరాల కోసం అధికారిక నివేదికను చూడండి.',
    },
    sourceUrl:
      'https://rsmcnewdelhi.imd.gov.in/download.php?path=uploads/report/26/26_af079d_vardah.pdf',
  },
  {
    id: 'amphan-2020',
    name: 'Amphan',
    year: 2020,
    startDate: '2020-05-16',
    endDate: '2020-05-21',
    states: ['West Bengal', 'Odisha'],
    basin: 'Bay of Bengal',
    landfall: 'Sundarbans',
    landfallState: 'West Bengal',
    category: 'Extremely Severe Cyclonic Storm',
    maxWindSpeed: '155-165 km/h at landfall',
    summary: {
      en: 'Extremely Severe Cyclonic Storm Amphan crossed the Sundarbans in West Bengal on 20 May 2020.',
      hi: 'अत्यंत गंभीर चक्रवाती तूफान अम्फान ने 20 मई 2020 को पश्चिम बंगाल के सुंदरबन क्षेत्र में तट पार किया।',
      kn: 'ಅತ್ಯಂತ ತೀವ್ರ ಚಂಡಮಾರುತ ಆಂಫನ್ 2020ರ ಮೇ 20ರಂದು ಪಶ್ಚಿಮ ಬಂಗಾಳದ ಸುಂದರ್‌ಬನ್ಸ್ ಪ್ರದೇಶದಲ್ಲಿ ಕರಾವಳಿಯನ್ನು ದಾಟಿತು.',
      ml: 'അതിതീവ്ര ചുഴലിക്കാറ്റായ അംഫാൻ 2020 മേയ് 20-ന് പശ്ചിമ ബംഗാളിലെ സുന്ദർബൻസ് പ്രദേശത്ത് തീരം കടന്നു.',
      ta: 'மிகக் கடுமையான புயலான ஆம்பன் 2020 மே 20 அன்று மேற்கு வங்கத்தின் சுந்தரவனப் பகுதியில் கரையைக் கடந்தது.',
      te: 'అత్యంత తీవ్రమైన తుఫాను అంఫన్ 2020 మే 20న పశ్చిమ బెంగాల్‌లోని సుందర్‌బన్స్ ప్రాంతంలో తీరాన్ని దాటింది.',
    },
    impacts: {
      en: 'The IMD report documents wind, rainfall and storm-surge impacts in a dedicated damage assessment.',
      hi: 'IMD रिपोर्ट में हवा, वर्षा और तूफानी ज्वार के प्रभावों का विस्तृत क्षति आकलन दिया गया है।',
      kn: 'IMD ವರದಿಯಲ್ಲಿ ಗಾಳಿ, ಮಳೆ ಮತ್ತು ಚಂಡಮಾರುತದ ಅಲೆಗಳ ಪರಿಣಾಮಗಳ ವಿವರವಾದ ಹಾನಿ ಮೌಲ್ಯಮಾಪನವಿದೆ.',
      ml: 'കാറ്റ്, മഴ, കൊടുങ്കാറ്റ് തിരമാലകൾ എന്നിവയുടെ ആഘാതത്തെക്കുറിച്ചുള്ള വിശദമായ നാശനഷ്ട വിലയിരുത്തൽ IMD റിപ്പോർട്ടിലുണ്ട്.',
      ta: 'காற்று, மழை, புயல் அலைகளின் தாக்கம் குறித்த விரிவான சேத மதிப்பீட்டை IMD அறிக்கை வழங்குகிறது.',
      te: 'గాలి, వర్షం, తుఫాను అలల ప్రభావాలపై IMD నివేదికలో వివరమైన నష్టం అంచనా ఉంది.',
    },
    sourceUrl:
      'https://rsmcnewdelhi.imd.gov.in/download.php?path=uploads/report/26/26_3c837f_amphan%20with%20damage.pdf',
  },
  {
    id: 'nisarga-2020',
    name: 'Nisarga',
    year: 2020,
    startDate: '2020-06-01',
    endDate: '2020-06-04',
    states: ['Maharashtra'],
    basin: 'Arabian Sea',
    landfall: 'South of Alibag',
    landfallState: 'Maharashtra',
    category: 'Severe Cyclonic Storm',
    maxWindSpeed: '110-120 km/h at landfall',
    summary: {
      en: 'Severe Cyclonic Storm Nisarga crossed the Maharashtra coast just south of Alibag on 3 June 2020.',
      hi: 'गंभीर चक्रवाती तूफान निसर्ग ने 3 जून 2020 को अलीबाग के दक्षिण में महाराष्ट्र तट पार किया।',
      kn: 'ತೀವ್ರ ಚಂಡಮಾರುತ ನಿಸರ್ಗ 2020ರ ಜೂನ್ 3ರಂದು ಅಲಿಬಾಗ್‌ನ ದಕ್ಷಿಣಕ್ಕೆ ಮಹಾರಾಷ್ಟ್ರ ಕರಾವಳಿಯನ್ನು ದಾಟಿತು.',
      ml: 'ശക്തമായ ചുഴലിക്കാറ്റായ നിസർഗ 2020 ജൂൺ 3-ന് അലിബാഗിന് തെക്ക് മഹാരാഷ്ട്ര തീരം കടന്നു.',
      ta: 'கடுமையான புயலான நிசர்கா 2020 ஜூன் 3 அன்று அலிபாக்கிற்கு தெற்கே மகாராஷ்டிரக் கரையைக் கடந்தது.',
      te: 'తీవ్రమైన తుఫాను నిసర్గ 2020 జూన్ 3న అలీబాగ్‌కు దక్షిణంగా మహారాష్ట్ర తీరాన్ని దాటింది.',
    },
    impacts: {
      en: 'The IMD report describes impacts in coastal Raigad and Ratnagiri, including damage to homes and fishing activity.',
      hi: 'IMD रिपोर्ट में तटीय रायगढ़ और रत्नागिरी में घरों तथा मछली पकड़ने की गतिविधियों को हुई क्षति का वर्णन है।',
      kn: 'ಕರಾವಳಿ ರಾಯಗಢ ಮತ್ತು ರತ್ನಗಿರಿಯಲ್ಲಿ ಮನೆಗಳು ಹಾಗೂ ಮೀನುಗಾರಿಕಾ ಚಟುವಟಿಕೆಗಳಿಗೆ ಆದ ಹಾನಿಯನ್ನು IMD ವರದಿ ವಿವರಿಸುತ್ತದೆ.',
      ml: 'തീരദേശ റായ്ഗഡ്, രത്നഗിരി ജില്ലകളിലെ വീടുകൾക്കും മത്സ്യബന്ധന പ്രവർത്തനങ്ങൾക്കും ഉണ്ടായ നാശം IMD റിപ്പോർട്ട് വിവരിക്കുന്നു.',
      ta: 'கடலோர ராய்கட், ரத்னகிரி பகுதிகளில் வீடுகள் மற்றும் மீன்பிடித் தொழிலுக்கு ஏற்பட்ட சேதத்தை IMD அறிக்கை விவரிக்கிறது.',
      te: 'తీర ప్రాంత రాయ్‌గఢ్, రత్నగిరిలో ఇళ్లు, చేపల వేట కార్యకలాపాలకు జరిగిన నష్టాన్ని IMD నివేదిక వివరిస్తుంది.',
    },
    sourceUrl:
      'https://rsmcnewdelhi.imd.gov.in/download.php?path=uploads/report/26/26_f84c76_nisarga.pdf',
  },
  {
    id: 'tauktae-2021',
    name: 'Tauktae',
    year: 2021,
    startDate: '2021-05-14',
    endDate: '2021-05-19',
    states: ['Kerala', 'Karnataka', 'Goa', 'Maharashtra', 'Gujarat'],
    basin: 'Arabian Sea',
    landfall: 'Near Diu',
    landfallState: 'Gujarat',
    category: 'Extremely Severe Cyclonic Storm',
    maxWindSpeed: '160-170 km/h at landfall',
    summary: {
      en: 'Extremely Severe Cyclonic Storm Tauktae tracked along India’s west coast and crossed Gujarat near Diu on 17 May 2021.',
      hi: 'अत्यंत गंभीर चक्रवाती तूफान ताउते भारत के पश्चिमी तट के साथ आगे बढ़ा और 17 मई 2021 को दीव के पास गुजरात तट पार किया।',
      kn: 'ಅತ್ಯಂತ ತೀವ್ರ ಚಂಡಮಾರುತ ತೌಕ್ತೆ ಭಾರತದ ಪಶ್ಚಿಮ ಕರಾವಳಿಯುದ್ದಕ್ಕೂ ಸಾಗಿತು ಮತ್ತು 2021ರ ಮೇ 17ರಂದು ದಿಯು ಸಮೀಪ ಗುಜರಾತ್ ತೀರವನ್ನು ದಾಟಿತು.',
      ml: 'അതിതീവ്ര ചുഴലിക്കാറ്റായ ടൗട്ടെ ഇന്ത്യയുടെ പടിഞ്ഞാറൻ തീരത്തോട് ചേർന്ന് നീങ്ങി 2021 മേയ് 17-ന് ദിയുവിന് സമീപം ഗുജറാത്ത് തീരം കടന്നു.',
      ta: 'மிகக் கடுமையான புயலான டவ்தே இந்தியாவின் மேற்குக் கரையோரமாக நகர்ந்து 2021 மே 17 அன்று டையூ அருகே குஜராத் கரையைக் கடந்தது.',
      te: 'అత్యంత తీవ్రమైన తుఫాను టౌటే భారత పశ్చిమ తీరానికి సమాంతరంగా కదిలి 2021 మే 17న డయ్యూ సమీపంలో గుజరాత్ తీరాన్ని దాటింది.',
    },
    impacts: {
      en: 'IMD described adverse weather and damage across west-coast states and Union Territories as the storm moved parallel to the coast.',
      hi: 'तट के समानांतर तूफान के बढ़ने पर IMD ने पश्चिमी तटीय राज्यों और केंद्रशासित प्रदेशों में खराब मौसम और क्षति दर्ज की।',
      kn: 'ಚಂಡಮಾರುತವು ಕರಾವಳಿಗೆ ಸಮಾನಾಂತರವಾಗಿ ಚಲಿಸಿದಾಗ ಪಶ್ಚಿಮ ಕರಾವಳಿ ರಾಜ್ಯಗಳು ಮತ್ತು ಕೇಂದ್ರಾಡಳಿತ ಪ್ರದೇಶಗಳಲ್ಲಿ ಪ್ರತಿಕೂಲ ಹವಾಮಾನ ಹಾಗೂ ಹಾನಿ ಉಂಟಾಯಿತೆಂದು IMD ತಿಳಿಸಿದೆ.',
      ml: 'തീരത്തിന് സമാന്തരമായി നീങ്ങിയപ്പോൾ പടിഞ്ഞാറൻ തീരദേശ സംസ്ഥാനങ്ങളിലും കേന്ദ്രഭരണ പ്രദേശങ്ങളിലും പ്രതികൂല കാലാവസ്ഥയും നാശനഷ്ടവും ഉണ്ടായതായി IMD രേഖപ്പെടുത്തി.',
      ta: 'கரைக்கு இணையாக புயல் நகர்ந்தபோது மேற்கு கடலோர மாநிலங்கள் மற்றும் யூனியன் பிரதேசங்களில் மோசமான வானிலை, சேதம் ஏற்பட்டதாக IMD தெரிவித்தது.',
      te: 'తీరానికి సమాంతరంగా తుఫాను కదిలినప్పుడు పశ్చిమ తీర రాష్ట్రాలు, కేంద్రపాలిత ప్రాంతాల్లో ప్రతికూల వాతావరణం, నష్టం నమోదైనట్లు IMD తెలిపింది.',
    },
    sourceUrl:
      'https://rsmcnewdelhi.imd.gov.in/download.php?path=uploads/report/26/26_e0cc1a_Preliminary%20Report%20on%20ESCS%20TAUKTAE-19july.pdf',
  },
];

export interface CycloneHistoryFilters {
  search: string;
  year: string;
  state: string;
  basin: string;
}

export function filterCycloneHistory(
  records: CycloneHistoryRecord[],
  filters: CycloneHistoryFilters,
): CycloneHistoryRecord[] {
  const search = filters.search.trim().toLocaleLowerCase();

  return records.filter((record) => {
    const matchesSearch =
      !search ||
      [
        record.name,
        String(record.year),
        record.landfall,
        record.landfallState,
        ...record.states,
      ]
        .join(' ')
        .toLocaleLowerCase()
        .includes(search);

    return (
      matchesSearch &&
      (!filters.year || String(record.year) === filters.year) &&
      (!filters.state || record.states.includes(filters.state)) &&
      (!filters.basin || record.basin === filters.basin)
    );
  });
}
