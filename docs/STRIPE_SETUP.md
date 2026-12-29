# Stripe setup (owner steps)
1. Create a Stripe account; stay in TEST mode first.
2. Create Products/Prices for Pro and Team (monthly/annual; Team per-seat).
3. In Vercel env set STRIPE_SECRET_KEY (test), STRIPE_PRICE_* IDs, REPOLENS_PRICE_* display text,
   NEXT_PUBLIC_APP_URL=https://repolens-gray-chi.vercel.app.
4. Add webhook endpoint https://repolens-gray-chi.vercel.app/api/webhooks/stripe with events:
   checkout.session.completed, customer.subscription.*, invoice.* ; set STRIPE_WEBHOOK_SECRET.
5. Test with Stripe test card 4242..., verify plan activates only after webhook, then switch to live keys.
