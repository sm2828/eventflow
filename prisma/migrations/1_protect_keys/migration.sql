-- Run once, before starting the new writers. Existing installations stored
-- raw bearer tokens in both of these columns. Never print them during upgrade.
BEGIN;
UPDATE "events"
SET "apiKeyId" = 'sha256:' || encode(sha256(convert_to("apiKeyId", 'UTF8')), 'hex')
WHERE "apiKeyId" IS NOT NULL;

UPDATE "api_keys"
SET "key" = 'sha256:' || encode(sha256(convert_to("key", 'UTF8')), 'hex');
COMMIT;
