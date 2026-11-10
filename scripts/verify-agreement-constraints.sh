#!/bin/bash
#
# Attack the agreement immutability rules.
#
# USAGE: point CONTAINER at a DISPOSABLE database and run it.
#   docker run -d --name acme-agrtest -e POSTGRES_PASSWORD=disposable \
#     -e POSTGRES_DB=acme_test postgres:16-alpine
#   apply drizzle/migrations/*.sql in order, then: bash scripts/verify-agreement-constraints.sh
#
# NEVER RUN THIS AGAINST PRODUCTION. It INSERTs, UPDATEs and DELETEs.
#
# Every case names the constraint or trigger it EXPECTS to be stopped by. A
# rejection for the wrong reason - a syntax error, a missing column, a foreign
# key that fired first - is reported as a FAILURE, not a pass. An earlier
# version of the sibling consent script "passed" on malformed SQL that never
# reached a constraint at all, which is the check-that-looks-at-nothing defect
# these scripts exist to catch.
CONTAINER="${CONTAINER:-acme-agrtest}"
PSQL="docker exec -i $CONTAINER psql -U postgres -d acme_test -v ON_ERROR_STOP=1 -q"
FAILED=0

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
    echo "  ok        stopped by $want: $label"
  else
    if [ $rc -ne 0 ]; then
      echo "  **FAIL**  rejected but must be accepted: $label"
      echo "            $(printf '%s' "$out" | grep -i error | head -1)"; FAILED=1; return
    fi
    echo "  ok        accepted: $label"
  fi
}

echo "=== fixtures: a client, an engagement, and a draft agreement ==="
run "seed client + engagement" accept "" "
  delete from agreements where true;
  delete from engagements where true;
  delete from clients where true;
  insert into clients (id, display_name, contact_name, country)
    values ('11111111-1111-1111-1111-111111111111','Acme','Jane','US');
  insert into engagements (id, client_id, title, hourly_rate_cents, expense_markup_bps, default_terms_net_days)
    values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','Advisory',35000,0,30);"

run "a DRAFT agreement (no signature evidence)" accept "" "
  insert into agreements (id, engagement_id, client_id, template_version, effective_date)
    values ('33333333-3333-3333-3333-333333333333','22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','2026-08-11.draft1','2026-09-01');"

echo
echo "=== a draft may not carry half an execution ==="
run "draft with a signatory but no executed_at" reject "agreements_draft_has_no_signature" "
  insert into agreements (engagement_id, client_id, template_version, effective_date, signatory_name)
    values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','2026-08-11.draft1','2026-09-01','Jane');"

echo
echo "=== an execution is all-or-nothing ==="
run "executed with no text snapshot" reject "agreements_executed_is_complete" "
  insert into agreements (engagement_id, client_id, template_version, effective_date, executed_at, signatory_name, signature_method, hourly_rate_cents_snapshot, expense_markup_bps_snapshot, terms_net_days_snapshot)
    values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','2026-08-11.draft1','2026-09-01',now(),'Jane','typed',35000,0,30);"
run "executed with no rate snapshot" reject "agreements_executed_is_complete" "
  insert into agreements (engagement_id, client_id, template_version, effective_date, executed_at, executed_body_snapshot, executed_body_sha256, signatory_name, signature_method, expense_markup_bps_snapshot, terms_net_days_snapshot)
    values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','2026-08-11.draft1','2026-09-01',now(),'TEXT',repeat('a',64),'Jane','typed',0,30);"

echo
echo "=== the hash column must look like a hash ==="
run "a truncated sha256" reject "agreements_sha256_is_hex" "
  insert into agreements (engagement_id, client_id, template_version, effective_date, executed_at, executed_body_snapshot, executed_body_sha256, signatory_name, signature_method, hourly_rate_cents_snapshot, expense_markup_bps_snapshot, terms_net_days_snapshot)
    values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','2026-08-11.draft1','2026-09-01',now(),'TEXT','abc123','Jane','typed',35000,0,30);"

echo
echo "=== commercial snapshots must be sane ==="
run "negative rate" reject "agreements_snapshot_amounts_sane" "
  insert into agreements (engagement_id, client_id, template_version, effective_date, executed_at, executed_body_snapshot, executed_body_sha256, signatory_name, signature_method, hourly_rate_cents_snapshot, expense_markup_bps_snapshot, terms_net_days_snapshot)
    values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','2026-08-11.draft1','2026-09-01',now(),'TEXT',repeat('a',64),'Jane','typed',-1,0,30);"
run "markup above 100 percent" reject "agreements_snapshot_amounts_sane" "
  insert into agreements (engagement_id, client_id, template_version, effective_date, executed_at, executed_body_snapshot, executed_body_sha256, signatory_name, signature_method, hourly_rate_cents_snapshot, expense_markup_bps_snapshot, terms_net_days_snapshot)
    values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','2026-08-11.draft1','2026-09-01',now(),'TEXT',repeat('a',64),'Jane','typed',35000,10001,30);"

echo
echo "=== execute one properly ==="
run "a complete execution" accept "" "
  insert into agreements (id, engagement_id, client_id, template_version, effective_date, executed_at, executed_body_snapshot, executed_body_sha256, signatory_name, signature_method, hourly_rate_cents_snapshot, expense_markup_bps_snapshot, terms_net_days_snapshot)
    values ('44444444-4444-4444-4444-444444444444','22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','2026-08-11.draft1','2026-09-01',now(),'THE AGREED TEXT',repeat('a',64),'Jane','typed name in web form',35000,0,30);"

echo
echo "=== THE POINT: an executed agreement does not change ==="
run "edit the executed text" reject "immutable" "
  update agreements set executed_body_snapshot = 'DIFFERENT TEXT' where id='44444444-4444-4444-4444-444444444444';"
run "edit the recorded hash" reject "immutable" "
  update agreements set executed_body_sha256 = repeat('b',64) where id='44444444-4444-4444-4444-444444444444';"
run "edit the rate after execution" reject "immutable" "
  update agreements set hourly_rate_cents_snapshot = 99999 where id='44444444-4444-4444-4444-444444444444';"
run "move the effective date" reject "immutable" "
  update agreements set effective_date = '2027-01-01' where id='44444444-4444-4444-4444-444444444444';"
run "swap the template version" reject "immutable" "
  update agreements set template_version = 'something-else' where id='44444444-4444-4444-4444-444444444444';"
run "rewrite the signatory" reject "immutable" "
  update agreements set signatory_name = 'Somebody Else' where id='44444444-4444-4444-4444-444444444444';"
run "reassign it to another engagement" reject "immutable" "
  update agreements set engagement_id = '22222222-2222-2222-2222-222222222222'::uuid, client_id='11111111-1111-1111-1111-111111111111'::uuid, executed_at = now() where id='44444444-4444-4444-4444-444444444444';"
run "delete it outright" reject "cannot be deleted" "
  delete from agreements where id='44444444-4444-4444-4444-444444444444';"

echo
echo "=== but the lifecycle still works ==="
run "void it, with a reason" accept "" "
  update agreements set voided_at = now(), void_reason = 'superseded by revised scope' where id='44444444-4444-4444-4444-444444444444';"
run "void with no reason" reject "agreements_void_has_reason" "
  update agreements set voided_at = now(), void_reason = null where id='33333333-3333-3333-3333-333333333333';"

echo
echo "=== a DRAFT is still freely editable, and deletable ==="
run "edit the draft" accept "" "
  update agreements set effective_date = '2026-10-01' where id='33333333-3333-3333-3333-333333333333';"
run "delete the draft" accept "" "
  delete from agreements where id='33333333-3333-3333-3333-333333333333';"

echo
echo "=== supersession is a coherent pair ==="
run "supersede with only one half set" reject "agreements_supersession_is_coherent" "
  update agreements set superseded_at = now() where id='44444444-4444-4444-4444-444444444444';"
run "an agreement superseding itself" reject "agreements_supersession_is_coherent" "
  update agreements set superseded_by_agreement_id='44444444-4444-4444-4444-444444444444', superseded_at=now() where id='44444444-4444-4444-4444-444444444444';"

echo
echo "==============================="
if [ $FAILED -eq 0 ]; then echo "ALL AGREEMENT CONSTRAINT TESTS PASSED"; else echo "**AGREEMENT CONSTRAINT TESTS FAILED**"; fi
exit $FAILED
