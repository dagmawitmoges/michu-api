// English / Amharic switch. First version: common labels are translated; names of places stay as they are.
// The Amharic here was written by Michu's assistant and needs a native speaker to review it.
(() => {
  const LANG_KEY = 'michu.lang';
  const lang = () => { try { return localStorage.getItem(LANG_KEY) || 'en'; } catch { return 'en'; } };
  Michu.hooks.nav.push(() => `<button type="button" class="linkbtn" id="langBtn" aria-label="Language">${lang() === 'am' ? '🌐 English' : '🌐 አማርኛ'}</button>`);
  document.addEventListener('click', (e) => { if (e.target.id === 'langBtn') { localStorage.setItem(LANG_KEY, lang() === 'am' ? 'en' : 'am'); location.reload(); } });
  if (lang() !== 'am') return;
  document.documentElement.lang = 'am';
  const T = {
    'Where': 'የት', 'Check in': 'መግቢያ ቀን', 'Check out': 'መውጫ ቀን', 'Guests': 'እንግዶች', 'My trips': 'ጉዞዎቼ', 'List your property': 'ንብረትዎን ያስመዝግቡ', 'Help': 'እርዳታ',
    '♥ Saved': '♥ የተቀመጡ', 'Find a place to stay in Ethiopia': 'በኢትዮጵያ የሚያርፉበት ቦታ ያግኙ', 'Popular right now:': 'አሁን ተወዳጅ:', 'Featured stays': 'ተመራጭ ማረፊያዎች',
    'Popular destinations': 'ተወዳጅ መዳረሻዎች', 'Contact the property': 'ንብረቱን ያግኙ', 'Facilities': 'አገልግሎቶች', 'Location': 'አካባቢ', 'Request to book': 'ቦታ ለመያዝ ጥያቄ',
    'Send request': 'ጥያቄ ላክ', 'Your name': 'ስምዎ', 'Phone': 'ስልክ', 'Message': 'መልዕክት', 'optional': 'አማራጭ', 'Hotel': 'ሆቴል', 'Guest house': 'የእንግዳ ማረፊያ', 'Apartment': 'አፓርትመንት',
    'Hostel': 'ሆስቴል', 'Motel': 'ሞቴል', 'Chalet': 'ቻሌት', 'Has contact details': 'የእውቂያ መረጃ ያላቸው', 'Has photos': 'ፎቶ ያላቸው', 'Has price': 'ዋጋ ያላቸው', 'Any price': 'ማንኛውም ዋጋ',
    '📍 Near me': '📍 ከእኔ አቅራቢያ', 'Nearest': 'ቅርብ', 'Most complete info': 'በጣም ሙሉ መረጃ', 'Guest rating': 'የእንግዶች ደረጃ', 'Star rating': 'የኮከብ ደረጃ', 'Lowest price': 'ዝቅተኛ ዋጋ',
    '☎ Phone listed': '☎ ስልክ አለው', '✔ Verified': '✔ የተረጋገጠ', 'Report a problem with this listing': 'በዚህ ዝርዝር ላይ ችግር ያሳውቁ', 'Send report': 'ሪፖርት ላክ', '⇄ Compare': '⇄ አወዳድር',
    'Directions ↗': 'አቅጣጫ ↗', 'Open on the map ↗': 'በካርታ ክፈት ↗', 'Share': 'አጋራ', 'Compare stays': 'ማረፊያዎችን አወዳድር', '♡ Save this place': '♡ ይህን ቦታ ያስቀምጡ', 'Reviews': 'ግምገማዎች',
    'Own a hotel or apartment?': 'ሆቴል ወይም አፓርትመንት አለዎት?', 'Privacy': 'ግላዊነት', 'Terms': 'ውሎች', 'Browse all': 'ሁሉንም ይመልከቱ', 'Previous': 'ቀዳሚ', 'Next': 'ቀጣይ',
    'Contact the property ': 'ንብረቱን ያግኙ ', 'Booking': 'ቦታ ማስያዝ', 'Explore by town': 'በከተማ ያስሱ',
  };
  const RX = [[/^(\d[\d,]*) stays?$/, '$1 ማረፊያዎች'], [/^(\d[\d,]*) stays? matching/, '$1 ማረፊያዎች የሚዛመዱ'], [/^Stays in (.+) ›$/, 'በ$1 ያሉ ማረፊያዎች ›'], [/^(Hotel|Guest house|Apartment|Hostel|Motel|Chalet) in (.+)$/, (m, t, c) => `${T[t]} በ${c}`],
    [/ night, estimate$/, ' ለአንድ ሌሊት (ግምት)'], [/ night$/, ' ለአንድ ሌሊት'], [/^📞 Call (.+)$/, '📞 ደውል $1'], [/^💬 WhatsApp$/, '💬 ዋትስአፕ'], [/^📍 ([\d.]+) km away$/, '📍 $1 ኪ.ሜ ርቀት'], [/^(\d+) photos$/, '$1 ፎቶዎች'],
    [/^More stays in (.+)$/, 'በ$1 ተጨማሪ ማረፊያዎች'], [/^Page (\d+) of (\d+)$/, 'ገጽ $1 ከ $2'], [/^(\d[\d,]*) places$/, '$1 ማረፊያዎች'], [/^(\d+) towns$/, '$1 ከተሞች'], [/^Free for hosts to list$/, 'ለአስተናጋጆች ነጻ']];
  const tr = (s) => {
    const t = s.trim(); if (!t) return s;
    if (T[t]) return s.replace(t, T[t]);
    for (const [re, rep] of RX) if (re.test(t)) return s.replace(t, t.replace(re, rep));
    return s;
  };
  const walk = (root) => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentNode && /^(SCRIPT|STYLE|TEXTAREA)$/.test(n.parentNode.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
    for (const n of nodes) { const v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; }
    root.querySelectorAll?.('[placeholder]').forEach((el) => { if (el.placeholder === 'Search destinations') el.placeholder = 'መዳረሻ ይፈልጉ'; });
  };
  let pending;
  const run = () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(() => { obs.disconnect(); walk(document.body); obs.observe(document.body, { childList: true, subtree: true, characterData: true }); }); };
  const obs = new MutationObserver(run);
  run();
})();
