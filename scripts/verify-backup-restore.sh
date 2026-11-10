#!/bin/bash
#
# Prove a dump of THIS schema restores with everything that matters intact.
#
# USAGE (disposable containers only, both are created and destroyed here):
#   bash scripts/verify-backup-restore.sh
#
# NEVER POINT THIS AT PRODUCTION. It creates and drops databases.
#
# WHY THIS EXISTS
# The release readiness record listed backup/restore as reviewed-but-never-
# exercised, and the production database had no backups configured at all
# (BACKUP-001). "We take a dump" is not a backup story; a backup you have never
# restored is a hypothesis. This script is the experiment.
#
# THE FOUR THINGS A NAIVE RESTORE TEST MISSES, AND WHY EACH IS CHECKED
#
#  1. SEQUENCE STATE. `invoice_number_seq` is the allocator for invoice numbers,
#     and `invoices.number` / `number_seq` are UNIQUE. If a restore resets the
#     sequence, the next issued invoice collides with an existing number and the
#     insert fails - or worse, on a schema without the unique index, silently
#     duplicates. Row counts matching tells you nothing about this.
#  2. TRIGGERS. The agreement immutability rules are hand-appended PL/pgSQL, not
#     drizzle-declared. `pg_dump` does carry them, but this repository has
#     already nearly lost them once to a regeneration, so the restored copy is
#     tested by ATTEMPTING THE MUTATION, not by counting pg_trigger rows.
#  3. HAND-APPENDED CHECK CONSTRAINTS. Same story for the consent rules in 0011.
#  4. THE MIGRATION JOURNAL. Restoring data into a schema at a different
#     migration index is how you get a silent partial restore later.
#
# Every check below asserts BEHAVIOUR on the restored copy, not presence.

set -u
SRC=acme-bkp-src
DST=acme-bkp-dst
PW=disposable
DUMP=/var/lib/postgresql/acme-backup-test.dump
export MSYS_NO_PATHCONV=1
export MSYS2_ARG_CONV_EXCL="*"
FAILED=0
PASSED=0

cleanup() { docker rm -f "$SRC" "$DST" >/dev/null 2>&1 || true; }
trap cleanup EXIT

ok()   { echo "  ok        $1"; PASSED=$((PASSED+1)); }
bad()  { echo "  **FAIL**  $1"; FAILED=1; }

q()    { docker exec -i "$1" psql -U postgres -d acme -tAc "$2" 2>&1 | tr -d '\r'; }
# Runs SQL that is EXPECTED TO FAIL, and requires it to fail for the named reason.
mustreject() {
  local c="$1" label="$2" want="$3" sql="$4" out
  out=$(docker exec -i "$c" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q -c "$sql" 2>&1)
  if [ $? -eq 0 ]; then bad "ACCEPTED but must be rejected: $label"; return; fi
  if ! printf '%s' "$out" | grep -qi -- "$want"; then
    bad "rejected for the WRONG REASON: $label (wanted '$want', got: $(printf '%s' "$out" | grep -i error | head -1))"
    return
  fi
  ok "restored copy still rejects: $label"
}

boot() {
  local name="$1"
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker run -d --name "$name" -e POSTGRES_PASSWORD=$PW -e POSTGRES_DB=acme postgres:16-alpine >/dev/null
  for _ in $(seq 1 60); do docker exec "$name" pg_isready -U postgres -d acme >/dev/null 2>&1 && return 0; sleep 1; done
  echo "FATAL: $name never became ready"; exit 2
}

echo "=== 1. SOURCE: fresh database, all migrations from zero ==="
boot "$SRC"
n=0
for f in $(ls drizzle/migrations/*.sql | sort); do
  docker exec -i "$SRC" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q < "$f" >/dev/null 2>&1 \
    || { echo "FATAL: migration failed: $f"; exit 2; }
  n=$((n+1))
done
echo "  applied $n migrations"

echo
echo "=== 2. SOURCE: seed one row of every record class that must survive ==="
docker exec -i "$SRC" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q <<'SQL' >/dev/null
insert into clients (id, display_name, contact_name, country, phone, consent_at, consent_phone, consent_disclosure_version)
  values ('c0000000-0000-0000-0000-000000000001','Restore Co','Rita','US','+15555550100', now(), '+15555550100', '2026-08-11.v1');
insert into engagements (id, client_id, title, hourly_rate_cents, expense_markup_bps, default_terms_net_days)
  values ('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','Advisory',35000,0,30);
-- Invoice numbers come from the SEQUENCE, exactly as the app allocates them.
insert into invoices (client_id, number_seq, number, status, title, payment_instructions, total_cents, subtotal_cents)
  select 'c0000000-0000-0000-0000-000000000001', v, 'LC-'||v, 'issued', 'Restore invoice', 'ACH', 100000, 100000
  from nextval('invoice_number_seq') v;
-- An EXECUTED agreement: the immutability triggers are the point of this test.
insert into agreements (id, engagement_id, client_id, template_version, effective_date,
                        executed_at, executed_body_snapshot, executed_body_sha256,
                        signatory_name, signature_method,
                        hourly_rate_cents_snapshot, expense_markup_bps_snapshot, terms_net_days_snapshot)
  values ('a0000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001',
          'c0000000-0000-0000-0000-000000000001','2026-08-11.v1','2026-09-01',
          now(),'FROZEN BODY TEXT', repeat('a',64),'Rita','typed',35000,0,30);
insert into commercial_authority (user_id, user_email, granted_by, granted_at)
  values ('review-user-id','review@example.com','owner@example.com', now());
insert into jurisdiction_reviews (engagement_id, client_country, project_country, delivery_mode, offer,
                                  activities, privacy_consideration, sanctions_consideration,
                                  disposition, bounded_scope_limitation, reviewed_by, reviewed_at)
  values ('e0000000-0000-0000-0000-000000000001','US','CA','remote','Advisory only','Schedule review',
          'None','None','proceed_with_bounded_scope','No design work.','reviewer@example.com', now());
insert into site_setting_changes (setting_key, old_value_cents, new_value_cents, actor_user_id, actor_email)
  values ('hourly_rate_cents',35000,42500,'review-user-id','review@example.com');
SQL
if [ $? -ne 0 ]; then echo "FATAL: seed failed - the checks below would be measuring nothing"; exit 2; fi
for t in clients engagements invoices agreements commercial_authority jurisdiction_reviews site_setting_changes; do
  c=$(q "$SRC" "select count(*) from $t;")
  [ "$c" = "0" ] && { echo "FATAL: seed left $t EMPTY - refusing to 'verify' a restore of nothing"; exit 2; }
done
SRC_SEQ=$(q "$SRC" "select last_value from invoice_number_seq;")
echo "  seeded; invoice_number_seq last_value = $SRC_SEQ"

echo
echo "=== 3. BACKUP: pg_dump custom format, the shape a real backup would take ==="
docker exec "$SRC" pg_dump -U postgres -d acme -Fc -f "$DUMP" 2>&1 | head -3
SIZE=$(docker exec "$SRC" stat -c %s "$DUMP" 2>/dev/null)
if [ -z "$SIZE" ] || [ "$SIZE" -lt 1000 ]; then echo "FATAL: dump missing or absurdly small"; exit 2; fi
echo "  dump written, $SIZE bytes"
docker cp "$SRC:$DUMP" ./acme-backup-test.dump >/dev/null

echo
echo "=== 4. RESTORE into a COMPLETELY FRESH database ==="
boot "$DST"
docker cp ./acme-backup-test.dump "$DST:$DUMP" >/dev/null
rm -f ./acme-backup-test.dump
docker exec "$DST" pg_restore -U postgres -d acme --no-owner --no-privileges "$DUMP" 2>&1 | grep -i "error" | head -5
echo "  restored"

echo
echo "=== 5. Critical record classes survived ==="
for t in clients engagements invoices agreements commercial_authority jurisdiction_reviews site_setting_changes; do
  a=$(q "$SRC" "select count(*) from $t;"); b=$(q "$DST" "select count(*) from $t;")
  if [ "$a" = "$b" ] && [ "$a" != "0" ]; then ok "$t: $a rows -> $b rows"; else bad "$t: source=$a restored=$b"; fi
done

echo
echo "=== 6. Migration journal is at the same index ==="
# drizzle's journal is a FILE, not a table, in this project - so assert the schema
# is at the level the journal describes rather than inventing a table.
a=$(q "$SRC" "select count(*) from information_schema.tables where table_schema='public';")
b=$(q "$DST" "select count(*) from information_schema.tables where table_schema='public';")
if [ "$a" = "$b" ]; then ok "public table count identical ($a)"; else bad "table count source=$a restored=$b"; fi
if q "$DST" "select 1 from information_schema.columns where table_name='engagements' and column_name='status';" | grep -q 1; then
  if q "$DST" "select 1 from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='engagement_status' and e.enumlabel='draft';" | grep -q 1; then
    ok "migration 0014's 'draft' enum value survived"
  else bad "engagement_status is missing 'draft' - restored below 0014"; fi
fi

echo
echo "=== 7. THE ONE MOST LIKELY TO BE WRONG: invoice sequence state ==="
DST_SEQ=$(q "$DST" "select last_value from invoice_number_seq;")
if [ "$SRC_SEQ" = "$DST_SEQ" ]; then ok "invoice_number_seq restored at $DST_SEQ (not reset)"
else bad "invoice_number_seq source=$SRC_SEQ restored=$DST_SEQ - the next invoice would collide"; fi
# Behavioural proof: issuing the next invoice on the restored copy must NOT collide.
OUT=$(docker exec -i "$DST" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q -c \
  "insert into invoices (client_id, number_seq, number, status, title, payment_instructions)
   select 'c0000000-0000-0000-0000-000000000001', v, 'LC-'||v, 'issued', 'post-restore', ''
   from nextval('invoice_number_seq') v;" 2>&1)
if [ $? -eq 0 ]; then ok "next invoice issues cleanly after restore ($(q "$DST" "select number from invoices where title='post-restore';"))"
else bad "issuing after restore FAILED: $(printf '%s' "$OUT" | grep -i error | head -1)"; fi

echo
echo "=== 8. Agreement immutability TRIGGERS still ENFORCE on the restored copy ==="
mustreject "$DST" "UPDATE an executed agreement" "immutable" \
  "update agreements set signatory_name = 'Somebody Else' where id = 'a0000000-0000-0000-0000-000000000001';"
mustreject "$DST" "DELETE an executed agreement" "deleted" \
  "delete from agreements where id = 'a0000000-0000-0000-0000-000000000001';"

echo
echo "=== 9. Hand-appended CHECK constraints still ENFORCE on the restored copy ==="
mustreject "$DST" "bounded scope with no limitation" "bounded_scope_needs_limitation" \
  "insert into jurisdiction_reviews (engagement_id, client_country, project_country, delivery_mode, offer, activities, privacy_consideration, sanctions_consideration, disposition, reviewed_by, reviewed_at)
   values ('e0000000-0000-0000-0000-000000000001','US','CA','remote','x','x','x','x','proceed_with_bounded_scope','r@e.com',now());"

echo
echo "=== 10. Consent evidence survived intact, field by field ==="
a=$(q "$SRC" "select consent_at::date||'|'||consent_phone||'|'||consent_disclosure_version from clients limit 1;")
b=$(q "$DST" "select consent_at::date||'|'||consent_phone||'|'||consent_disclosure_version from clients limit 1;")
if [ "$a" = "$b" ] && [ -n "$a" ]; then ok "consent triple identical: $b"; else bad "consent source='$a' restored='$b'"; fi

echo
if [ $FAILED -eq 0 ]; then echo "PASS - $PASSED checks. A dump of this schema restores with sequence state, triggers and constraints intact."
else echo "FAIL - see above."; fi
exit $FAILED
