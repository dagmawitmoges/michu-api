// Quality: hide listings that are almost certainly someone's private home, not a place guests can stay.
// A place is kept if its owner manages it, or it has a phone, website, email, photo or star rating.
// Rule is deliberately narrow: only names like "My home", "Aunt home", "Block 73 condominium" with no way to reach them.
const HOME_NAME = [
  /\b(my|our|aunt|uncle|family|sweet|sima'?s|dave'?s)\s+(home|house)\b/i,
  /^(home|house|flat|apartment|condominium|condo|building|villa|room|residence)s?$/i,
  /\bcondominium\b|\bcondo\b|ኮንዶሚኒየም/i,
  /\b(block|house)\s*(no\.?\s*)?\d+\b/i,
  /^[\p{L}'. -]{2,40}\s+(home|house)$/iu,
];
const BUSINESS = /\b(guest|hotel|lodge|inn|resort|hostel|pension|motel|suites?|apartments?|palace|international|camp|tukul|homestay)\b/i;
module.exports = (ctx) => {
  const isHome = (p) => !p.owner && !p.photos.length && !p.phone && !p.website && !p.email && !p.stars &&
    p.type !== 'Hotel' && !BUSINESS.test(p.title) && HOME_NAME.some((re) => re.test(p.title.trim()));
  ctx.placeHooks.push((list) => {
    const keep = list.filter((p) => !isHome(p));
    ctx.hiddenHomes = list.length - keep.length;
    return keep;
  });
};
