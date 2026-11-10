#!/bin/bash
#
# USAGE: point PSQL at a DISPOSABLE database and run it.
#   docker run -d --name acme-migtest -e POSTGRES_PASSWORD=disposable \
#     -e POSTGRES_DB=acme_test postgres:16-alpine
#   apply drizzle/migrations/*.sql in order, then: bash scripts/verify-consent-constraints.sh
#
# NEVER RUN THIS AGAINST PRODUCTION. It INSERTs and UPDATEs.
# Attack the consent CHECK constraints. Every case states what it EXPECTS, and a
# rejection for the wrong reason (a syntax error rather than a constraint
# violation) is reported as a failure - an earlier run of this passed on
# malformed SQL, which is the exact "check that passed while looking at nothing"
# defect this suite exists to prevent.
# Container name is overridable, as it is in the agreement script. It was
# hardcoded to `acme-migtest`, so running this against any other disposable
# database made EVERY case fail with "No such container" - reported, correctly,
# as "rejected for the WRONG REASON" rather than as a constraint result. That
# wrong-reason check is the only thing that stopped six false failures reading
# as six real ones.
CONTAINER="${CONTAINER:-acme-migtest}"
PSQL="docker exec -i $CONTAINER psql -U postgres -d acme_test -v ON_ERROR_STOP=1 -q"
FAILED=0

if ! docker inspect "$CONTAINER" >/dev/null 2>&1; then
  echo "**ABORT**  no such container: $CONTAINER"
  echo "           Start a disposable Postgres and apply drizzle/migrations/*.sql first."
  echo "           A missing container is not a constraint result; refusing to report one."
  exit 2
fi

run() {
  local label="$1" expect="$2" want_constraint="$3" sql="$4"
  local out rc
  out=$(printf '%s' "$sql" | $PSQL 2>&1); rc=$?

  if [ "$expect" = "reject" ]; then
    if [ $rc -eq 0 ]; then
      echo "  **FAIL**  ACCEPTED but should have been rejected: $label"; FAILED=1; return
    fi
    if ! printf '%s' "$out" | grep -q "$want_constraint"; then
      echo "  **FAIL**  rejected for the WRONG REASON: $label"
      echo "            expected constraint: $want_constraint"
      echo "            got: $(printf '%s' "$out" | head -1)"; FAILED=1; return
    fi
    echo "  ok        rejected by $want_constraint: $label"
  else
    if [ $rc -ne 0 ]; then
      echo "  **FAIL**  rejected but should have been accepted: $label"
      echo "            $(printf '%s' "$out" | head -2)"; FAILED=1; return
    fi
    echo "  ok        accepted: $label"
  fi
}

LEADCOLS="full_name,email,phone,service_type,project_location,project_details,estimated_budget,preferred_timeline"
LEADVALS="'Test Person','t@example.com','5555550100','kitchen_remodel','Anytown','x','5k_25k','asap'"

echo "=== control: a plain valid row must insert, or nothing below means anything ==="
run "baseline row, no consent" accept "" \
  "insert into leads ($LEADCOLS) values ($LEADVALS);"

echo
echo "=== leads_consent_needs_disclosure ==="
run "consent_at set, disclosure version NULL" reject "leads_consent_needs_disclosure" \
  "insert into leads ($LEADCOLS,consent_at,consent_phone) values ($LEADVALS,now(),'5555550100');"

echo
echo "=== leads_consent_needs_phone ==="
run "consent_at set, consent_phone NULL" reject "leads_consent_needs_phone" \
  "insert into leads ($LEADCOLS,consent_at,consent_disclosure_version) values ($LEADVALS,now(),'2026-08-11.v1');"
run "consent_phone set, consent_at NULL" reject "leads_consent_needs_phone" \
  "insert into leads ($LEADCOLS,consent_phone) values ($LEADVALS,'5555550100');"

echo
echo "=== an UPDATE must not be able to launder round the constraint ==="
run "insert clean, then strip the disclosure version" reject "leads_consent_needs_disclosure" \
  "insert into leads ($LEADCOLS,consent_at,consent_phone,consent_disclosure_version) values ($LEADVALS,now(),'5555550100','2026-08-11.v1');
   update leads set consent_disclosure_version = null where consent_at is not null;"

echo
echo "=== the valid shapes still work ==="
run "full consent, all three set" accept "" \
  "insert into leads ($LEADCOLS,consent_at,consent_phone,consent_disclosure_version) values ($LEADVALS,now(),'5555550100','2026-08-11.v1');"

echo
echo "=== the same rules on clients and bookings, not just leads ==="
run "clients: consent without disclosure" reject "clients_consent_needs_disclosure" \
  "insert into clients (display_name,contact_name,country,consent_at,consent_phone) values ('C Ltd','C','US',now(),'5555550100');"

echo
echo "=== phone_suppressions: one live suppression per number ==="
run "first suppression" accept "" \
  "insert into phone_suppressions (phone_normalised,phone_as_given,revoked_at,revocation_source,revocation_method) values ('5555550100','(555) 555-0100',now(),'sms_keyword','STOP');"
run "second live suppression, same number" reject "phone_suppressions_active_number_idx" \
  "insert into phone_suppressions (phone_normalised,phone_as_given,revoked_at,revocation_source,revocation_method) values ('5555550100','555-555-0100',now(),'email','asked by email');"
run "re-suppression allowed once the first is superseded" accept "" \
  "update phone_suppressions set superseded_by_consent_at = now() where phone_normalised='5555550100';
   insert into phone_suppressions (phone_normalised,phone_as_given,revoked_at,revocation_source,revocation_method) values ('5555550100','555-555-0100',now(),'phone_call','told Alex on site');"

echo
echo "=== re-consent cannot predate the revocation it supersedes ==="
run "superseded_by_consent_at before revoked_at" reject "phone_suppressions_reconsent_after_revocation" \
  "insert into phone_suppressions (phone_normalised,phone_as_given,revoked_at,revocation_source,revocation_method,superseded_by_consent_at) values ('5555559999','555-555-9999',now(),'email','x',now() - interval '1 day');"

echo
echo "==============================="
if [ $FAILED -eq 0 ]; then echo "ALL CONSTRAINT TESTS PASSED"; else echo "**CONSTRAINT TESTS FAILED**"; fi
exit $FAILED
