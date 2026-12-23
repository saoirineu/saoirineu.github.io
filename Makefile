PORT ?= 5174
FIREBASE_PROJECT ?= sao-irineu
FIREBASE ?= $(shell which firebase 2>/dev/null || echo npx firebase)

.PHONY: serve up aup firestore-rules storage-rules firebase-rules deploy-functions deploy-backend backup migrate-dry migrate migrate-and-clean mailjet-secrets mailjet-webhooks mail-relay-secret leader-token-secret regenerate-leader-token leader-link test-rules test-functions test

serve:
	npm --prefix frontend run dev -- --host --port $(PORT)

up:
	git add -u && git commit -m "up" && git push

aup:
	git add -A && git commit -m "up" && git push

# Security-rules regression suite (tests/rules). Runs against throwaway
# emulators, never the live project. Rules changes should go through this
# before `make firebase-rules`.
tests/rules/node_modules:
	npm --prefix tests/rules install

test-rules: tests/rules/node_modules
	./tests/rules/run.sh

# The Cloud Functions: the unit tests, then the mail queue and an event registration from
# the form to the confirmation, against a throwaway Firestore emulator with email
# intercepted. Needs a JDK 21+, like test-rules; tests/with-jdk21.sh finds one when the
# JDK on PATH is older.
test-functions:
	npm --prefix functions test
	./tests/with-jdk21.sh $(FIREBASE) emulators:exec --only firestore --project sao-irineu-test "node --test --test-concurrency=1 functions/lib/*.emulator.js"

# Everything that can run without credentials.
test: test-rules test-functions
	npm --prefix frontend test

firestore-rules:
	$(FIREBASE) deploy --only firestore:rules --project $(FIREBASE_PROJECT)

storage-rules:
	$(FIREBASE) deploy --only storage --project $(FIREBASE_PROJECT)

firebase-rules: firestore-rules storage-rules

deploy-backend: firestore-rules storage-rules deploy-functions

# Installs npm dependencies for the scripts directory
# This target runs 'npm install' in the scripts folder, creating/updating node_modules
# Useful for setting up project dependencies before running scripts
scripts/node_modules:
	npm --prefix scripts install

backup: scripts/node_modules
	node scripts/backup.js

# Pushes the Mailjet credentials, and the token its webhooks present, from the gitignored local file.
mailjet-secrets:
	@unset MAILJET_API_KEY MAILJET_SECRET_KEY MAILJET_WEBHOOK_TOKEN && set -a && . docs/credentials/mailjet.env && set +a && \
	: "$${MAILJET_API_KEY:?Set MAILJET_API_KEY in docs/credentials/mailjet.env}" \
	  "$${MAILJET_SECRET_KEY:?Set MAILJET_SECRET_KEY in docs/credentials/mailjet.env}" \
	  "$${MAILJET_WEBHOOK_TOKEN:?Set MAILJET_WEBHOOK_TOKEN in docs/credentials/mailjet.env}" && \
	printf '%s' "$$MAILJET_API_KEY" | $(FIREBASE) functions:secrets:set MAILJET_API_KEY --project $(FIREBASE_PROJECT) && \
	printf '%s' "$$MAILJET_SECRET_KEY" | $(FIREBASE) functions:secrets:set MAILJET_SECRET_KEY --project $(FIREBASE_PROJECT) && \
	printf '%s' "$$MAILJET_WEBHOOK_TOKEN" | $(FIREBASE) functions:secrets:set MAILJET_WEBHOOK_TOKEN --project $(FIREBASE_PROJECT)

# Points Mailjet's bounce, block, spam and unsubscribe reports at the mailjetEvents
# function. Run after the functions are deployed with the same MAILJET_WEBHOOK_TOKEN.
mailjet-webhooks:
	@unset MAILJET_API_KEY MAILJET_SECRET_KEY MAILJET_WEBHOOK_TOKEN && set -a && . docs/credentials/mailjet.env && set +a && \
	node scripts/mailjet-webhooks.mjs

# Pushes the mail-relay shared secret. The same value must sit in
# scripts/portal-mail/relay-config.php on the santodaime.it hosting account.
mail-relay-secret:
	@set -a && . docs/credentials/mail-relay.env && set +a && \
	printf '%s' "$$MAIL_RELAY_TOKEN" | $(FIREBASE) functions:secrets:set MAIL_RELAY_TOKEN --project $(FIREBASE_PROJECT)

leader-token-secret:
	@set -a && . docs/credentials/leader-token.env && set +a && \
	printf '%s' "$$LEADER_TOKEN_SECRET" | $(FIREBASE) functions:secrets:set LEADER_TOKEN_SECRET --project $(FIREBASE_PROJECT)

# Regenerates docs/credentials/leader-token.env with a fresh random secret.
# WARNING: after running this and pushing with `make leader-token-secret` +
# `make deploy-functions`, every previously-emailed leader review link becomes invalid.
regenerate-leader-token:
	@printf 'LEADER_TOKEN_SECRET=%s\n' "$$(openssl rand -base64 48)" > docs/credentials/leader-token.env
	@echo "Wrote new secret to docs/credentials/leader-token.env"
	@echo "Next: make leader-token-secret && make deploy-functions"
	@echo "Note: this invalidates all previously-emailed leader review links."

# Generates a leader-review URL for an existing event registration.
# Usage: make leader-link ID=<registrationId> EMAIL=<leaderEmail> EVENT=<eventId> [BASE=<baseUrl>]
# BASE defaults to http://localhost:5174 (dev). For production, pass BASE=https://portal.santodaime.it
leader-link:
	@node scripts/leader-link.js --id "$(ID)" --email "$(EMAIL)" --event "$(EVENT)" $(if $(BASE),--base "$(BASE)",)

deploy-functions:
	npm --prefix functions run build
	$(FIREBASE) deploy --only functions --project $(FIREBASE_PROJECT)

### Legacy

migrate-dry: scripts/node_modules
	node scripts/migrate.js --dry-run

migrate: scripts/node_modules
	node scripts/migrate.js --live

migrate-and-clean: scripts/node_modules
	node scripts/migrate.js --live --delete-old
