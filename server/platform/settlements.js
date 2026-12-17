// This pilot sends one full-value INR transfer. A payment capture alone
// proves neither the transfer recipient nor settlement into their account.
function observe(order, transfers) {
  if (!transfers.length && !order.transfer_id) return { status: 'pending' };
  const [transfer] = transfers;
  if (
    transfers.length !== 1 ||
    transfer?.entity !== 'transfer' ||
    typeof transfer.id !== 'string' ||
    !/^trf_[A-Za-z0-9]+$/.test(transfer.id) ||
    (order.transfer_id && transfer.id !== order.transfer_id) ||
    transfer.recipient !== order.destination ||
    ![order.payment_id, order.provider_order_id].includes(transfer.source) ||
    transfer.currency !== 'INR' ||
    transfer.amount !== order.amount
  )
    return { status: 'review' };

  const reversed = transfer.amount_reversed;
  const result = { transferId: transfer.id, status: 'unknown' };
  // A later response cannot safely undo an already observed reversal.
  if (
    !Number.isInteger(reversed) ||
    reversed < (order.amount_reversed ?? 0) ||
    reversed > order.amount
  )
    return { ...result, status: 'review' };
  result.reversed = reversed;
  if (reversed > 0) {
    result.status = reversed === order.amount ? 'reversed' : 'partially_reversed';
  } else if (['reversed', 'partially_reversed'].includes(transfer.status)) {
    result.status = 'review';
  } else if (transfer.status === 'failed') {
    result.status = 'failed';
  } else if (['created', 'pending'].includes(transfer.status)) {
    result.status = 'pending';
  } else if (transfer.status === 'processed') {
    if (transfer.on_hold === true || transfer.settlement_status === 'on_hold')
      result.status = 'held';
    else if (transfer.settlement_status === 'settled' && transfer.on_hold === false)
      result.status = 'settled';
    else if (transfer.settlement_status === 'failed') result.status = 'failed';
    else if (['pending', null].includes(transfer.settlement_status)) result.status = 'processed';
  }
  return result;
}

function needsReview(order, status) {
  if (order.status === 'refunded') return status !== 'reversed';
  return !['pending', 'processed', 'settled'].includes(status);
}

async function record(tx, order, result) {
  // A slower checker must not overwrite a newer observation. Preserve the last
  // successful read on transport errors but move the attempt to the back of the queue.
  return tx(null, async (db) => {
    const update = await db.query(
      `UPDATE order_settlements s SET
        revision=s.revision+1, attempted_at=clock_timestamp(),
        lookup_failed=$3,
        checked_at=CASE WHEN $3 OR s.destination IS NULL THEN s.checked_at ELSE clock_timestamp() END,
        status=COALESCE($4,s.status), transfer_id=COALESCE(s.transfer_id,$5),
        amount_reversed=COALESCE($6,s.amount_reversed)
       FROM orders o
       WHERE s.order_id=$1 AND s.revision=$2 AND o.id=s.order_id
         AND NOT o.demo AND o.key_id=$7 AND o.payment_id=$8 AND o.status=$9`,
      [
        order.id,
        order.revision,
        !result,
        result?.status,
        result?.transferId,
        result?.reversed,
        order.key_id,
        order.payment_id,
        order.status,
      ],
    );
    return update.rowCount === 1;
  });
}

async function check(tx, payments, order) {
  let result;
  if (!order.destination) result = { status: 'unmapped' };
  else if (order.amount !== order.total || !order.provider_order_id) result = { status: 'review' };
  else {
    try {
      result = observe(order, await payments.transfers(order.payment_id));
    } catch {
      // An unavailable or invalid provider response requires another read, never a retry of a payout.
      result = null;
    }
  }
  let saved;
  try {
    saved = await record(tx, order, result);
  } catch (error) {
    if (error.code !== '23505') throw error;
    // A provider transfer ID can only belong to one order.
    result = { status: 'review' };
    saved = await record(tx, order, result);
  }
  const status = saved ? (result?.status ?? 'lookup_error') : 'superseded';
  return { orderId: order.id, code: order.code, status, alert: needsReview(order, status) };
}

export async function reconcileSettlements(tx, payments, limit = 50) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw Error('Use a batch size of 1–100.');
  const { rows } = await tx(null, (db) =>
    db.query(
      `SELECT o.id,o.key_id,o.code,o.payment_id,o.provider_order_id,o.total,o.status,
            s.destination,s.amount,s.transfer_id,s.amount_reversed,s.revision
       FROM orders o JOIN order_settlements s ON s.order_id=o.id
      WHERE NOT o.demo AND o.key_id=$1 AND o.paid_at IS NOT NULL AND o.payment_id IS NOT NULL
      ORDER BY s.attempted_at NULLS FIRST,o.paid_at,o.id LIMIT $2`,
      [payments.keyId, limit],
    ),
  );
  const checks = [];
  for (const order of rows) checks.push(await check(tx, payments, order));
  return { checkedAt: new Date().toISOString(), checks, alert: checks.some((item) => item.alert) };
}
