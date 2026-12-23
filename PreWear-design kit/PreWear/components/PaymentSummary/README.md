# PaymentSummary
The deposit step: what is reserved, what is paid now, what is paid later, and the refund promise.

**Consumer provides:** design name, colour, size or “Custom measurements”, designer name and city, full price, deposit percentage and amount, balance, and whether Paystack is in test mode.

**Rules**
- Amounts in naira with commas, no kobo; deposit row bold (`h4`); the pay button repeats the exact amount.
- The refund promise sits above the button in an info alert, in plain words, every time.
- “Secured by Paystack” line under the button with a lock icon; never imply PreWear holds card data.
- Show `Test mode` badge whenever test keys are in use.
- Payment and privacy copy is never playful.
