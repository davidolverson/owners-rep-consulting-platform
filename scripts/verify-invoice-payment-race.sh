#!/bin/bash
#
# FIN-B-001: prove a voided invoice cannot be resurrected to `paid` by a payment
# that was already in flight.
#
# USAGE (disposable container, created and destroyed here):
#   bash scripts/verify-invoice-payment-race.sh
#
# NEVER POINT THIS AT PRODUCTION.
#
# WHAT IS BEING TESTED
# syncPaidState used to be handed `status` and `total` by its caller, which read
# them on the pooled connection BEFORE opening a transaction. Between that read
# and the write, another admin could void the invoice; the write then set
# `status = 'paid'` from the stale value with no status predicate. The row ends
# up voided AND paid, while the time entries it covered are back in the unbilled
# pool waiting to be billed a second time.
#
# The fix re-reads status inside the transaction WITH `for update` and puts a
# status predicate on the UPDATE. This script runs the exact SQL shape the fixed
# function emits, in the exact order the race produces, against a real Postgres.
#
# The concurrency is real: session A holds an open transaction while session B
# runs, so the lock is actually contended rather than simulated.
set -u
C=acme-race
FAILED=0
cleanup() { docker rm -f "$C" >/dev/null 2>&1 || true; }
trap cleanup EXIT

psqlq() { docker exec -i "$C" psql -U postgres -d acme -tAc "$1" 2>&1 | tr -d '\r'; }

docker rm -f "$C" >/dev/null 2>&1 || true
docker run -d --name "$C" -e POSTGRES_PASSWORD=disposable -e POSTGRES_DB=acme postgres:16-alpine >/dev/null
for _ in $(seq 1 60); do docker exec "$C" pg_isready -U postgres -d acme >/dev/null 2>&1 && break; sleep 1; done
for f in $(ls drizzle/migrations/*.sql | sort); do
  docker exec -i "$C" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q < "$f" >/dev/null 2>&1 \
    || { echo "FATAL: migration failed: $f"; exit 2; }
done
echo "=== fixtures ==="
docker exec -i "$C" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q <<'SQL' >/dev/null
insert into clients (id, display_name, contact_name, country)
  values ('11111111-1111-1111-1111-111111111111','Race Co','Rita','US');
insert into invoices (id, client_id, number_seq, number, status, title, payment_instructions, total_cents, subtotal_cents)
  values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111',
          9001,'LC-9001','issued','Race invoice','ACH',100000,100000);
SQL
echo "  an ISSUED invoice, total \$1000.00"

# The SQL the fixed syncPaidState emits, as one transaction.
pay_tx() {
  docker exec -i "$C" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q <<'SQL' 2>&1
begin;
  -- the locked re-read that used to happen outside the transaction
  select status, total_cents from invoices
   where id = '22222222-2222-2222-2222-222222222222' for update;
  -- the status predicate that used to be absent
  update invoices
     set amount_paid_cents = 100000, status = 'paid', paid_at = now(), updated_at = now()
   where id = '22222222-2222-2222-2222-222222222222'
     and status in ('issued','partially_paid','paid');
  -- the fixed function throws when this writes 0 rows; psql cannot, so assert it
  do $$
  begin
    if not exists (select 1 from invoices
                    where id = '22222222-2222-2222-2222-222222222222' and status = 'paid') then
      raise exception 'refused to write paid state - status moved under us';
    end if;
  end $$;
commit;
SQL
}

echo
echo "=== CONTROL: on an issued invoice the payment must SUCCEED ==="
if out=$(pay_tx) && [ "$(psqlq "select status from invoices where id='22222222-2222-2222-2222-222222222222';")" = "paid" ]; then
  echo "  ok        issued -> paid"
else
  echo "  **FAIL**  the harness cannot even record a normal payment: $out"; FAILED=1
fi

echo
echo "=== reset, then the RACE: void commits while the payment is in flight ==="
docker exec -i "$C" psql -U postgres -d acme -q -c \
  "update invoices set status='issued', amount_paid_cents=0, paid_at=null, voided_at=null where id='22222222-2222-2222-2222-222222222222';" >/dev/null

# Session A opens a transaction and takes the row lock, then sleeps holding it.
docker exec -i "$C" psql -U postgres -d acme -q >/dev/null 2>&1 <<'SQL' &
begin;
  select 1 from invoices where id = '22222222-2222-2222-2222-222222222222' for update;
  select pg_sleep(4);
  update invoices set status = 'void', voided_at = now(), void_reason = 'raced', public_token = null
   where id = '22222222-2222-2222-2222-222222222222';
commit;
SQL
VOIDER=$!
sleep 1   # ensure the voider holds the lock before the payment starts

echo "  voider holds the row lock; payment transaction starting now"
OUT=$(pay_tx); RC=$?
wait $VOIDER 2>/dev/null

FINAL=$(psqlq "select status||'|voided_at='||coalesce(voided_at::text,'null')||'|paid_cents='||amount_paid_cents from invoices where id='22222222-2222-2222-2222-222222222222';")
echo "  final row: $FINAL"

if [ $RC -eq 0 ]; then
  echo "  **FAIL**  the payment transaction COMMITTED against a voided invoice"; FAILED=1
elif printf '%s' "$OUT" | grep -qi "status moved under us"; then
  echo "  ok        payment refused: 'status moved under us' - and it ROLLED BACK"
else
  echo "  **FAIL**  refused for the WRONG REASON: $(printf '%s' "$OUT" | grep -i error | head -1)"; FAILED=1
fi

case "$FINAL" in
  void*paid_cents=0) echo "  ok        row is void with NO payment applied" ;;
  *)                 echo "  **FAIL**  expected void with paid_cents=0, got: $FINAL"; FAILED=1 ;;
esac

echo
echo "=== the UPDATE predicate alone also refuses a void row ==="
N=$(psqlq "with u as (update invoices set status='paid'
            where id='22222222-2222-2222-2222-222222222222'
              and status in ('issued','partially_paid','paid') returning 1)
           select count(*) from u;")
if [ "$N" = "0" ]; then echo "  ok        0 rows updated on a void invoice"
else echo "  **FAIL**  predicate matched $N rows on a void invoice"; FAILED=1; fi

echo


# ---------------------------------------------------------------------------
# FIN-B-002: an issue committing mid-edit must not let the editor rewrite the
# now-issued invoice's line items and totals.
# ---------------------------------------------------------------------------
echo
echo "=== FIN-B-002: concurrent issue vs a draft edit ==="
docker exec -i "$C" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q <<'SQL' >/dev/null
delete from invoice_line_items where invoice_id = '33333333-3333-3333-3333-333333333333';
delete from invoices where id = '33333333-3333-3333-3333-333333333333';
insert into invoices (id, client_id, status, title, payment_instructions, total_cents, subtotal_cents)
  values ('33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111111',
          'draft','Draft under edit','',50000,50000);
insert into invoice_line_items (invoice_id, sort_order, kind, group_key, group_label, description,
                               quantity_hundredths, unit_label, unit_rate_cents, amount_cents)
  values ('33333333-3333-3333-3333-333333333333',1,'labor','g','G','original line',100,'hr',50000,50000);
SQL
echo "  a DRAFT invoice with one line item"

# The editor transaction, in the fixed shape: lock + assert draft FIRST.
edit_tx() {
  docker exec -i "$C" psql -U postgres -d acme -v ON_ERROR_STOP=1 -q <<'SQL' 2>&1
begin;
  do $$
  declare st text;
  begin
    select status into st from invoices
      where id = '33333333-3333-3333-3333-333333333333' for update;
    if st is null then raise exception 'That invoice no longer exists.'; end if;
    if st <> 'draft' then
      raise exception 'This invoice has already been issued, so its figures are locked.';
    end if;
  end $$;
  delete from invoice_line_items where invoice_id = '33333333-3333-3333-3333-333333333333';
  insert into invoice_line_items (invoice_id, sort_order, kind, group_key, group_label, description,
                                 quantity_hundredths, unit_label, unit_rate_cents, amount_cents)
    values ('33333333-3333-3333-3333-333333333333',1,'labor','g','G','REWRITTEN line',100,'hr',1,1);
  update invoices set total_cents = 1, subtotal_cents = 1
   where id = '33333333-3333-3333-3333-333333333333';
commit;
SQL
}

# Issuer holds the lock, then issues.
docker exec -i "$C" psql -U postgres -d acme -q >/dev/null 2>&1 <<'SQL' &
begin;
  select 1 from invoices where id = '33333333-3333-3333-3333-333333333333' for update;
  select pg_sleep(4);
  update invoices set status = 'issued', number_seq = 9002, number = 'LC-9002', issue_date = current_date
   where id = '33333333-3333-3333-3333-333333333333';
commit;
SQL
ISSUER=$!
sleep 1
echo "  issuer holds the row lock; the draft edit starts now"
OUT=$(edit_tx); RC=$?
wait $ISSUER 2>/dev/null

ROW=$(psqlq "select status||'|total='||total_cents||'|lines='||(select count(*) from invoice_line_items where invoice_id='33333333-3333-3333-3333-333333333333')||'|desc='||coalesce((select description from invoice_line_items where invoice_id='33333333-3333-3333-3333-333333333333' limit 1),'none') from invoices where id='33333333-3333-3333-3333-333333333333';")
echo "  final row: $ROW"

if [ $RC -eq 0 ]; then
  echo "  **FAIL**  the edit COMMITTED against an issued invoice"; FAILED=1
elif printf '%s' "$OUT" | grep -qi "already been issued"; then
  echo "  ok        edit refused: 'already been issued' - and it ROLLED BACK"
else
  echo "  **FAIL**  refused for the WRONG REASON: $(printf '%s' "$OUT" | grep -i error | head -1)"; FAILED=1
fi

case "$ROW" in
  issued*total=50000*lines=1*desc=original\ line)
    echo "  ok        issued invoice kept its ORIGINAL line and total" ;;
  *) echo "  **FAIL**  the issued invoice was mutated: $ROW"; FAILED=1 ;;
esac

echo
if [ $FAILED -eq 0 ]; then echo "PASS (both races)"; else echo "FAIL - see above."; fi
exit $FAILED
