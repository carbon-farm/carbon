import { bi } from '../../common/i18n';

// One entry per update. Every update that reaches the live app adds an entry here: when the new
// version starts, every active Administrator gets it as a notification (once; see ReleasesService).
// Write it for an administrator, in English then Telugu, saying what changed and where to see it.
// Keep `id` unique and never change it after release (it is how "already told them" is remembered).
export interface ReleaseNote {
  id: string;
  title: string;
  body: string;
  linkPath?: string;
}

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    id: '2026-11-02-logo-and-case-flow',
    title: bi('Update: new logo, simpler problem report, fuller case details', 'అప్‌డేట్: కొత్త లోగో, సులభమైన సమస్య నివేదిక, పూర్తి కేసు వివరాలు'),
    body: bi(
      'The app is now "Organic Carbon Farming with SPIN" with the new logo. Report a problem no longer asks for a category (new cases start as Unknown Problem) and has a new farming choice, Transitioning to Organic. Members can remove a wrong photo from their case, see how old each crop is on their parcel, and add an optional postal address under Account. Moderators and experts now see all the details the farmer gave. The testers guide, help, FAQs and tour are updated.',
      'యాప్ ఇప్పుడు కొత్త లోగోతో "ఆర్గానిక్ కార్బన్ ఫార్మింగ్ విత్ SPIN". సమస్య నివేదికలో ఇకపై వర్గం అడగదు (కొత్త కేసులు తెలియని సమస్యగా మొదలవుతాయి), కొత్త సాగు ఎంపిక — సేంద్రియ మార్పు దిశగా — ఉంది. సభ్యులు తమ కేసు నుండి తప్పు ఫోటోను తొలగించవచ్చు, స్థలంలో ప్రతి పంట వయస్సు చూడవచ్చు, ఖాతాలో ఐచ్ఛికంగా తపాలా చిరునామా జోడించవచ్చు. మోడరేటర్లు, నిపుణులకు రైతు ఇచ్చిన పూర్తి వివరాలు కనిపిస్తాయి. టెస్టర్ల గైడ్, సహాయం, FAQలు, టూర్ నవీకరించబడ్డాయి.',
    ),
    linkPath: '/admin',
  },
  {
    id: '2026-11-02-audit-fixes',
    title: bi('Update: moderators and experts can set a case category; fixes after review', 'అప్‌డేట్: మోడరేటర్లు, నిపుణులు కేసు వర్గాన్ని సెట్ చేయవచ్చు; సమీక్ష తర్వాత సవరణలు'),
    body: bi(
      'Moderators (and the assigned expert) can now set the category of a case, because new cases start as Unknown Problem. When a farmer removes a photo, the assigned expert is notified. Crop age is counted as of the day the problem was reported. Administrators can now see each member postal address under Members. Several smaller fixes to the new case form and photo removal.',
      'కొత్త కేసులు తెలియని సమస్యగా మొదలవుతాయి కాబట్టి మోడరేటర్లు (మరియు కేటాయించిన నిపుణుడు) ఇప్పుడు కేసు వర్గాన్ని సెట్ చేయవచ్చు. రైతు ఫోటోను తొలగిస్తే కేటాయించిన నిపుణుడికి తెలియజేయబడుతుంది. పంట వయస్సు సమస్యను నివేదించిన రోజు నాటికి లెక్కించబడుతుంది. అడ్మినిస్ట్రేటర్లు ఇప్పుడు సభ్యుల పేజీలో ప్రతి సభ్యుని తపాలా చిరునామా చూడవచ్చు. కొత్త కేసు ఫారం, ఫోటో తొలగింపులో మరికొన్ని చిన్న సవరణలు.',
    ),
    linkPath: '/admin/members',
  },
  {
    id: '2026-11-02-water-and-pest-shop',
    title: bi('Update: more water choices, and Pest Control and Mother Cultures in the shop', 'అప్‌డేట్: నీటి ఎంపికలు పెరిగాయి; షాప్‌లో చీడపీడల నివారణ, మదర్ కల్చర్లు'),
    body: bi(
      'Report a problem now offers Sprinkler and Rain hose under "How does your field get water?". The shop has two new groups under Farm Inputs: Pest Control (Solar Light Traps, Sticky Traps, Pheromone Traps & Lures) and Mother Cultures. Add products to them under Marketplace, and rename or reorder them under Taxonomy, Product categories. Help, FAQs and the testers guide are updated.',
      'సమస్య నివేదికలో "మీ పొలానికి నీరు ఎలా అందుతుంది?" కింద ఇప్పుడు స్ప్రింక్లర్, రెయిన్ హోస్ ఎంపికలు ఉన్నాయి. షాప్‌లో వ్యవసాయ ఇన్‌పుట్ల కింద రెండు కొత్త విభాగాలు: చీడపీడల నివారణ (సోలార్ లైట్ ట్రాప్స్, జిగురు ట్రాప్స్, ఫెరోమోన్ ట్రాప్స్ & ల్యూర్స్) మరియు మదర్ కల్చర్లు. వీటిలో ఉత్పత్తులను మార్కెట్‌ప్లేస్‌లో జోడించండి; పేరు మార్చడానికి లేదా క్రమం మార్చడానికి వర్గీకరణ, ఉత్పత్తి వర్గాలు చూడండి. సహాయం, FAQలు, టెస్టర్ల గైడ్ నవీకరించబడ్డాయి.',
    ),
    linkPath: '/marketplace',
  },
  {
    id: '2026-11-28-crop-details-and-wording',
    title: bi('Update: crop variety and planting date on parcels; wording changes', 'అప్‌డేట్: స్థలాల్లో పంట రకం, నాటిన తేదీ; పదాల మార్పులు'),
    body: bi(
      'On each parcel, farmers can now add (optionally) the seed or plant variety of a crop, and either the age of a planted crop or the date they plan to plant. Moderators and experts see this on the case. The "HARIHARAA Group" mark is removed from the title bar, home page and order receipt. "What our customers say" is now "What our farmers say", and the Telugu wording for soil test and for saving a parcel has changed. Help, FAQs, the tour and the testers guide are updated.',
      'ప్రతి స్థలంలో రైతులు ఇప్పుడు (ఐచ్ఛికంగా) పంట విత్తన లేదా మొక్క రకం, అలాగే పెట్టిన పంట వయస్సు లేదా పంట పెట్టాలనుకుంటున్న తేదీ జోడించవచ్చు. మోడరేటర్లు, నిపుణులకు ఇది కేసులో కనిపిస్తుంది. శీర్షిక పట్టీ, హోమ్ పేజీ, ఆర్డర్ రసీదు నుండి "హరిహర గ్రూప్" గుర్తు తొలగించబడింది. "మా కస్టమర్లు ఏమంటున్నారు" ఇప్పుడు "మా రైతులు ఏమంటున్నారు"; మట్టి పరీక్ష, స్థలం సమాచారం భద్రపరచడం పదాలు మారాయి. సహాయం, FAQలు, టూర్, టెస్టర్ల గైడ్ నవీకరించబడ్డాయి.',
    ),
    linkPath: '/admin',
  },
  {
    id: '2026-12-14-practice-done-and-tester-rows',
    title: bi('Update: "I have done this" on answered cases, speak your answer, new soil and farming choices', 'అప్‌డేట్: సమాధానం వచ్చిన కేసులో "నేను ఇది చేశాను", సమాధానం మాట్లాడవచ్చు, కొత్త నేల, సాగు ఎంపికలు'),
    body: bi(
      'On an answered case the farmer can now tell the expert what they did and add new photos; the expert is notified and it appears in the case history. Experts can speak their answer instead of typing. Report a problem has three new soil types (Sandy, Cheruvu mati / Alluvial, Pond soil), and "Transitioning to Organic" is now "Transforming to OCF Organic from Chemical / Natural / Organic". The locked-feature button now reads "Unlock by paying the membership fee", and the payment page explains the UTR reference number and warns never to share an OTP or UPI PIN. Help, FAQs, the tour and the testers guide are updated.',
      'సమాధానం వచ్చిన కేసులో రైతు తాను ఏమి చేశారో నిపుణుడికి చెప్పి కొత్త ఫోటోలు జోడించవచ్చు; నిపుణుడికి నోటిఫికేషన్ వెళ్తుంది, కేసు చరిత్రలో కనిపిస్తుంది. నిపుణులు టైప్ చేయకుండా సమాధానాన్ని మాట్లాడవచ్చు. సమస్య నివేదికలో మూడు కొత్త నేల రకాలు (ఇసుక నేల, చెరువు మట్టి / ఒండ్రు నేల, చెరువు నేల) ఉన్నాయి; "సేంద్రియ మార్పు దిశగా" ఇప్పుడు "రసాయనిక / ప్రకృతి / సేంద్రియ నుండి OCF సేంద్రియానికి మారుతున్నాను". లాక్ అయిన సౌకర్యాల బటన్ ఇప్పుడు "సభ్యత్వ రుసుము చెల్లించి అన్‌లాక్ చేయండి" అని ఉంది; చెల్లింపు పేజీ UTR రిఫరెన్స్ నంబర్‌ను వివరిస్తుంది, OTP లేదా UPI PIN ఎవరికీ చెప్పవద్దని హెచ్చరిస్తుంది. సహాయం, FAQలు, టూర్, టెస్టర్ల గైడ్ నవీకరించబడ్డాయి.',
    ),
    linkPath: '/admin',
  },
  {
    id: '2026-12-15-booking-voice-opening',
    title: bi('Update: GLT booking form, expert voice messages and farmer contact, opening animation', 'అప్‌డేట్: GLT బుకింగ్ ఫారం, నిపుణుల వాయిస్ సందేశాలు, రైతు సంప్రదింపు వివరాలు, ప్రారంభ యానిమేషన్'),
    body: bi(
      'A product can now be marked "Booking product" (Shop → Products → open it): members then fill a crop form (name, age, variety, extent, photos — or "no crop yet, planning") and you see every request in Shop → Booking requests. Experts see the farmer name, ID and a tap-to-call number on the case, can record a voice message for the farmer (the farmer hears it in the case history), and can speak the question box as well as the answer. The first time someone opens the app on a device a short Sri Matre Namaha opening plays, with a Skip button. Also: "Customer story" is now "Farmer story", the subscription button reads "Unlock my fee paid subscription by paying the fee" with an optional team code (OTP) box, and a wrong login now says to create an account.',
      'ఒక ఉత్పత్తిని "బుకింగ్ ఉత్పత్తి"గా గుర్తించవచ్చు (షాప్ → ఉత్పత్తులు → తెరవండి): అప్పుడు సభ్యులు పంట ఫారం (పేరు, వయసు, రకం, విస్తీర్ణం, ఫోటోలు — లేదా "ఇంకా పంట లేదు, ప్రణాళిక") నింపుతారు; అన్ని అభ్యర్థనలు షాప్ → బుకింగ్ అభ్యర్థనలలో కనిపిస్తాయి. నిపుణులు కేసులో రైతు పేరు, ID, నొక్కి ఫోన్ చేసే నంబర్ చూస్తారు, రైతు కోసం వాయిస్ సందేశం రికార్డ్ చేయవచ్చు (రైతు కేసు చరిత్రలో వింటారు), ప్రశ్న పెట్టెను కూడా మాట్లాడి నింపవచ్చు. ఒక పరికరంలో యాప్‌ను మొదటిసారి తెరిచినప్పుడు శ్రీ మాత్రే నమః ప్రారంభ యానిమేషన్ వస్తుంది, దాటవేయి బటన్‌తో. అలాగే: "కస్టమర్ కథ" ఇప్పుడు "రైతు కథ", సభ్యత్వ బటన్ "ఫీజు చెల్లించి నా సభ్యత్వాన్ని అన్‌లాక్ చేయండి" అని ఉంటుంది, ఐచ్ఛిక బృంద కోడ్ (OTP) పెట్టె ఉంది, తప్పు లాగిన్ ఇప్పుడు ఖాతా సృష్టించమని చెబుతుంది.',
    ),
    linkPath: '/admin/bookings',
  },
  {
    id: '2026-12-17-glt-at-checkout-no-category',
    title: bi('Update: GLT crop details at checkout, farmer details for moderators, category field removed', 'అప్‌డేట్: చెక్‌అవుట్‌లో GLT పంట వివరాలు, మోడరేటర్లకు రైతు వివరాలు, వర్గం ఫీల్డ్ తొలగింపు'),
    body: bi(
      'A booking product such as GLT now goes into the cart like any product; at checkout the member fills the crop details (name, age, variety, extent, photos — or "no crop yet, planning") and the order cannot be placed without them. Shop → Booking requests now shows the order number of each request. The moderator queue and the expert\'s case list show the farmer name, ID and a tap-to-call number, and the queue has a search box. The Category choice is removed from the moderator queue, the expert case page, the farmer\'s case list and the case details (the case still keeps its internal category).',
      'GLT వంటి బుకింగ్ ఉత్పత్తి ఇప్పుడు ఇతర ఉత్పత్తుల్లాగే కార్ట్‌లోకి వెళ్తుంది; చెక్‌అవుట్‌లో సభ్యులు పంట వివరాలు (పేరు, వయసు, రకం, విస్తీర్ణం, ఫోటోలు — లేదా "ఇంకా పంట లేదు, ప్రణాళిక") నింపాలి, అవి లేకుండా ఆర్డర్ చేయలేరు. షాప్ → బుకింగ్ అభ్యర్థనలలో ప్రతి అభ్యర్థన ఆర్డర్ నంబర్ ఇప్పుడు కనిపిస్తుంది. మోడరేటర్ క్యూ, నిపుణుల కేసు జాబితాలో రైతు పేరు, ID, నొక్కి ఫోన్ చేసే నంబర్ కనిపిస్తాయి, క్యూలో వెతుకు పెట్టె ఉంది. వర్గం ఎంపిక మోడరేటర్ క్యూ, నిపుణుల కేసు పేజీ, రైతు కేసు జాబితా, కేసు వివరాల నుండి తొలగించబడింది (కేసు అంతర్గత వర్గాన్ని ఉంచుకుంటుంది).',
    ),
    linkPath: '/admin/bookings',
  },
  {
    id: '2026-12-18-ten-digit-mobile-and-address-at-payment',
    title: bi('Update: mobile numbers are exactly 10 digits; postal address asked at the first payment', 'అప్‌డేట్: మొబైల్ నంబర్లు సరిగ్గా 10 అంకెలు; మొదటి చెల్లింపులో తపాలా చిరునామా అడుగుతాము'),
    body: bi(
      'Mobile number boxes (log in, create account, forgot password, new staff account) now take exactly 10 digits; +91 or a leading 0 is removed automatically and longer numbers are refused. Existing accounts keep working however their number was saved. A member who has not paid yet and has no postal address is now asked for it above the payment box (optional; it can also be added from the profile page). Aadhaar numbers are still not collected: that needs encryption and a legal basis first.',
      'మొబైల్ నంబర్ పెట్టెలు (లాగిన్, ఖాతా సృష్టి, పాస్‌వర్డ్ మర్చిపోయారా, కొత్త సిబ్బంది ఖాతా) ఇప్పుడు సరిగ్గా 10 అంకెలు మాత్రమే తీసుకుంటాయి; +91 లేదా మొదటి 0 ఆటోమేటిక్‌గా తొలగిపోతుంది, ఎక్కువ అంకెలు ఉన్న నంబర్లు తిరస్కరించబడతాయి. ఇప్పటికే ఉన్న ఖాతాలు నంబర్ ఎలా సేవ్ అయినా పని చేస్తాయి. ఇంకా చెల్లించని, తపాలా చిరునామా లేని సభ్యులను చెల్లింపు పెట్టె పైన దాన్ని అడుగుతాము (ఐచ్ఛికం; ప్రొఫైల్ పేజీలో కూడా జోడించవచ్చు). ఆధార్ నంబర్లు ఇంకా సేకరించము: దానికి ముందు ఎన్‌క్రిప్షన్, చట్టపరమైన ఆధారం కావాలి.',
    ),
    linkPath: '/admin/members',
  },
  {
    id: '2026-12-19-front-page-caution-address-nudge',
    title: bi('Update: new front page wording, fee caution, and address reminder for members', 'అప్‌డేట్: కొత్త మొదటి పేజీ వాక్యాలు, ఫీజు గమనిక, సభ్యులకు చిరునామా గుర్తింపు'),
    body: bi(
      'The front page no longer has "Browse the shop". Under Log in it says to log in if you are already an OCF member; under Create an account it says to create an account to become a member. A Caution explains that the fee paid to OCF is only for complete farming training from Kranthi garu; the box must be ticked before Create an account works (also on the Create account form). Members who have no postal address saved now see a reminder with the address box at the top of their dashboard.',
      'మొదటి పేజీలో ఇక "షాప్ చూడండి" లేదు. లాగిన్ కింద OCFలో ఇప్పటికే సభ్యులైతే లాగిన్ అవ్వమని, ఖాతా సృష్టించండి కింద సభ్యత్వం కోసం ఖాతా సృష్టించమని ఉంటుంది. OCFకి చెల్లించే ఫీజు కేవలం క్రాంతి గారి నుండి పూర్తి వ్యవసాయ శిక్షణ కోసమేనని గమనిక వివరిస్తుంది; ఖాతా సృష్టించండి పనిచేయాలంటే ఆ పెట్టెను టిక్ చేయాలి (ఖాతా సృష్టి ఫారమ్‌లో కూడా). తపాలా చిరునామా సేవ్ చేయని సభ్యులకు ఇప్పుడు వారి డాష్‌బోర్డ్ పైభాగంలో రిమైండర్‌తో చిరునామా పెట్టె కనిపిస్తుంది.',
    ),
    linkPath: '/admin/members',
  },
  {
    id: '2026-12-22-front-page-parcel-icons-voice-question',
    title: bi('Update: simpler front page, parcel icons, voice questions from experts', 'అప్‌డేట్: సరళమైన మొదటి పేజీ, పొలం ఐకాన్లు, నిపుణుల వాయిస్ ప్రశ్నలు'),
    body: bi(
      'The front page no longer shows the three feature boxes or the Caution tick box; the Caution stays on the Create account form, before the verification code. Farm parcels on the dashboard are now small icon tiles with soil tests folded away. An expert can now ask the farmer a question by voice message. The opening animation shows OM. The "Code from our team (OTP)" box is removed from the payment form.',
      'మొదటి పేజీలో మూడు ఫీచర్ పెట్టెలు, గమనిక టిక్ బాక్స్ ఇక లేవు; గమనిక ఖాతా సృష్టి ఫారమ్‌లో, ధృవీకరణ కోడ్‌కు ముందు ఉంటుంది. డాష్‌బోర్డ్‌లో పొలాలు ఇప్పుడు చిన్న ఐకాన్ పెట్టెలుగా కనిపిస్తాయి; మట్టి పరీక్షలు మడిచి ఉంటాయి. నిపుణుడు ఇప్పుడు వాయిస్ సందేశంతో రైతును ప్రశ్న అడగవచ్చు. ప్రారంభ యానిమేషన్‌లో ఓం కనిపిస్తుంది. చెల్లింపు ఫారమ్ నుండి "మా బృందం కోడ్ (OTP)" పెట్టె తొలగించబడింది.',
    ),
    linkPath: '/admin/members',
  },
];
