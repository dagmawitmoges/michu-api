# Payments

Michu never holds guest money. A guest pays through a licensed payment service; the booking is marked paid only after the service confirms.

## Modes (chosen by environment variables)

| Setting | Result |
|---|---|
| nothing set | **Test mode.** A fake checkout page. No real money. The pay box shows "Test mode: no real money". |
| `CHAPA_SECRET_KEY=CHASECK_TEST-...` | Chapa **sandbox**: real checkout page, fake money. |
| `CHAPA_SECRET_KEY=CHASECK-...` | Chapa **live**: real money (Telebirr, CBE Birr, Awash Birr, cards). |
| `MICHU_PAY_PROVIDER=off` | Payments switched off; guests contact the property. |

Other variables: `CHAPA_WEBHOOK_SECRET` (Chapa dashboard, webhook secret), `MICHU_PUBLIC_URL` (e.g. `https://michu-api.onrender.com`, used for the return and webhook addresses), `MICHU_COMMISSION_PCT` (default 0, recorded on each payment, no payout is sent yet).
Set secrets in Render's Environment tab. Never put them in the code or in chat.

## Flow
Guest sends request → owner accepts → guest sees "3 nights × price = total" and presses Pay now → provider checkout → provider confirms → request shows **Paid** and the owner sees it in the inbox.

Safety rules in the code: the total is calculated on the server from the owner's price; a webhook is only believed after its signature checks out **and** Chapa's verify call says the full amount was paid; the fake checkout is closed whenever Chapa is on.

## Cancellation
Cancel at least 48 hours before check-in: full refund (sent through Chapa; if that fails the payment shows "refund pending" for a manual refund). Later: no refund. Change `CANCEL_FULL_REFUND_HOURS` in `lib/features/35-payments.js`.

## Not done yet
Paying owners out (needs Chapa split payments or a company agreement), receipts by email, Chapa live-mode check with a real account, the signature header format confirmed against a real Chapa webhook.

## Demo mode and testers
`MICHU_DEMO=1` adds a shared demo owner and three stays marked "(test listing)", so testers can run request, accept and pay without registering. The sign-in is shown on the Try Michu page (`#/test`). Demo accounts cannot change their password. Admin: `#/feedback-admin` shows tester feedback and has a button that wipes the demo requests and payments. Turn it off before real hotels go live (remove the variable).
