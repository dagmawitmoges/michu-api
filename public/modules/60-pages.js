// Help, Privacy and Terms pages.
(() => {
  const { esc } = Michu;
  const wrap = (title, body) => { document.title = `${title} · Michu`; Michu.app.innerHTML = `<article class="legal"><h1>${title}</h1>${body}</article>`; };
  const email = () => (Michu.meta.contactEmail ? `<a href="mailto:${esc(Michu.meta.contactEmail)}">${esc(Michu.meta.contactEmail)}</a>` : 'the Michu team');
  Michu.hooks.nav.push(() => '<a href="#/help" class="navlink">Help</a>');
  Michu.routes.push(
    { re: /^\/help$/, render: () => wrap('Help', `
      <h2>I am looking for a place to stay</h2><p>Search a town, add your dates and number of guests. Stays marked as managed by their owner take booking requests here. For the others, use the phone, website or email on the listing. We never take payment: you pay the property directly.</p>
      <h2>I did not get a reply</h2><p>Open your request from <a href="#/trips">My trips</a> to see its status. If the owner has not answered, call them directly.</p>
      <h2>I own a property</h2><p><a href="#/host">List it or claim an existing listing</a>. Michu checks every new listing and every claim before it goes live.</p>
      <h2>Privacy and terms</h2><p><a href="#/privacy">Privacy</a> · <a href="#/terms">Terms</a></p>
      <h2>Something is wrong on a listing</h2><p>Contact ${email()} with the listing name and what is wrong.</p>`) },
    { re: /^\/privacy$/, render: () => wrap('Privacy', `
      <p>Michu collects only what is needed to pass a booking request to a property.</p>
      <h2>What we keep</h2><p>For a booking request: your name, phone, dates, number of guests and optional message. For owners with an account: name, email, phone and a password (stored only as a one-way hash, never readable by anyone), plus property details and photos. Guests are never shown to anyone except the property they wrote to.</p>
      <h2>Proof of ownership</h2><p>To get a Verified badge, owners send their business licence number and a scan of the licence. Only the Michu admin can see the scan, and it is deleted as soon as it has been checked; only the licence number is kept. We ask for no ID card or bank details.</p>
      <h2>What we do not do</h2><p>We do not sell data or show ads. The only cookie is the sign-in cookie for owners and the admin; there are no tracking cookies. Your saved stays and trips are kept in your own browser.</p>
      <h2>Your choices</h2><p>Owners can delete their account and listings at any time on the Account page. For a booking request or anything else, contact ${email()}.</p>
      <p class="sub small">Listing data comes from OpenStreetMap contributors (ODbL). Area photos are from Wikimedia Commons under their own licences, credited where shown.</p>`) },
    { re: /^\/terms$/, render: () => wrap('Terms', `
      <p>Michu is a directory and request service, not a hotel or a booking agent.</p>
      <h2>Bookings</h2><p>A request is not a confirmed booking. The property decides, sets the final price and takes payment. Michu is not a party to that agreement.</p>
      <h2>Listings</h2><p>Details come from public map data and from owners. They can be out of date; check with the property. Owners must only upload photos they own or have permission to use.</p>
      <h2>Reviews</h2><p>Only guests with an accepted stay can review, from their check-out day.</p>
      <h2>Contact</h2><p>${email()}</p>`) },
  );
})();
