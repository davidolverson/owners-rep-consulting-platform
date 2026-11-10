#!/bin/bash
#
# CONSENT-001: prove the consent history survives the edit that used to destroy
# it, and that nothing can rewrite it afterwards.
#
# USAGE (disposable container, created and destroyed here):
#   bash scripts/verify-consent-history.sh
#
# NEVER POINT THIS AT PRODUCTION.
#
# The defect: editing a client's phone number NULLed consent_at, consent_phone
# and consent_disclosure_version in place, with no history table anywhere. The
# only record that a person gave prior express written consent - when, for which
# number, under which disclosure wording - was destroyed by a typo fix.
#
# The fix is NOT "stop nulling the columns". The same path handles the box being
# unticked on an unchanged number, which is a REVOCATION, and preserving the
# timestamp there would make a revoked record read as consented. So the columns
# keep their meaning as CURRENT state, and every transition is appended to
# consent_events, which is append-only at the DATABASE level.
set -u
C=acme-consent
FAILED=0
PASSED=0
cleanup() { docker rm -f "$C" >/dev/null 2>&1 || true; }
trap cleanup EXIT

q() { docker exec -i "$C" psql -U postgres -d acme -tAc "$1" 2>&1 | tr -d '\r'; }
ok()  { echo "  ok        $1"; PASSED=$((PASSED+1)); }
bad() { echo "  **FAIL**  $1"; FAILED=1; }
mustreject() {
  local label="$1" want="$2" sql="$3" out
  out=$(docker exec -i "$C" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q -c "$sql" 2>&1)
  if [ $? -eq 0 ]; then bad "ACCEPTED but must be rejected: $label"; return; fi
  if ! printf '%s' "$out" | grep -qi -- "$want"; then
    bad "rejected for the WRONG REASON: $label (wanted '$want', got: $(printf '%s' "$out" | grep -i 'ERROR' | head -1))"
    return
  fi
  ok "rejected: $label"
}

docker rm -f "$C" >/dev/null 2>&1 || true
docker run -d --name "$C" -e POSTGRES_PASSWORD=disposable -e POSTGRES_DB=acme postgres:16-alpine >/dev/null
for _ in $(seq 1 60); do docker exec "$C" pg_isready -U postgres -d acme >/dev/null 2>&1 && break; sleep 1; done
n=0
for f in $(ls drizzle/migrations/*.sql | sort); do
  docker exec -i "$C" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q < "$f" >/dev/null 2>&1 \
    || { echo "FATAL: migration failed: $f"; exit 2; }
  n=$((n+1))
done
echo "=== $n migrations applied from zero ==="

echo
echo "=== 1. the table and its guards actually exist ==="
[ "$(q "select count(*) from information_schema.tables where table_name='consent_events';")" = "1" ] \
  && ok "consent_events exists" || bad "consent_events missing"
for t in consent_events_no_update consent_events_no_delete; do
  [ "$(q "select count(*) from pg_trigger where tgname='$t';")" = "1" ] \
    && ok "trigger $t present" || bad "trigger $t MISSING - was 0016 regenerated?"
done

echo
echo "=== 2. a consent is recorded, then the phone is edited (the destroying act) ==="
docker exec -i "$C" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q <<'SQL' >/dev/null
insert into clients (id, display_name, contact_name, country, phone,
                     consent_at, consent_phone, consent_disclosure_version)
  values ('cc000000-0000-0000-0000-000000000001','Consent Co','Cara','US','+15555550100',
          '2026-03-01T10:00:00Z','+15555550100','2026-08-11.v1');
insert into consent_events (subject_type, subject_id, action, phone, consent_at, disclosure_version, actor)
  values ('client','cc000000-0000-0000-0000-000000000001','given','+15555550100',
          '2026-03-01T10:00:00Z','2026-08-11.v1','owner@example.com');
SQL
ok "client consented on 2026-03-01 under 2026-08-11.v1"

# Exactly what the app now does when the number changes: columns cleared,
# withdrawal appended naming the number it applied to.
docker exec -i "$C" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q <<'SQL' >/dev/null
begin;
  update clients set phone = '+15555550199', consent_at = null, consent_phone = null,
                     consent_disclosure_version = null
   where id = 'cc000000-0000-0000-0000-000000000001';
  insert into consent_events (subject_type, subject_id, action, phone, actor, note)
    values ('client','cc000000-0000-0000-0000-000000000001','withdrawn','+15555550100',
            'owner@example.com','phone number changed on the client record');
commit;
SQL

CUR=$(q "select coalesce(consent_at::text,'NULL') from clients where id='cc000000-0000-0000-0000-000000000001';")
[ "$CUR" = "NULL" ] && ok "current state correctly shows NO consent for the new number" \
  || bad "current consent_at should be NULL, got $CUR"

HIST=$(q "select action||'|'||coalesce(phone,'-')||'|'||coalesce(disclosure_version,'-') from consent_events where subject_id='cc000000-0000-0000-0000-000000000001' order by recorded_at;")
echo "  history:"
printf '%s\n' "$HIST" | sed 's/^/    /'
printf '%s' "$HIST" | grep -q "given|+15555550100|2026-08-11.v1" \
  && ok "THE ORIGINAL CONSENT SURVIVED THE EDIT - number and disclosure version intact" \
  || bad "the original consent evidence was lost"

echo
echo "=== 3. the history cannot be rewritten or erased ==="
mustreject "UPDATE a consent event" "append-only" \
  "update consent_events set actor = 'somebody else' where subject_id = 'cc000000-0000-0000-0000-000000000001';"
mustreject "DELETE a consent event" "append-only" \
  "delete from consent_events where subject_id = 'cc000000-0000-0000-0000-000000000001';"

echo
echo "=== 4. a row cannot claim to be evidence without being evidence ==="
mustreject "given with no disclosure version" "given_is_complete" \
  "insert into consent_events (subject_type, subject_id, action, phone, consent_at, actor)
   values ('client','cc000000-0000-0000-0000-000000000001','given','+1555','2026-03-01T10:00:00Z','x');"
mustreject "given with no phone" "given_is_complete" \
  "insert into consent_events (subject_type, subject_id, action, consent_at, disclosure_version, actor)
   values ('client','cc000000-0000-0000-0000-000000000001','given','2026-03-01T10:00:00Z','v1','x');"
mustreject "a WITHDRAWN row carrying a consent timestamp" "withdrawn_has_no_consent" \
  "insert into consent_events (subject_type, subject_id, action, phone, consent_at, actor)
   values ('client','cc000000-0000-0000-0000-000000000001','withdrawn','+1555','2026-03-01T10:00:00Z','x');"
mustreject "an unknown action" "action_known" \
  "insert into consent_events (subject_type, subject_id, action, phone, consent_at, disclosure_version, actor)
   values ('client','cc000000-0000-0000-0000-000000000001','maybe','+1555','2026-03-01T10:00:00Z','v1','x');"
mustreject "an unknown subject type" "subject_type_known" \
  "insert into consent_events (subject_type, subject_id, action, phone, consent_at, disclosure_version, actor)
   values ('vendor','cc000000-0000-0000-0000-000000000001','given','+1555','2026-03-01T10:00:00Z','v1','x');"

echo
echo "=== 5. NOT A WALL: a legitimate re-consent still records ==="
docker exec -i "$C" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q -c \
  "insert into consent_events (subject_type, subject_id, action, phone, consent_at, disclosure_version, actor)
   values ('client','cc000000-0000-0000-0000-000000000001','given','+15555550199', now(),'2026-08-11.v1','owner@example.com');" >/dev/null \
  && ok "re-consent on the new number accepted" || bad "a legitimate re-consent was refused"
[ "$(q "select count(*) from consent_events where subject_id='cc000000-0000-0000-0000-000000000001';")" = "3" ] \
  && ok "three events on record: given, withdrawn, given" || bad "unexpected event count"

echo
if [ $FAILED -eq 0 ]; then echo "PASS - $PASSED checks. Consent history survives the edit and cannot be rewritten."
else echo "FAIL - see above."; fi
exit $FAILED
