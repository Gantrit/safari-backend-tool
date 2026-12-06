-- 006: Fan Priority – letzter Kauf (PPV/Posts/Livestream/Trinkgeld), letzter Beitritt (subscribe/return)
-- und ob das früheste bekannte Abo schon ein Rückkehrer-Abo war (= erstes Abo liegt vor der geladenen Historie).
-- Nur additiv: die View bekommt drei Spalten am Ende, keine Daten werden geändert.
begin;

create or replace view bt_fan_summary with (security_invoker = true) as
with spend as (
  select om_account_id, fan_id,
    sum(amount) as total,
    sum(amount) filter (where type ~* '^(payment for|post purchase|live stream)') as sales,
    sum(amount) filter (where type ~* '^tip') as tips,
    count(*) filter (where type ~* '^(payment for|post purchase|live stream)') as sales_count,
    max(occurred_at) as last_tx_at,
    max(occurred_at) filter (where type ~* '^(payment for|post purchase|live stream)') as last_sale_at,
    min(occurred_at) filter (where type ~* '^(payment for|post purchase|live stream|tip)') as first_purchase_at,
    max(occurred_at) filter (where type ~* '^(payment for|post purchase|live stream|tip)') as last_purchase_at
  from bt_transactions
  where fan_id is not null
  group by om_account_id, fan_id
), subs as (
  select distinct on (om_account_id, fan_id) om_account_id, fan_id,
    subscribed_at as last_sub_at, expires_at, type as last_sub_type, action as last_sub_action, price_gross as last_sub_price
  from bt_subscriptions
  where action is distinct from 'webhook'
  order by om_account_id, fan_id, subscribed_at desc
), first_subs as (
  select distinct on (om_account_id, fan_id) om_account_id, fan_id, subscribed_at as first_sub_at, action as first_sub_action
  from bt_subscriptions
  where action is distinct from 'webhook'
  order by om_account_id, fan_id, subscribed_at asc
), joins as (
  select om_account_id, fan_id, max(subscribed_at) as last_join_at
  from bt_subscriptions
  where action in ('subscribe', 'return')
  group by om_account_id, fan_id
)
select coalesce(s.om_account_id, b.om_account_id) as om_account_id,
  coalesce(s.fan_id, b.fan_id) as fan_id,
  coalesce(s.total, 0) as total, coalesce(s.sales, 0) as sales, coalesce(s.tips, 0) as tips,
  coalesce(s.sales_count, 0) as sales_count,
  s.last_tx_at, s.last_sale_at, s.first_purchase_at,
  f.first_sub_at, b.last_sub_at, b.expires_at, b.last_sub_type, b.last_sub_action, b.last_sub_price,
  coalesce(s.sales, 0) + coalesce(s.tips, 0) as spent,
  s.last_purchase_at,
  j.last_join_at,
  (f.first_sub_action = 'return') as first_sub_is_return
from spend s
full join subs b on b.om_account_id = s.om_account_id and b.fan_id = s.fan_id
left join first_subs f on f.om_account_id = coalesce(s.om_account_id, b.om_account_id) and f.fan_id = coalesce(s.fan_id, b.fan_id)
left join joins j on j.om_account_id = coalesce(s.om_account_id, b.om_account_id) and j.fan_id = coalesce(s.fan_id, b.fan_id);

grant select on bt_fan_summary to authenticated;
grant select on bt_fan_summary to service_role;

commit;
