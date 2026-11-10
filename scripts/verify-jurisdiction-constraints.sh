#!/bin/bash
#
# Attack the jurisdiction bounded-scope rule at the DATABASE level.
#
# USAGE: point CONTAINER at a DISPOSABLE database and run it.
#   docker run -d --name acme-jurtest -e POSTGRES_PASSWORD=disposable \
#     -e POSTGRES_DB=acme_test postgres:16-alpine
#   apply drizzle/migrations/*.sql in order, then:
#     bash scripts/verify-jurisdiction-constraints.sh
#
# NEVER RUN THIS AGAINST PRODUCTION. It INSERTs and DELETEs.
#
# ALL 16 CASES PASS. JUR-001 IS CLOSED.
#
# This header used to say the script exited non-zero on purpose, because the
# sixteenth case - a limitation made only of tabs and newlines - was ACCEPTED
# when it must not be: one-argument `btrim(x)` strips SPACES ONLY, so
# `btrim(E'\t\n  \t')` has length 5 and satisfied a test written to mean "has
# content". The `'   '` case only ever failed because spaces happen to be the
# one class btrim handles.
#
# Fixed by migration `0015_perpetual_sway`, which swaps the predicate for
# `bounded_scope_limitation ~ '[^[:space:]]'` - "contains at least one
# non-whitespace character", which is what the rule always meant. Verified by
# applying all 16 migrations from zero and running this script: 16/16, exit 0.
#
# The prediction in the old header held: the script went green with no edit to
# any of its cases. Only this comment changed, because leaving it claiming a
# failure that no longer happens would be its own false statement.
#
# WHY THIS SCRIPT EXISTS
#
# PR #16's own description recorded one case as unproven and said so plainly:
# the bounded-scope **ACCEPT** path. The earlier fixture used a fabricated
# `engagement_id`, so the insert was stopped by the FOREIGN KEY and never
# reached `jurisdiction_reviews_bounded_scope_needs_limitation` at all.
#
# **A foreign-key rejection is not proof of a check constraint.** It is the
# check-that-looks-at-nothing shape this project keeps finding: the row was
# refused, the script was satisfied, and the constraint under test was never
# consulted. Worse, only the REJECT cases had been run, and a constraint that
# rejects everything passes every reject case. The accept case is the one that
# proves the rule is a rule and not a wall.
#
# So: a real engagement is seeded first, every case names the constraint it
# expects to be stopped by, and a rejection for the wrong reason - a foreign
# key, a not-null, a syntax error - is reported as a FAILURE.
CONTAINER="${CONTAINER:-acme-jurtest}"

if ! docker exec "$CONTAINER" true 2>/dev/null; then
  echo "FATAL: container '$CONTAINER' is not running."
  echo "Set CONTAINER=<name>. Refusing to report a missing container as a result."
  exit 2
fi

PSQL="docker exec -i $CONTAINER psql -U postgres -d acme_test -v ON_ERROR_STOP=1 -q"
FAILED=0
PASSED=0

run() {
  local label="$1" expect="$2" want="$3" sql="$4"
  local out rc
  out=$(printf '%s' "$sql" | $PSQL 2>&1); rc=$?

  if [ "$expect" = "reject" ]; then
    if [ $rc -eq 0 ]; then
      echo "  **FAIL**  ACCEPTED but must be rejected: $label"; FAILED=1; return
    fi
    if ! printf '%s' "$out" | grep -qi -- "$want"; then
      echo "  **FAIL**  rejected for the WRONG REASON: $label"
      echo "            wanted: $want"
      echo "            got:    $(printf '%s' "$out" | grep -i error | head -1)"; FAILED=1; return
    fi
    echo "  ok        stopped by $want: $label"; PASSED=$((PASSED+1))
  else
    if [ $rc -ne 0 ]; then
      echo "  **FAIL**  rejected but must be accepted: $label"
      echo "            $(printf '%s' "$out" | grep -i error | head -1)"; FAILED=1; return
    fi
    echo "  ok        accepted: $label"; PASSED=$((PASSED+1))
  fi
}

CLIENT='44444444-4444-4444-4444-444444444444'
ENG='55555555-5555-5555-5555-555555555555'

# Every NOT NULL column except disposition and bounded_scope_limitation, which
# are what each case varies.
COLS="engagement_id, client_country, project_country, delivery_mode, offer, activities, privacy_consideration, sanctions_consideration, reviewed_by, reviewed_at"
VALS="'$ENG','US','CA','remote','Advisory only','Schedule review','None','None','reviewer@example.com',now()"

echo "=== fixtures: a REAL client and engagement, so the FK cannot be what stops us ==="
run "seed client + engagement" accept "" "
  delete from jurisdiction_reviews where true;
  delete from engagements where id = '$ENG';
  delete from clients where id = '$CLIENT';
  insert into clients (id, display_name, contact_name, country)
    values ('$CLIENT','Acme','Jane','US');
  insert into engagements (id, client_id, title, hourly_rate_cents, expense_markup_bps, default_terms_net_days)
    values ('$ENG','$CLIENT','Advisory',35000,0,30);"

echo
echo "=== the case PR #16 recorded as unproven: bounded scope WITH a limitation must be ACCEPTED ==="
run "bounded scope + a real limitation" accept "" "
  delete from jurisdiction_reviews where engagement_id = '$ENG';
  insert into jurisdiction_reviews ($COLS, disposition, bounded_scope_limitation)
    values ($VALS,'proceed_with_bounded_scope','No design work; schedule and cost advisory only.');"

echo
echo "=== ...and the same disposition without one must NOT be ==="
run "bounded scope, limitation NULL" reject "jurisdiction_reviews_bounded_scope_needs_limitation" "
  delete from jurisdiction_reviews where engagement_id = '$ENG';
  insert into jurisdiction_reviews ($COLS, disposition)
    values ($VALS,'proceed_with_bounded_scope');"

run "bounded scope, limitation empty string" reject "jurisdiction_reviews_bounded_scope_needs_limitation" "
  delete from jurisdiction_reviews where engagement_id = '$ENG';
  insert into jurisdiction_reviews ($COLS, disposition, bounded_scope_limitation)
    values ($VALS,'proceed_with_bounded_scope','');"

# btrim is the whole reason the constraint is not a plain NOT NULL.
run "bounded scope, limitation whitespace only" reject "jurisdiction_reviews_bounded_scope_needs_limitation" "
  delete from jurisdiction_reviews where engagement_id = '$ENG';
  insert into jurisdiction_reviews ($COLS, disposition, bounded_scope_limitation)
    values ($VALS,'proceed_with_bounded_scope','   ');"

run "bounded scope, limitation tabs and newlines only" reject "jurisdiction_reviews_bounded_scope_needs_limitation" "
  delete from jurisdiction_reviews where engagement_id = '$ENG';
  insert into jurisdiction_reviews ($COLS, disposition, bounded_scope_limitation)
    values ($VALS,'proceed_with_bounded_scope',E'\t\n  \t');"

echo
echo "=== the constraint must NOT be a wall: every other disposition is unaffected by it ==="
for d in pending proceed local_review_required refer decline; do
  run "disposition '$d' with no limitation" accept "" "
    delete from jurisdiction_reviews where engagement_id = '$ENG';
    insert into jurisdiction_reviews ($COLS, disposition)
      values ($VALS,'$d');"
done

echo
echo "=== an UPDATE into the bounded disposition is checked too, not only the INSERT ==="
run "seed a plain 'proceed' row" accept "" "
  delete from jurisdiction_reviews where engagement_id = '$ENG';
  insert into jurisdiction_reviews ($COLS, disposition)
    values ($VALS,'proceed');"
run "update it to bounded scope without a limitation" reject "jurisdiction_reviews_bounded_scope_needs_limitation" "
  update jurisdiction_reviews set disposition = 'proceed_with_bounded_scope'
    where engagement_id = '$ENG';"
run "blank the limitation out from under a bounded row" reject "jurisdiction_reviews_bounded_scope_needs_limitation" "
  delete from jurisdiction_reviews where engagement_id = '$ENG';
  insert into jurisdiction_reviews ($COLS, disposition, bounded_scope_limitation)
    values ($VALS,'proceed_with_bounded_scope','Advisory only.');
  update jurisdiction_reviews set bounded_scope_limitation = '  '
    where engagement_id = '$ENG';"

echo
echo "=== the constraint must be named, present, and actually attached to this table ==="
run "pg_constraint lists it on jurisdiction_reviews" accept "" "
  do \$\$ begin
    if not exists (
      select 1 from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      where t.relname = 'jurisdiction_reviews'
        and c.conname = 'jurisdiction_reviews_bounded_scope_needs_limitation'
        and c.contype = 'c'
    ) then raise exception 'constraint is absent from pg_constraint'; end if;
  end \$\$;"

echo
echo "=== cleanup ==="
run "remove fixtures" accept "" "
  delete from jurisdiction_reviews where engagement_id = '$ENG';
  delete from engagements where id = '$ENG';
  delete from clients where id = '$CLIENT';"

echo
if [ $FAILED -eq 0 ]; then
  echo "PASS - $PASSED cases, including the ACCEPT path that was previously unproven."
else
  echo "FAIL - see above."
fi
exit $FAILED
