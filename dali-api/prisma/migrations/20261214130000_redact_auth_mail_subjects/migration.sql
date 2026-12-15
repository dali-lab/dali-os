-- Older sign-in, contact-email and booking code mail ended its subject with the code.
UPDATE "OutboundMessage"
SET "subject" = regexp_replace("subject", ':\s*\S+\s*$', '')
WHERE "eventType" IN ('auth.email_otp', 'account.contact_email_code', 'booking.code')
  AND "subject" ~ ':\s*\S+\s*$';
